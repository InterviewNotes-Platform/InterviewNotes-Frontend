"use client";

import { useEffect, useState } from "react";
import type { InterviewTimerOut } from "@/lib/practice-workspace/types";

function whole(remainingMs: number): string {
   if (remainingMs <= 0) return "Time is up";
   // Countdown convention: whole minutes remaining, rounding down — at 32.5 left the learner has 32 whole minutes.
   if (remainingMs < 60_000) return "Under 1 min left";
   return `${Math.floor(remainingMs / 60_000)} min left`;
}

/**
 * The interview clock, server time authoritative: the deadline is the server-derived `expires_at` at the last read and
 * the display only ticks toward it — a reload reads the server again, and nothing here ever decides expiry. While the
 * platform's AI works the server pauses the clock; the display holds still for that pause rather than pretending time
 * is passing. After the deadline the attempt stays open and submittable exactly as the server keeps it: the words say
 * time is up, never that work was lost.
 */
export function InterviewClock({ timer }: { timer: InterviewTimerOut }) {
   const [now, setNow] = useState(() => Date.now());
   const paused = timer.paused && !timer.expired;
   useEffect(() => {
      if (paused) return;
      const tick = setInterval(() => setNow(Date.now()), 1000);
      return () => clearInterval(tick);
   }, [paused]);
   const remaining = paused ? Math.max(0, timer.remaining_ms) : Date.parse(timer.expires_at) - now;
   const up = timer.expired || remaining <= 0;
   return (
      <span data-interview-clock="" className="shrink-0 text-supporting font-semibold tabular-nums text-foreground" role="timer" aria-live="off">
         {paused ? <span className="text-muted-foreground">Clock paused</span> : up ? <span className="text-destructive">Time is up</span> : whole(remaining)}
      </span>
   );
}

/** What an interview attempt says once the deadline passes: the work is kept and submit stays open, exactly the server rule. */
export function TimeUpNote() {
   return (
      <p role="note" className="mt-3 mb-0 rounded-lg border border-border bg-surface p-4 text-body">
         Time is up. Nothing is lost — you can keep working and submit when you are ready. Finishing over time is recorded with the attempt, not hidden.
      </p>
   );
}
