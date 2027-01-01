"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AttemptDetailOut, ChangedConstraintOut, InterviewTimerOut } from "@/lib/practice-workspace/types";
import { usePracticeSession } from "./practiceSession";

export interface TimerRead {
   timer: InterviewTimerOut;
   /** The changed constraint as the same answer reported it: active time drives both, so one re-read serves the clock and the release. */
   changedConstraint: ChangedConstraintOut | null;
   /** The local clock reading when this server answer arrived: the countdown measures from here, never from the device clock's absolute value. */
   receivedAtMs: number;
}

/**
 * The interview timer as the server knows it, kept fresh across the things that move it. Server time is authoritative:
 * the countdown is `remaining_ms` exactly as received, minus local elapsed time since that answer arrived — a wrong
 * device clock cannot shift it, and `expires_at` is never treated as immutable across reads (the clock-pause amendment:
 * the projection moves while a pause is open). The timer is re-read after every AI action settles, because the server
 * pauses the clock for the interviewer turn or stage check that action paid for, and while a pause is open it is
 * re-read until the pause ends, because nothing else can tell the page the interviewer finished.
 */
export function useInterviewTimer(initial: AttemptDetailOut, active: boolean) {
   const { client, signal } = usePracticeSession();
   const [read, setRead] = useState<TimerRead | null>(() => (initial.timer ? { timer: initial.timer, changedConstraint: initial.changed_constraint ?? null, receivedAtMs: Date.now() } : null));
   const [version, setVersion] = useState(0);
   const inFlight = useRef(false);

   const reread = useCallback(() => {
      // One read at a time: an answer that arrives out of order would move the clock backwards or forwards at random.
      if (inFlight.current) return;
      inFlight.current = true;
      void client
         .getAttempt(initial.id, { signal })
         .then((result) => {
            if (signal.aborted) return;
            if (result.status === "ok" && result.data.timer) {
               setRead({ timer: result.data.timer, changedConstraint: result.data.changed_constraint ?? null, receivedAtMs: Date.now() });
               setVersion((count) => count + 1);
            }
         })
         .finally(() => {
            inFlight.current = false;
         });
   }, [client, initial.id, signal]);

   // While the server reports the clock paused, re-read until it resumes: the pause ends when the platform's AI work
   // ends, and only the server knows that. Four seconds is shorter than any honest pause and rare enough to cost nothing.
   const paused = read?.timer.paused === true && !read.timer.expired;
   useEffect(() => {
      if (!active || !paused) return;
      const interval = setInterval(reread, 4_000);
      return () => clearInterval(interval);
   }, [active, paused, reread, version]);

   // Time-up follows the same second the clock displays: one tick a second, recomputed against the latest read,
   // so the controls close in step with the clock instead of up to half a minute behind it. The state only moves once.
   const [timeUp, setTimeUp] = useState(() => initial.timer?.expired ?? false);
   useEffect(() => {
      if (!read) return;
      const check = () => {
         setTimeUp(read.timer.expired || (!paused && displayRemainingMs(read, Date.now()) <= 0));
      };
      check();
      const interval = setInterval(check, 1_000);
      return () => clearInterval(interval);
   }, [read, paused]);

   // A freshly expired countdown is the one moment a stale read does real harm: the answer it came from can predate a
   // pause the server opened for AI work still in flight. Re-read once per flip; a paused or unexpired answer clears it.
   const flipChecked = useRef(false);
   useEffect(() => {
      if (!timeUp) {
         flipChecked.current = false;
         return;
      }
      if (!active || flipChecked.current) return;
      flipChecked.current = true;
      reread();
   }, [timeUp, active, reread]);

   return { read, reread, timeUp };
}

/** The milliseconds left as this timer read should display them at `nowMs`: the server's remainder at the answer, minus local time since. */
export function displayRemainingMs(read: TimerRead, nowMs: number): number {
   if (read.timer.paused && !read.timer.expired) return read.timer.remaining_ms;
   return read.timer.remaining_ms - Math.max(0, nowMs - read.receivedAtMs);
}
