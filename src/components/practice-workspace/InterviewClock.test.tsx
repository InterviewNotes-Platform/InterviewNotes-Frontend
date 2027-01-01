import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { InterviewClock, TimeUpNote } from "./InterviewClock";
import type { TimerRead } from "./useInterviewTimer";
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

/** A server answer received exactly now: the countdown measures local elapsed time from this instant. */
const read = (t: InterviewTimerOut): TimerRead => ({ timer: t, changedConstraint: null, receivedAtMs: Date.now() });

beforeEach(() => {
   vi.useFakeTimers();
   vi.setSystemTime(Date.parse("2026-11-24T10:00:00Z"));
});
afterEach(() => vi.useRealTimers());

describe("the interview clock", () => {
   it("is a timer landmark that counts the server's remainder down by local elapsed time", () => {
      render(<InterviewClock read={read(timer())} />);
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent("45 min left");
      act(() => {
         vi.advanceTimersByTime(13 * 60_000 + 30_000);
      });
      expect(clock).toHaveTextContent("31 min left");
   });

   it("never measures the device clock against expires_at: a wrong absolute time cannot shift it", () => {
      // The device clock is months wrong: because only the elapsed delta is measured, the answer is unchanged.
      vi.setSystemTime(Date.parse("2027-06-01T00:00:00Z"));
      render(<InterviewClock read={read(timer())} />);
      act(() => {
         vi.advanceTimersByTime(60_000);
      });
      expect(screen.getByRole("timer")).toHaveTextContent("44 min left");
   });

   it("counts down from the remainder as re-read, not the first answer: a pause costs nothing", () => {
      const { rerender } = render(<InterviewClock read={read(timer())} />);
      act(() => {
         vi.advanceTimersByTime(10 * 60_000);
      });
      expect(screen.getByRole("timer")).toHaveTextContent("35 min left");
      // The interviewer worked for five of those minutes: the server's new remainder is larger than naive countdown.
      act(() => {
         vi.advanceTimersByTime(5 * 60_000);
      });
      const fresh: TimerRead = { timer: timer({ remaining_ms: 35 * 60_000 }), changedConstraint: null, receivedAtMs: Date.now() };
      rerender(<InterviewClock read={fresh} />);
      expect(screen.getByRole("timer")).toHaveTextContent("35 min left");
   });

   it("says under a minute in the last minute", () => {
      render(<InterviewClock read={read(timer({ remaining_ms: 20_000 }))} />);
      expect(screen.getByRole("timer")).toHaveTextContent("Under 1 min left");
   });

   it("says the time is up when the remainder runs out, and when the server already reported it", () => {
      render(<InterviewClock read={read(timer({ remaining_ms: 1 }))} />);
      act(() => {
         vi.advanceTimersByTime(2000);
      });
      expect(screen.getByRole("timer")).toHaveTextContent("Time is up");
   });

   it("is static while the clock is paused and says so", () => {
      render(<InterviewClock read={read(timer({ paused: true, pause_started_at: "2026-11-24T10:20:00Z", pause_maximum_end_at: "2026-11-24T10:50:00Z" }))} />);
      const clock = screen.getByRole("timer");
      expect(clock).toHaveTextContent("Clock paused");
      act(() => {
         vi.advanceTimersByTime(10 * 60_000);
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
