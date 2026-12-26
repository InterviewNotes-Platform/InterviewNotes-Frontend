import { describe, expect, it } from "vitest";
import { createPreparationClient, PreparationReadError } from "./real-client";
import {
   FIXTURE_EXTERNAL_LIST,
   FIXTURE_GOALS,
   FIXTURE_MISTAKE_LIST,
   FIXTURE_MOCK_LIST,
   FIXTURE_NEXT_PROBLEMS,
   FIXTURE_PLAN,
   FIXTURE_PROFILE,
   FIXTURE_PROGRESS,
   FIXTURE_RECENT,
   FIXTURE_REVISION_SCHEDULE,
} from "./fixture";

/**
 * The fixture is the contract's own shape and the real client's validators are the contract enforced —
 * a fixture answer a validator rejects means one of the two drifted, and this pin fails before any browser
 * does. Round-trips go through a fetch stub answering the fixture JSON, so the wire path (query strings,
 * the authorization header, the response envelope) is pinned with the shapes.
 */

function stubbed(routes: Record<string, unknown>) {
   const calls: { url: string; authorization: string | null }[] = [];
   const fetchStub = async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({ url, authorization: headers.get("authorization") });
      const path = url.replace(/^https:\/\/api\.example\.com\/me\/prep\/preparation/, "").split("?")[0];
      if (!(path in routes)) throw new Error(`unstubbed route ${path}`);
      return new Response(JSON.stringify(routes[path]), { status: 200, headers: { "content-type": "application/json" } });
   };
   const repository = createPreparationClient({
      baseUrl: "https://api.example.com",
      getAccessToken: async () => "token-123",
      fetch: fetchStub as typeof fetch,
   });
   return { repository, calls };
}

const ALL_ROUTES: Record<string, unknown> = {
   "/profile": FIXTURE_PROFILE,
   "/progress/goals": FIXTURE_GOALS,
   "/progress": FIXTURE_PROGRESS,
   "/recommendations/next-problems": FIXTURE_NEXT_PROBLEMS,
   "/plan": FIXTURE_PLAN,
   "/recent-resources": FIXTURE_RECENT,
   "/mistakes": FIXTURE_MISTAKE_LIST,
   "/revision-schedule": FIXTURE_REVISION_SCHEDULE,
   "/external-coding/problems": FIXTURE_EXTERNAL_LIST,
   "/mock-sessions": FIXTURE_MOCK_LIST,
};

describe("the real preparation client", () => {
   it("accepts every contract-shaped fixture answer through its strict validators", async () => {
      const { repository } = stubbed(ALL_ROUTES);
      expect(await repository.readProfile()).toEqual(FIXTURE_PROFILE);
      expect(await repository.readGoalProgress()).toEqual(FIXTURE_GOALS);
      expect(await repository.readProgress()).toEqual(FIXTURE_PROGRESS);
      expect(await repository.readNextProblems()).toEqual(FIXTURE_NEXT_PROBLEMS);
      expect(await repository.readPlan()).toEqual(FIXTURE_PLAN);
      expect(await repository.readRecentResources()).toEqual(FIXTURE_RECENT);
      expect(await repository.listMistakes()).toEqual(FIXTURE_MISTAKE_LIST);
      expect(await repository.readRevisionSchedule()).toEqual(FIXTURE_REVISION_SCHEDULE);
      expect(await repository.listExternalProblems()).toEqual(FIXTURE_EXTERNAL_LIST);
      expect(await repository.listMockSessions()).toEqual(FIXTURE_MOCK_LIST);
   });

   it("sends the bearer token per request and the read options as the contract's query parameters", async () => {
      const { repository, calls } = stubbed(ALL_ROUTES);
      await repository.readPlan({ startDate: "2026-12-20", days: 3 });
      const plan = calls.at(-1)!;
      expect(plan.authorization).toBe("Bearer token-123");
      expect(plan.url).toContain("start_date=2026-12-20");
      expect(plan.url).toContain("days=3");
      await repository.listMistakes({ status: "active", limit: 10, offset: 20 });
      const mistakes = calls.at(-1)!;
      expect(mistakes.url).toContain("status=active");
      expect(mistakes.url).toContain("limit=10");
      expect(mistakes.url).toContain("offset=20");
      await repository.readNextProblems({ limit: 5, category: "ml_system_design", date: "2026-12-21" });
      const next = calls.at(-1)!;
      expect(next.url).toContain("limit=5");
      expect(next.url).toContain("category=ml_system_design");
      expect(next.url).toContain("date=2026-12-21");
   });

   it("fails the read, never guesses, when the answer is not the contract shape", async () => {
      const malformed = { ...ALL_ROUTES, "/profile": { ...FIXTURE_PROFILE, version: "three" } };
      const { repository } = stubbed(malformed);
      await expect(repository.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
   });

   it("fails the read when the server answers an error or the learner is signed out", async () => {
      const failing = createPreparationClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => "token-123",
         fetch: (async () => new Response("no", { status: 500 })) as typeof fetch,
      });
      await expect(failing.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
      const signedOut = createPreparationClient({
         baseUrl: "https://api.example.com",
         getAccessToken: async () => null,
         fetch: (async () => new Response("{}")) as typeof fetch,
      });
      await expect(signedOut.readProfile()).rejects.toBeInstanceOf(PreparationReadError);
   });
});
