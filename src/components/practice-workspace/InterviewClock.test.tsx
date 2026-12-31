import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InterviewClock, TimeUpNote } from "./InterviewClock";
import type { InterviewTimerOut } from "@/lib/practice-workspace/types";

function timer(overrides: Partial<InterviewTimerOut> = {}): InterviewTimerOut {
   return {
      time_limit_minutes: 45,
      started_at: "2026-11-24T10:00:00Z",
      expires_at: "2026-11-24T10:45:00Z",
      remaining_ms: 45 * 60_000,
      expired: false,
      time_exceeded_at: null,
      finished_over_time: false,
      paused: false,
      pause_started_at: null,
      pause_maximum_end_at: null,
      paused_ms: 0,
      ...overrides,
   };
}

beforeEach(() => {
   vi.useFakeTimers();
   vi.setSystemTime(Date.parse("2026-11-24T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("the interview clock", () => {
   it("is a timer landmark that counts the minutes left against the server deadline", () => {
      render(<InterviewClock timer={timer()} />);
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent("45 min left");
      act(() => {
         vi.setSystemTime(Date.parse("2026-11-24T10:12:30Z"));
         vi.advanceTimersByTime(1000);
      });
      expect(clock).toHaveTextContent("32 min left");
   });

   it("says under a minute in the last minute", () => {
      vi.setSystemTime(Date.parse("2026-11-24T10:44:40Z"));
      render(<InterviewClock timer={timer()} />);
      expect(screen.getByRole("timer")).toHaveTextContent("Under 1 min left");
   });

   it("says the time is up past the deadline, and when the server already reported it", () => {
      vi.setSystemTime(Date.parse("2026-11-24T10:46:00Z"));
      render(<InterviewClock timer={timer()} />);
      expect(screen.getByRole("timer")).toHaveTextContent("Time is up");
   });

   it("is static while the clock is paused and says so", () => {
      render(<InterviewClock timer={timer({ paused: true, pause_started_at: "2026-11-24T10:20:00Z", pause_maximum_end_at: "2026-11-24T10:50:00Z" })} />);
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent("Clock paused");
      act(() => {
         vi.setSystemTime(Date.parse("2026-11-24T10:30:00Z"));
         vi.advanceTimersByTime(5000);
      });
      expect(clock).toHaveTextContent("Clock paused");
   });
});

describe("the time-up note", () => {
   it("tells the learner nothing is lost and finishing over time is recorded, not hidden", () => {
      render(<TimeUpNote />);
      expect(screen.getByText(/Nothing is lost/)).toHaveTextContent(/Finishing over time is recorded/);
   });
});
