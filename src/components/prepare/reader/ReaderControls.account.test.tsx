import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetCompletions } from "@/components/track/completionCache";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { forgetItemStateAvailability } from "./itemStateAvailable";
import { ReaderControls } from "./ReaderControls";

// DEF-042: another tab changes who is signed in while a reader is open.
const auth = vi.hoisted(() => ({ user: "ada", listeners: new Set<(event: string, session: { user: { id: string } } | null) => void>() }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         onAuthStateChange: (listener: (event: string, session: { user: { id: string } }) => void) => {
            auth.listeners.add(listener as never);
            listener("INITIAL_SESSION", { user: { id: auth.user } });
            return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener as never) } } };
         },
         getSession: async () => ({ data: { session: null } }),
      },
   }),
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/lessons/alpha" }));

const BASE = "https://api.example.test";
const ITEM = "lesson.alpha";
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 30))));

/** Ada has bookmarked the item and written a note; Grace has nothing. `asked` is what the open reader sent. */
async function open() {
   const api = createFakePrepApi({ continuity: true });
   const [ada, grace] = [api.signIn("ada"), api.signIn("grace")];
   const session = { token: ada };
   const seed = createPrepClient({ baseUrl: BASE, getAccessToken: async () => ada, fetch: api.fetch });
   await seed.updateItemState(ITEM, { version: 0, bookmarked: true, note: "Ada's private note" });
   const asked: { method: string; token: string }[] = [];
   const fetcher = (async (input, init) => {
      asked.push({ method: init?.method ?? "GET", token: new Headers(init?.headers).get("Authorization")!.replace("Bearer ", "") });
      return api.fetch(input, init);
   }) as typeof fetch;
   const page = (id: string) => <ReaderControls key={id} contentId={id} apiUrl={BASE} getAccessToken={async () => session.token} fetch={fetcher} />;
   const view = render(page(ITEM));
   /** Another Lesson opened afterwards, as the reader pages do it: keyed by the item. */
   const openAnother = async () => {
      view.rerender(page("lesson.gamma"));
      await settle();
   };
   const bookmark = () => screen.getByRole("button", { name: "Bookmark" });
   await waitFor(() => expect(bookmark()).toHaveAttribute("aria-pressed", "true"));
   asked.length = 0;
   /** The sign-in elsewhere; `heard` is whether this tab's auth listener has run yet. */
   const switchToGrace = async (heard: boolean) => {
      session.token = grace;
      if (heard) {
         auth.user = "grace";
         await act(async () => auth.listeners.forEach((listener) => listener("SIGNED_IN", { user: { id: "grace" } })));
      }
      await settle();
   };
   const openNote = () => fireEvent.click(screen.getByRole("button", { name: /Your note/ }));
   const writes = () => asked.filter(({ method, token }) => token === grace && method !== "GET");
   return { bookmark, switchToGrace, openNote, openAnother, writes, asked };
}

beforeEach(() => {
   auth.user = "ada";
   forgetItemStateAvailability();
   forgetCompletions();
});
afterEach(() => auth.listeners.clear());

describe("an open reader when the account changes", () => {
   it("drops the previous account's bookmark and note and reads the new one's, recording no visit", async () => {
      const reader = await open();
      reader.openNote();
      expect(screen.getByDisplayValue("Ada's private note")).toBeInTheDocument();

      await reader.switchToGrace(true);

      await waitFor(() => expect(reader.bookmark()).toHaveAttribute("aria-pressed", "false"));
      expect(screen.queryByDisplayValue("Ada's private note")).not.toBeInTheDocument();
      expect(screen.queryByText("Has a note")).not.toBeInTheDocument();
      expect(reader.asked.filter(({ method }) => method !== "GET")).toEqual([]);
   });

   it("records exactly one visit for a Lesson first opened after the switch", async () => {
      const reader = await open();
      await reader.switchToGrace(true);
      await reader.openAnother();
      expect(reader.asked.filter(({ method }) => method !== "GET").map(({ method }) => method)).toEqual(["POST"]);
   });

   it("sends no press as the new account before this tab has heard of the switch", async () => {
      const reader = await open();
      await reader.switchToGrace(false);
      fireEvent.click(reader.bookmark());
      await settle();
      expect(reader.writes()).toEqual([]);
   });

   it("never saves the previous account's note into the new one", async () => {
      const reader = await open();
      reader.openNote();
      fireEvent.change(screen.getByDisplayValue("Ada's private note"), { target: { value: "Ada's next thought" } });
      await reader.switchToGrace(false);
      fireEvent.blur(screen.getByDisplayValue("Ada's next thought"));
      await settle();
      expect(reader.writes()).toEqual([]);
      expect(screen.getByDisplayValue("Ada's next thought")).toBeInTheDocument();
   });
});
