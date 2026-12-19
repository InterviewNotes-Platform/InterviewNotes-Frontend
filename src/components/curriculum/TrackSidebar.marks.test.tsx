import type { ComponentProps } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { CompletionMarksProvider } from "@/components/track/CompletionMarks";
import { publishCompletion } from "@/components/track/completionEvents";
import { outlineOf } from "@/lib/catalog/outline";
import type { CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { TrackSidebar } from "./TrackSidebar";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

const auth = vi.hoisted(() => ({ listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>() }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
            auth.listeners.add(listener);
            return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener) } } };
         },
      },
   }),
}));
const signedInAs = (id: string | null) => act(() => auth.listeners.forEach((listener) => listener("SIGNED_IN", id ? { user: { id } } : null)));

const BASE = "https://api.example.test";
const entry = (id: string): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true };
};
const TRACK: CatalogTrack = {
   id: "track.t",
   slug: "t",
   title: "Track t",
   summary: "",
   modules: [
      { key: "one", title: "First", position: 1, items: [entry("lesson.a"), entry("lesson.b")] },
      { key: "two", title: "Second", position: 2, items: [entry("lesson.c"), entry("problem.p"), entry("lesson.d")] },
   ],
};

async function setup({ done = [] as string[], current = "problem.p", provider = true, signedIn = true } = {}) {
   // Without the completed list, so the per-item reads of §10.2.1 are what runs.
   const api = createFakePrepApi({ continuity: true, completedList: false });
   const token = signedIn ? api.signIn("ada") : null;
   const session = { token };
   const getAccessToken = async () => session.token;
   if (token) {
      const seed = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
      for (const id of done) await seed.updateItemState(id, { version: 0, completed: true });
   }
   api.requests.length = 0;
   const sidebar = <TrackSidebar outline={outlineOf(TRACK, current)!} />;
   const view = render(
      provider ? (
         <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch} skip={current}>
            {sidebar}
         </CompletionMarksProvider>
      ) : (
         sidebar
      )
   );
   return { api, view, session };
}

const calls = (api: ReturnType<typeof createFakePrepApi>) => api.requests.map(({ method, path }) => `${method} ${path}`);
const link = (slug: string) => screen.getByRole("link", { name: new RegExp(`^Title ${slug}`) });
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeEach(() => forgetItemStateAvailability());

describe("TrackSidebar completion marks", () => {
   it("marks a completed entry, reading the current Module first and never the current item", async () => {
      const { api } = await setup({ done: ["lesson.c"] });
      await waitFor(() => expect(link("c")).toHaveAccessibleName("Title c, completed"));
      expect(link("c")).toHaveAttribute("data-state", "completed");
      expect(link("d")).toHaveAccessibleName("Title d");
      expect(link("d").querySelector('[data-slot="sidebar-mark"]')).toBeNull();
      await settle();
      expect(calls(api).slice(0, 4)).toEqual(["GET /features", "GET /item-state/completed?limit=100&offset=0", "GET /item-state/lesson.c", "GET /item-state/lesson.d"]);
      expect(calls(api).slice(4).sort()).toEqual(["GET /item-state/lesson.a", "GET /item-state/lesson.b"]);
   });

   it("takes the marks down when the session ends, and reads again for whoever signs in next", async () => {
      const { api, session } = await setup({ done: ["lesson.c"] });
      signedInAs("ada");
      await waitFor(() => expect(link("c")).toHaveAccessibleName("Title c, completed"));

      session.token = null;
      signedInAs(null);
      expect(link("c")).toHaveAccessibleName("Title c");

      api.requests.length = 0;
      session.token = api.signIn("bob");
      signedInAs("bob");
      await waitFor(() => expect(calls(api)).toContain("GET /item-state/lesson.c"));
      await settle();
      expect(link("c")).toHaveAccessibleName("Title c");
   });

   it("shows the current item's completion as soon as its reader reports it, and clears it when unmarked", async () => {
      const { api } = await setup();
      await settle();
      act(() => publishCompletion("problem.p", true, "token-ada"));
      expect(screen.getByRole("link", { name: /^Title p/ })).toHaveAccessibleName(/, completed$/);
      act(() => publishCompletion("problem.p", false, "token-ada"));
      expect(screen.getByRole("link", { name: /^Title p/ })).not.toHaveAccessibleName(/completed/);
      expect(calls(api)).not.toContain("GET /item-state/problem.p");
   });

   it("shows the Track's bar once every step is known, the current item from its reader (§10.2.1)", async () => {
      const { api } = await setup({ done: ["lesson.a"] });
      await settle();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      act(() => publishCompletion("problem.p", false, "token-ada"));
      expect(screen.getByRole("progressbar", { name: "Track progress" })).toHaveAttribute("aria-valuetext", "1 of 5 steps completed");
      expect(calls(api).filter((line) => /^GET \/item-state\/(lesson|problem)\./.test(line))).toHaveLength(4);
   });

   it("leads every entry with one state slot from the first paint, so nothing moves when a mark arrives", async () => {
      await setup({ provider: false });
      expect(link("c").firstElementChild?.tagName).toBe("svg");
      expect(link("c").querySelector('[data-slot="sidebar-mark"]')).toBeNull();
   });

   it("reads nothing and marks nothing for a signed-out reader", async () => {
      const { api } = await setup({ signedIn: false });
      await settle();
      expect(link("c").firstElementChild?.tagName).toBe("svg");
      expect(calls(api)).toEqual([]);
      expect(screen.queryAllByRole("link", { name: /completed/ })).toEqual([]);
   });
});
