import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cachedCompletion, forgetCompletions } from "@/components/track/completionCache";
import { subscribeCompletion } from "@/components/track/completionEvents";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { forgetItemStateAvailability } from "./itemStateAvailable";
import { ReaderControls } from "./ReaderControls";

// DEF-043: a request still in the air when another tab's Delete all lands.
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/lessons/alpha" }));

const BASE = "https://api.example.test";
const ITEM = "lesson.alpha";
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 40))));

const published: boolean[] = [];
let unsubscribe = () => {};

/** An open reader. The server answers each request at once; `hold` keeps the answers to one method on the way. */
async function open(completed: boolean) {
   const api = createFakePrepApi({ continuity: true });
   const token = api.signIn("ada");
   const client = createPrepClient({ baseUrl: BASE, getAccessToken: async () => token, fetch: api.fetch });
   if (completed) await client.updateItemState(ITEM, { version: 0, completed: true });
   let holding = "";
   const held: (() => void)[] = [];
   const sent: string[] = [];
   const fetcher = (async (input, init) => {
      const method = init?.method ?? "GET";
      sent.push(method);
      const response = await api.fetch(input, init);
      if (method === holding && response.ok) await new Promise<void>((resolve) => held.push(resolve));
      return response;
   }) as typeof fetch;
   render(<ReaderControls contentId={ITEM} apiUrl={BASE} getAccessToken={async () => token} fetch={fetcher} />);
   const complete = () => screen.getByRole("button", { name: "Mark complete" });
   await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", String(completed)));
   await settle();
   published.length = 0;
   sent.length = 0;
   const deleteElsewhere = async () => {
      await client.deleteAll();
      new BroadcastChannel("in:data-deleted").postMessage("deleted");
      await settle();
   };
   const release = async () => {
      await act(async () => held.splice(0).forEach((resolve) => resolve()));
      await settle();
   };
   return { client, complete, held, sent, deleteElsewhere, release, hold: (method: string) => (holding = method) };
}

beforeEach(() => {
   forgetItemStateAvailability();
   forgetCompletions();
   unsubscribe = subscribeCompletion((_id, completed) => published.push(completed));
});
afterEach(() => unsubscribe());

describe("an answer that arrives after a Delete all in another tab", () => {
   it("does not report the completion a write was making", async () => {
      const reader = await open(false);
      reader.hold("PATCH");
      fireEvent.click(reader.complete());
      await waitFor(() => expect(reader.held).toHaveLength(1));

      await reader.deleteElsewhere();
      await reader.release();

      expect(published).not.toContain(true);
      expect(cachedCompletion(ITEM)).not.toBe(true);
   });

   it("does not report the completion a re-read after a note conflict found", async () => {
      const reader = await open(true);
      await reader.client.updateItemState(ITEM, { version: 1, note: "Written elsewhere" });
      reader.hold("GET");
      fireEvent.click(screen.getByRole("button", { name: /Your note/ }));
      const box = screen.getByRole("textbox");
      fireEvent.change(box, { target: { value: "Written here" } });
      fireEvent.blur(box);
      await waitFor(() => expect(reader.held).toHaveLength(1));
      reader.hold("");

      await reader.deleteElsewhere();
      await reader.release();

      expect(published).not.toContain(true);
      expect(cachedCompletion(ITEM)).not.toBe(true);
   });

   it("sends nothing that was waiting behind it", async () => {
      const reader = await open(false);
      reader.hold("PATCH");
      fireEvent.click(reader.complete());
      fireEvent.click(screen.getByRole("button", { name: "Bookmark" }));
      await waitFor(() => expect(reader.held).toHaveLength(1));

      await reader.deleteElsewhere();
      reader.sent.length = 0;
      await reader.release();

      expect(reader.sent.filter((method) => method !== "GET")).toEqual([]);
   });
});
