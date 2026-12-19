import { beforeEach, describe, expect, it, vi } from "vitest";
import { cachedCompletion, claimCompletions, completedList, completionLearner, forgetCompletions, rememberCompletion } from "./completionCache";
import { publishCompletion } from "./completionEvents";
import { createPrepClient } from "@/lib/prep/client";

beforeEach(() => forgetCompletions());

const jwt = (sub: string, issued: number) => `head.${btoa(JSON.stringify({ sub, iat: issued }))}.sig`;

describe("completion cache across sessions", () => {
   it("treats a refreshed token as the same learner, and another user's as a handover", () => {
      claimCompletions(jwt("ada", 1));
      const asker = completionLearner();
      claimCompletions(jwt("ada", 2));
      rememberCompletion("lesson.a", true, asker);
      expect(cachedCompletion("lesson.a")).toBe(true);
      claimCompletions(jwt("grace", 3));
      expect(cachedCompletion("lesson.a")).toBeUndefined();
   });

   it.each([
      ["another learner", ["grace"]],
      ["a sign-out and then another learner", [null, "grace"]],
   ])("drops an answer asked before %s claimed", (_who, claims) => {
      claimCompletions("ada");
      const asker = completionLearner();
      claims.forEach((token) => claimCompletions(token));
      rememberCompletion("lesson.a", true, asker);
      publishCompletion("lesson.b", true, asker);
      expect(cachedCompletion("lesson.a")).toBeUndefined();
      expect(cachedCompletion("lesson.b")).toBeUndefined();
   });

   it("drops an answer whose asker was never the one to claim, even as the first claim", () => {
      claimCompletions("grace");
      publishCompletion("lesson.a", true, "ada");
      expect(cachedCompletion("lesson.a")).toBeUndefined();
      publishCompletion("lesson.b", true, "grace");
      expect(cachedCompletion("lesson.b")).toBe(true);
   });
});

describe("the shared completed list (§10.2.1 with B1)", () => {
   const page = (...ids: string[]) => ({ status: "ok" as const, data: { items: ids.map((content_id) => ({ content_id })), total: ids.length, limit: 100, offset: 0 } });
   const client = (...answers: unknown[]) => {
      const getCompleted = vi.fn();
      answers.forEach((answer) => getCompleted.mockResolvedValueOnce(answer));
      return { getCompleted };
   };
   const ids = async (answer: Promise<unknown>) => [...((await answer) as Set<string>)].sort();

   it("is read once for everyone who asks, and follows what the page's reader reports", async () => {
      const api = client(page("lesson.a"));
      const first = completedList(api, "ada");
      // Reported while the list is still on its way, and again after it arrives.
      publishCompletion("lesson.b", true, "ada");
      publishCompletion("lesson.x", true, "grace");
      expect(await ids(first)).toEqual(["lesson.a", "lesson.b"]);
      publishCompletion("lesson.a", false, "ada");
      expect(await ids(completedList(api, "ada"))).toEqual(["lesson.b"]);
      expect(api.getCompleted).toHaveBeenCalledTimes(1);
   });

   it("is read afresh for another learner, and the first one's late answer is nobody's", async () => {
      const api = client(page("lesson.a"), page("lesson.g"));
      const ada = completedList(api, "ada");
      const grace = completedList(api, "grace");
      expect(await ada).toBeNull();
      expect(await ids(grace)).toEqual(["lesson.g"]);
   });

   it("is gone after Delete all", async () => {
      const api = client(page("lesson.a"), page());
      await completedList(api, "ada");
      forgetCompletions();
      expect(await ids(completedList(api, "ada"))).toEqual([]);
      expect(api.getCompleted).toHaveBeenCalledTimes(2);
   });

   it("keeps nothing from a failed read", async () => {
      const api = client({ status: "unavailable" }, page("lesson.a"));
      expect(await completedList(api, "ada")).toBeNull();
      expect(await ids(completedList(api, "ada"))).toEqual(["lesson.a"]);
   });

   it.each([
      ["answers 404", { status: "notFound" }],
      ["reads completed as an item id", { status: "invalid", fields: [] }],
   ])("remembers for 5 minutes that a backend %s", async (_case, answer) => {
      const api = client(answer);
      expect(await completedList(api, "ada")).toBe("unserved");
      expect(await completedList(api, "ada")).toBe("unserved");
      expect(api.getCompleted).toHaveBeenCalledTimes(1);
   });

   it("asks nothing for a signed-out visitor", async () => {
      const api = client();
      expect(await completedList(api, null)).toBeNull();
      expect(api.getCompleted).not.toHaveBeenCalled();
   });
});

describe("an account switch in the middle of a many-page list", () => {
   it("sends every page as the learner who started the read, so no list mixes two learners", async () => {
      // Another tab signs in as grace after the first page leaves, before this tab has heard of it.
      let session = "ada";
      const asked: (string | null)[] = [];
      const fetcher = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
         const token = new Headers(init?.headers).get("Authorization")!.replace("Bearer ", "");
         asked.push(token);
         const offset = Number(new URL(String(input)).searchParams.get("offset"));
         const rows = offset === 0 ? Array.from({ length: 100 }, (_, n) => `lesson.${token}-${n}`) : [`lesson.${token}-last`];
         session = "grace";
         const items = rows.map((content_id) => ({ content_id, completed_at: "2026-01-01T00:00:00Z", last_visited_at: null, bookmarked_at: null, note: null, version: 1 }));
         return new Response(JSON.stringify({ items, total: 101, limit: 100, offset }));
      });
      const client = createPrepClient({ baseUrl: "https://api.example.test", getAccessToken: async () => session, fetch: fetcher as typeof fetch });

      const completed = (await completedList(client, "ada")) as Set<string>;

      expect(asked).toEqual(["ada", "ada"]);
      expect(completed.has("lesson.ada-last")).toBe(true);
      expect([...completed].filter((id) => id.includes("grace"))).toEqual([]);
   });
});
