"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AttemptDetailOut, ChangedConstraintBaselineOut, ChangedConstraintOut } from "@/lib/practice-workspace/types";
import { usePracticeSession } from "./practiceSession";
import type { TimerRead } from "./useInterviewTimer";

export interface ChangedConstraintState {
   /** The constraint as the freshest server answer reports it (the initial detail until the first re-read). */
   constraint: ChangedConstraintOut | null;
   /** The follow-up's whole question once released, from the transcript event the release wrote. */
   question: string | null;
   /** The question's transcript read failed: the row and bar say so plainly and offer the retry, never an empty task. */
   questionFailed: boolean;
   retryQuestion: () => void;
   /** True until the learner presses Got it or Answer: the arrival bar is up and the row carries its New marker. */
   unseen: boolean;
   /** A release call is in flight: the row says so plainly rather than firing a second one. */
   releasing: boolean;
   /** The frozen pre-release drawing and words, loaded on first use of the before view. */
   baseline: ChangedConstraintBaselineOut | null | "loading" | "failed";
   gotIt: () => void;
   loadBaseline: () => void;
   /** Fire the release now — the finish-stop path, when the server has just said the change is due. Same one call. */
   releaseNow: () => void;
}

/**
 * The one driver of the changed constraint's release (contract §10): one timer per page, never parallel calls.
 * Active time is the server's, so the countdown is `due_in_ms` exactly as received, measured from the answer's
 * arrival and re-anchored at every re-read — a pause the platform's AI opens moves the due instant the same way it
 * moves the clock, so while a pause is open there is no countdown at all. When due, the page POSTs the release once;
 * a network failure retries the same call (naturally idempotent — nothing to key), a not-due answer reschedules by
 * the server's own retry_after_ms, and a settled release re-reads the attempt so clock and constraint move together.
 * Leaving the page stops the timer with nothing half-done: what a reload reads is the server state, never storage.
 */
export function useChangedConstraint(initial: AttemptDetailOut, read: TimerRead | null, active: boolean, onSettled: () => void): ChangedConstraintState {
   const { client, signal } = usePracticeSession();
   const [question, setQuestion] = useState<string | null>(null);
   const [questionFailed, setQuestionFailed] = useState(false);
   const [questionNonce, setQuestionNonce] = useState(0);
   const [unseen, setUnseen] = useState(true);
   const [releasing, setReleasing] = useState(false);
   const [baseline, setBaseline] = useState<ChangedConstraintBaselineOut | null | "loading" | "failed">(null);
   const inFlight = useRef(false);
   const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
   const constraint = read?.changedConstraint ?? initial.changed_constraint ?? null;
   const paused = read?.timer.paused === true && !read.timer.expired;

   const fireRef = useRef<() => void>(() => {});
   const schedule = useCallback((ms: number) => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => fireRef.current(), ms);
   }, []);

   const fire = useCallback(() => {
      if (inFlight.current) return;
      inFlight.current = true;
      setReleasing(true);
      void client
         .releaseChangedConstraint(initial.id, { signal })
         .then((result) => {
            if (signal.aborted) return;
            if (result.status === "ok") {
               // The release wrote its state to the attempt; the ordinary re-read brings it back together with the clock.
               setUnseen(true);
               onSettled();
            } else if (result.status === "failed" && result.code === "changed_constraint_not_due") {
               schedule(result.retryAfterMs ?? 30_000);
            } else if (result.status === "failed" && result.code === "changed_constraint_not_available") {
               // Nothing to release after all: the re-read carries the unavailable state back.
               onSettled();
            } else {
               // A network failure or an unknown outcome: retry the same call, because it is naturally idempotent.
               schedule(10_000);
            }
         })
         .finally(() => {
            inFlight.current = false;
            setReleasing(false);
         });
   }, [client, initial.id, signal, onSettled, schedule]);
   useEffect(() => {
      fireRef.current = fire;
   }, [fire]);

   // The one timer, re-anchored by every re-read: the due instant is the server's remaining active milliseconds
   // measured from the answer's arrival. While paused there is no countdown, because active time is frozen.
   useEffect(() => {
      if (!active || constraint?.state !== "pending" || paused || constraint.due_in_ms === null) return;
      const anchor = read?.receivedAtMs ?? Date.now();
      const delay = Math.max(0, anchor + constraint.due_in_ms - Date.now());
      schedule(delay);
      return () => {
         if (timerRef.current) clearTimeout(timerRef.current);
      };
   }, [active, constraint?.state, constraint?.due_in_ms, paused, read?.receivedAtMs, schedule, constraint]);

   // Once released, the whole question is the follow-up event's text, read back from the transcript it was written into.
   // The read pages like every other transcript consumer (a long interview puts the event past the first page), a failed
   // read is said plainly with a retry rather than left null forever, and an event that never appears is a failure too —
   // the row and the bar never show an empty task.
   useEffect(() => {
      if (!active || constraint?.state !== "released" || question !== null) return;
      let cancelled = false;
      void (async () => {
         let afterSeq = 0;
         for (;;) {
            const result = await client.getTranscript(initial.id, { afterSeq, limit: 200 }, { signal });
            if (cancelled || signal.aborted) return;
            if (result.status !== "ok") {
               setQuestionFailed(true);
               return;
            }
            const page = result.data.events;
            const event = page.find((entry) => entry.kind === "followup_posed" && (constraint.event_id === null || entry.event_id === constraint.event_id));
            if (event) {
               if (event.text.trim()) setQuestion(event.text);
               else setQuestionFailed(true);
               return;
            }
            const last = page.at(-1);
            if (page.length < 200 || !last || last.seq <= afterSeq) {
               setQuestionFailed(true);
               return;
            }
            afterSeq = last.seq;
         }
      })();
      return () => {
         cancelled = true;
      };
   }, [active, constraint?.state, constraint?.event_id, question, questionNonce, client, initial.id, signal]);

   const loadBaseline = useCallback(() => {
      // Only a settled load or one in flight is final: a failed read loads again, or the Try again it shows would be dead.
      if (baseline !== null && baseline !== "failed") return;
      setBaseline("loading");
      void client.getChangedConstraintBaseline(initial.id, { signal }).then((result) => {
         if (signal.aborted) return;
         setBaseline(result.status === "ok" ? result.data : "failed");
      });
   }, [baseline, client, initial.id, signal]);

   return {
      constraint,
      question,
      questionFailed,
      retryQuestion: () => {
         setQuestion(null);
         setQuestionFailed(false);
         setQuestionNonce((nonce) => nonce + 1);
      },
      unseen: unseen && constraint?.state === "released",
      releasing,
      baseline,
      gotIt: () => setUnseen(false),
      loadBaseline,
      releaseNow: fire,
   };
}
