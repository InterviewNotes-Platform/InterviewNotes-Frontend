"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { practiceEnabled } from "@/lib/practice-flag";

/**
 * The Progress page's state island (spec §5.6): the server render carries no learner fact, so the page
 * asks who is reading with the reader's own token and shows one honest state. Every statement comes from
 * real reads: until the preparation client is connected there is no read that could answer "no data",
 * so a signed-in reader is told that Progress is not switched on yet and is linked to what exists today.
 * A failed session check is not signed out; it says so and offers a retry.
 */
type State = "checking" | "signed-out" | "check-failed" | "not-switched-on";

export function ProgressState() {
   const [state, setState] = useState<State>("checking");
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      let live = true;
      createClient()
         .auth.getSession()
         .then(({ data, error }) => {
            if (!live) return;
            // getSession does not throw when a token refresh fails on the network — it resolves with an
            // error and no session. That is a failed check, not a signed-out reader. An ended session
            // resolves cleanly with no error and no session: that is signed out.
            if (data.session) setState("not-switched-on");
            else if (error) setState("check-failed");
            else setState("signed-out");
         })
         .catch(() => {
            if (live) setState("check-failed");
         });
      return () => {
         live = false;
      };
   }, [attempt]);

   if (state === "checking") {
      return <p className="mt-6 text-sm text-muted-foreground">Checking your sign-in…</p>;
   }

   if (state === "check-failed") {
      return (
         <div className="mt-6">
            <p className="text-base leading-relaxed text-muted-foreground">The sign-in check failed just now. Nothing about your progress was read or lost.</p>
            <button
               type="button"
               onClick={() => {
                  setState("checking");
                  setAttempt((value) => value + 1);
               }}
               className="mt-5 inline-flex min-h-11 items-center rounded-lg border border-border px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-[var(--gold)]/60"
            >
               Try again
            </button>
         </div>
      );
   }

   if (state === "signed-out") {
      return (
         <div className="mt-6">
            <p className="text-base leading-relaxed text-muted-foreground">
               Progress holds your preparation in one place: the goals you set, the Problems and Lessons you have been reading,
               your practice attempts and what the evidence says to revise next.
            </p>
            <p className="mt-4 text-base leading-relaxed text-muted-foreground">Sign in to see yours.</p>
            <Link
               href="/login?redirect=%2Fprogress"
               className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
            >
               Sign in
            </Link>
         </div>
      );
   }

   // not-switched-on: signed in, and no preparation read exists yet that could answer "no data" —
   // so the honest statement is that Progress is not switched on yet, with links to what exists today.
   return (
      <div className="mt-6">
         <p className="text-base leading-relaxed text-muted-foreground">
            Progress is not switched on yet. When it is, it will hold your goals, recently viewed items,
            practice attempts and revision schedule in one place, all read from your real activity.
         </p>
         <p className="mt-4 text-base leading-relaxed text-muted-foreground">What exists today:</p>
         <div className="mt-5 flex flex-wrap gap-3">
            {practiceEnabled() ? (
               <Link
                  href="/practice/history"
                  className="inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
               >
                  Your practice history
               </Link>
            ) : null}
            <Link
               href="/tracks"
               className="inline-flex min-h-11 items-center rounded-lg border border-border px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-[var(--gold)]/60"
            >
               Browse Tracks
            </Link>
         </div>
      </div>
   );
}
