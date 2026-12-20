import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { useTrackCounts } from "./useTrackCounts";

// DEF-043 on the homepage: the "n of m done" counts follow a Delete all made in another tab.
const session = vi.hoisted(() => ({ token: "" }));
const index = vi.hoisted(() => ({
   items: [{ content_id: "lesson.alpha", type: "lesson" }],
   tracks: [{ slug: "t", title: "Track t", modules: [{ key: "one", title: "First", items: ["lesson.alpha"] }] }],
}));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: async () => ({ data: { session: { access_token: session.token } } }),
         onAuthStateChange: (listener: (event: string, value: { user: { id: string } }) => void) => {
            listener("INITIAL_SESSION", { user: { id: "ada" } });
            return { data: { subscription: { unsubscribe: () => undefined } } };
         },
      },
   }),
}));
vi.mock("@/lib/search/indexClient", () => ({ loadSearchIndex: async () => index }));
vi.mock("@/lib/prep-flag", () => ({ prepEnabled: () => true, prepApiUrl: () => "https://api.example.test" }));

afterEach(() => vi.unstubAllGlobals());

describe("Track counts after a Delete all in another tab", () => {
   it("reads again and counts nothing done", async () => {
      const api = createFakePrepApi({ continuity: true });
      session.token = api.signIn("ada");
      vi.stubGlobal("fetch", api.fetch);
      const client = createPrepClient({ baseUrl: "https://api.example.test", getAccessToken: async () => session.token, fetch: api.fetch });
      await client.updateItemState("lesson.alpha", { version: 0, completed: true });
      const { result } = renderHook(() => useTrackCounts());
      await waitFor(() => expect(result.current.get("t")).toEqual({ done: 1, total: 1 }));

      await client.deleteAll();
      new BroadcastChannel("in:data-deleted").postMessage("deleted");
      await act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));

      await waitFor(() => expect(result.current.get("t")).toEqual({ done: 0, total: 1 }));
   });
});
