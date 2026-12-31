import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_RETRY_DELAYS } from "./useAutoRetry";
import { ProgressNextStep } from "./AreaNextStep";
import type { ReadsState } from "./useLearnerReads";
import type { LearnerReads } from "@/lib/next-step/resolve";

/* Progress's cold-start presentation: while the catalog failure still has an automatic retry left, the card
   remains a waiting card; the Tracks failure appears only after the starting page's own sequence is exhausted. */

const learner = vi.hoisted(() => ({ current: null as ReadsState | null }));
vi.mock("./useLearnerReads", () => ({ useLearnerReads: () => learner.current }));
vi.mock("@/components/layout/usePremiumEntitlement", () => ({ usePremiumEntitlement: () => "free" }));

const reads: LearnerReads = {
   signedIn: true,
   itemStates: { kind: "notServed" },
   attempts: { kind: "notServed" },
   premium: false,
   practiceOn: false,
   preparationOn: false,
   mistakesDue: { kind: "notServed" },
   todayItems: { kind: "notServed" },
};

describe("the Progress card's cold-start retry", () => {
   beforeEach(() => {
      vi.useFakeTimers();
   });
   afterEach(() => {
      vi.useRealTimers();
      learner.current = null;
   });

   it("waits through every automatic retry before showing the Tracks failure", () => {
      const retry = vi.fn();
      learner.current = { status: "ready", index: null, reads, retry };
      render(<ProgressNextStep />);

      expect(screen.queryByText("Couldn't load Tracks right now.")).not.toBeInTheDocument();
      expect(screen.getByText(`Trying again automatically in ${AUTO_RETRY_DELAYS[0]} seconds.`)).toBeInTheDocument();

      for (const wait of AUTO_RETRY_DELAYS) {
         act(() => void vi.advanceTimersByTime(wait * 1000 + 1));
      }
      expect(retry).toHaveBeenCalledTimes(AUTO_RETRY_DELAYS.length);
      expect(screen.getByText("Couldn't load Tracks right now.")).toBeInTheDocument();
      expect(screen.getByText("This is taking longer than usual. Try again, or come back later.")).toBeInTheDocument();
   });
});
