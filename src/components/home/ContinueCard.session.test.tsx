import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { forgetCompletions } from "@/components/track/completionCache";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { ContinueCard } from "./ContinueCard";

// The real client against the fake API without the completed list, so the card reads item by item (§10.2.1).
const session = vi.hoisted(() => ({ token: "" }));
const index = vi.hoisted(() => {
   const placements = [{ track_slug: "t", track_title: "Track t", module_key: "one", module_title: "First", is_primary: true }];
   const row = (slug: string) => ({ content_id: `lesson.${slug}`, type: "lesson", title: `Title ${slug}`, href: `/lessons/${slug}`, access: "free", placements });
   return { items: [row("a"), row("b")], tracks: [{ slug: "t", title: "Track t", modules: [{ items: ["lesson.a", "lesson.b"] }] }] };
});
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: { email: "ada@example.test" }, loading: false }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession: async () => ({ data: { session: { access_token: session.token } } }) } }) }));
vi.mock("@/lib/search/indexClient", () => ({ loadSearchIndex: async () => index }));

const API = "https://api.example.test";

/** Ada has finished the Lesson she last visited, so the card must read the next one. `switchAfter` signs grace in mid-read. */
async function show(switchAfter: string | null) {
   const api = createFakePrepApi({ continuity: true, completedList: false });
   const [ada, grace] = [api.signIn("ada"), api.signIn("grace")];
   session.token = ada;
   const seed = createPrepClient({ baseUrl: API, getAccessToken: async () => ada, fetch: api.fetch });
   await seed.updateItemState("lesson.a", { version: 0, completed: true });
   const done = await seed.getItemState("lesson.a");
   if (done.status !== "ok") throw new Error(done.status);
   const recent = { items: [{ ...done.data, last_visited_at: "2026-01-01T00:00:00Z" }], total: 1, limit: 5, offset: 0 };
   const asked: [string, string][] = [];
   vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(String(input)).pathname.replace("/me/prep", "");
      asked.push([path, new Headers(init?.headers).get("Authorization")!.replace("Bearer ", "")]);
      // The fake has no recent list, so it is answered here.
      const response = path === "/item-state/recent" ? new Response(JSON.stringify(recent)) : await api.fetch(input, init);
      if (switchAfter && path.includes(switchAfter)) session.token = grace;
      return response;
   });
   render(<ContinueCard apiUrl={API} />);
   await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 60))));
   return { asked, ada };
}

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
});
afterEach(() => vi.unstubAllGlobals());

describe("the Continue card and an account switch (§10.2.1 without B1)", () => {
   it("offers the next step when the account stays", async () => {
      await show(null);
      expect(screen.getByRole("heading", { name: "Title b" })).toBeInTheDocument();
   });

   it("sends every read as the learner it began with and offers nothing once another has signed in", async () => {
      const { asked, ada } = await show("/item-state/recent");
      expect(asked.map(([path]) => path)).toContain("/item-state/lesson.b");
      expect(asked.filter(([, token]) => token !== ada)).toEqual([]);
      expect(screen.queryByRole("region", { name: "Continue learning" })).not.toBeInTheDocument();
   });
});
