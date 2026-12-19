import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { TrackCardProgress, TrackCountsProvider } from "./TrackCardProgress";

vi.mock("@/components/track/useTrackCounts", () => ({ useTrackCounts: () => new Map([["genai", { done: 3, total: 12 }]]) }));

describe("a homepage Track card's progress (FE-3 §5.3)", () => {
   it("shows a bar with n of m done, and nothing for a Track without counts", () => {
      render(
         <TrackCountsProvider>
            <TrackCardProgress href="/tracks/genai" />
            <TrackCardProgress href="/tracks/other" />
         </TrackCountsProvider>
      );
      const [shown, ...rest] = [...document.querySelectorAll('[data-slot="card-progress"]')];
      expect(rest).toEqual([]);
      expect(shown).toHaveTextContent("3 of 12 done");
      expect(shown.querySelector<HTMLElement>("[aria-hidden] > span")!.style.width).toBe("25%");
      expect(screen.queryByText(/% complete/)).not.toBeInTheDocument();
   });
});
