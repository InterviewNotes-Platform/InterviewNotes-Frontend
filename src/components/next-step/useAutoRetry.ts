"use client";

import { useEffect, useRef, useState } from "react";

/*
 * The ungated area pages' own answer to a starting API (the S2 decision): where /tracks and /practice cannot
 * answer 503 — their shell is static and their card resolves in the browser — the card retries by itself with
 * the starting page's own delays, only while the page is visible, one polite status line and the manual retry
 * beside it, stopping after the last delay. The count resets when a read succeeds; it survives the loading
 * phases a retry passes through, or the sequence would never advance.
 */

/** The starting page's own delays, in seconds. */
export const AUTO_RETRY_DELAYS = [15, 15, 20, 30];

export type AutoRetryPhase = "failed" | "ok" | "other";

export type AutoRetryState = {
   /** The one polite status line, null unless the read is failed. */
   line: string | null;
   /** Whether another automatic retry is still scheduled. */
   waiting: boolean;
};

export function useAutoRetryState(phase: AutoRetryPhase, retry: (() => void) | undefined): AutoRetryState {
   const [tries, setTries] = useState(0);
   const retryRef = useRef(retry);
   useEffect(() => {
      retryRef.current = retry;
   });

   // A successful read clears the count — a later failure starts the sequence from the top. State is adjusted
   // during render, the same pattern the card's own loading line follows.
   const [prevPhase, setPrevPhase] = useState(phase);
   if (phase !== prevPhase) {
      setPrevPhase(phase);
      if (phase === "ok") setTries(0);
   }

   useEffect(() => {
      if (phase !== "failed" || tries >= AUTO_RETRY_DELAYS.length) return;
      const wait = AUTO_RETRY_DELAYS[tries];
      let cancelled = false;
      const fire = () => {
         if (cancelled) return;
         // A hidden tab waits for its return to visibility rather than firing unread — the same rule the
         // starting page's own reload follows.
         if (document.hidden) {
            document.addEventListener("visibilitychange", fire, { once: true });
            return;
         }
         setTries((value) => value + 1);
         retryRef.current?.();
      };
      const timer = window.setTimeout(fire, wait * 1000);
      return () => {
         cancelled = true;
         window.clearTimeout(timer);
         document.removeEventListener("visibilitychange", fire);
      };
   }, [phase, tries]);

   // The one polite status line is derived, never stored: the countdown for the wait in progress, the honest
   // stop after the last delay.
   if (phase !== "failed") return { line: null, waiting: false };
   const waiting = tries < AUTO_RETRY_DELAYS.length;
   return {
      line: waiting ? `Trying again automatically in ${AUTO_RETRY_DELAYS[tries]} seconds.` : "This is taking longer than usual. Try again, or come back later.",
      waiting,
   };
}

export function useAutoRetry(phase: AutoRetryPhase, retry: (() => void) | undefined): string | null {
   return useAutoRetryState(phase, retry).line;
}
