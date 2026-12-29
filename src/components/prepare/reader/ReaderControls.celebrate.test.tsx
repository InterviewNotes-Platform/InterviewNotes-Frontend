import confetti from "canvas-confetti";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { subscribeCompletion } from "@/components/track/completionEvents";
import { createFakePrepApi } from "@/lib/prep/fakeApi";
import { forgetItemStateAvailability } from "./itemStateAvailable";
import { ReaderControls } from "./ReaderControls";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

const BASE = "https://api.example.test";
const LESSON = "lesson.dynamic-batching";
const burst = vi.mocked(confetti);

function setup(fetchWrap?: (api: ReturnType<typeof createFakePrepApi>) => typeof fetch) {
   const api = createFakePrepApi({ continuity: true });
   const token = api.signIn("ada");
   render(<ReaderControls contentId={LESSON} apiUrl={BASE} getAccessToken={async () => token} fetch={fetchWrap ? fetchWrap(api) : api.fetch} />);
   return api;
}
const complete = () => screen.getByRole("button", { name: "Mark complete" });
const bookmark = () => screen.getByRole("button", { name: "Bookmark" });
const press = (button: HTMLElement) => act(async () => void fireEvent.click(button));
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeEach(() => {
   forgetItemStateAvailability();
   burst.mockClear();
});

describe("ReaderControls celebration", () => {
   it("bursts confetti once when a press marks the item complete, and not on load, unmarking or a bookmark", async () => {
      setup();
      await waitFor(() => expect(complete()).toBeEnabled());
      await settle();
      expect(burst).not.toHaveBeenCalled();

      await press(complete());
      await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "true"));
      await waitFor(() => expect(burst).toHaveBeenCalledTimes(1));
      expect(burst.mock.calls[0][0]).toMatchObject({ disableForReducedMotion: true });

      await press(complete());
      await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "false"));
      await press(bookmark());
      await waitFor(() => expect(bookmark()).toHaveAttribute("aria-pressed", "true"));
      await settle();
      expect(burst).toHaveBeenCalledTimes(1);
   });

   it("does not celebrate a write that failed", async () => {
      setup((api) => ((input, init) => (init?.method === "PATCH" ? Promise.resolve(new Response(null, { status: 503 })) : api.fetch(input, init))) as typeof fetch);
      await waitFor(() => expect(complete()).toBeEnabled());
      await press(complete());
      await waitFor(() => expect(screen.getByText(/Couldn't save the completion/)).toBeInTheDocument());
      await settle();
      expect(burst).not.toHaveBeenCalled();
   });

   it("skips the burst for a reader who prefers reduced motion", async () => {
      const original = window.matchMedia;
      window.matchMedia = ((query: string) => ({ matches: query.includes("reduce"), media: query, addEventListener() {}, removeEventListener() {} })) as unknown as typeof window.matchMedia;
      try {
         setup();
         await waitFor(() => expect(complete()).toBeEnabled());
         await press(complete());
         await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "true"));
         await settle();
         expect(burst).not.toHaveBeenCalled();
      } finally {
         window.matchMedia = original;
      }
   });

   it("reports the item's completion to the Track sidebar as it loads and changes", async () => {
      const seen: [string, boolean][] = [];
      const stop = subscribeCompletion((id, completed) => seen.push([id, completed]));
      try {
         setup();
         await waitFor(() => expect(complete()).toBeEnabled());
         await press(complete());
         await waitFor(() => expect(complete()).toHaveAttribute("aria-pressed", "true"));
         expect(seen).toEqual([
            [LESSON, false],
            [LESSON, true],
         ]);
      } finally {
         stop();
      }
   });
});
