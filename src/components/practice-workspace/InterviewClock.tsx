"use client";

import { useEffect, useState } from "react";
import { displayRemainingMs, type TimerRead } from "./useInterviewTimer";

function whole(remainingMs: number): string {
   if (remainingMs <= 0) return "Time is up";
   // Countdown convention: whole minutes remaining, rounding down — at 32.5 left the learner has 32 whole minutes.
   if (remainingMs < 60_000) return "Under 1 min left";
   return `${Math.floor(remainingMs / 60_000)} min left`;
}

/**
 * The interview clock, server time authoritative: the remainder is the server's `remaining_ms` at the last read, counted down by
 * local elapsed time since that read — never the device clock measured against `expires_at`, which moves while a pause is open.
 * A reload reads the server again, and nothing here ever decides expiry. While the
 * platform's AI works the server pauses the clock; the display holds still for that pause rather than pretending time
 * is passing. After the deadline the attempt stays open and submittable exactly as the server keeps it: the words say
 * time is up, never that work was lost.
 */
export function InterviewClock({ read }: { read: TimerRead }) {
   const [now, setNow] = useState(() => Date.now());
   const paused = read.timer.paused && !read.timer.expired;
   useEffect(() => {
      if (paused) return;
      const tick = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(tick);
   }, [paused]);
   const remaining = paused ? Math.max(0, read.timer.remaining_ms) : displayRemainingMs(read, now);
   const up = read.timer.expired || remaining <= 0;
   return (
      <span data-interview-clock="" className="shrink-0 text-supporting font-semibold tabular-nums text-foreground" role="timer" aria-live="off">
         {paused ? <span className="text-muted-foreground">Clock paused</span> : up ? <span className="text-destructive">Time is up</span> : whole(remaining)}
      </span>
   );
}

/** What an interview attempt says once the deadline passes: the work is kept and submit stays open, exactly the server rule. */
export function TimeUpNote() {
   return (
      <p role="status" className="mt-3 mb-0 rounded-lg border border-border bg-surface p-4 text-body">
         Time is up. Nothing is lost — you can keep working and submit when you are ready. Finishing over time is recorded with the attempt, not hidden.
      </p>
   );
}
