"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { practiceEnabled } from "@/lib/practice-flag";

/**
 * The Progress page's state island (spec §5.6, design check 2026-12-27). While Progress is not switched on,
 * every reader sees the same state: what it will hold, and what is available now. The practice-history link
 * appears only for a signed-in reader with Practice on; a failed sign-in check simply leaves that link out —
 * no error is needed, because nothing here depends on the check except that one link. The signed-out and
 * check-failed states below are kept with their tests for the day Progress is switched on; they are not
 * reachable while it is not.
 */
type Signin = "checking" | "signed-in" | "signed-out" | "check-failed";

function practiceLink(signedIn: boolean) {
   if (!signedIn || !practiceEnabled()) return null;
   return (
      <Link
         href="/practice/history"
         className="inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
      >
         Your practice history
      </Link>
   );
}

export function ProgressState({ switchedOn = false }: { switchedOn?: boolean }) {
   const [signin, setSignin] = useState<Signin>("checking");
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      let live = true;
      // The construction joins the promise chain: a build without auth configuration throws in createClient(),
      // which the catch below reads as the same failure class as a failed check — the one optional link stays
      // out, exactly as use-auth degrades on every other page. Nothing reaches the effect body synchronously.
      Promise.resolve()
         .then(() => createClient().auth.getSession())
         .then(({ data, error }) => {
            if (!live) return;
            // getSession does not throw when a token refresh fails on the network — it resolves with an
            // error and no session. That is a failed check, not a signed-out reader. An ended session
            // resolves cleanly with no error and no session: that is signed out.
            if (data.session) setSignin("signed-in");
            else if (error) setSignin("check-failed");
            else setSignin("signed-out");
         })
         .catch(() => {
            if (live) setSignin("check-failed");
         });
      return () => {
         live = false;
      };
   }, [attempt]);

   if (switchedOn) {
      // The per-reader states, kept for the day Progress is switched on: they are unreachable until then.
      if (signin === "checking") {
         return <p className="mt-6 text-sm text-muted-foreground">Checking your sign-in…</p>;
      }
      if (signin === "check-failed") {
         return (
            <div className="mt-6">
               <p className="text-base leading-relaxed text-muted-foreground">The sign-in check failed just now. Nothing about your progress was read or lost.</p>
               <button
                  type="button"
                  onClick={() => {
                     setSignin("checking");
                     setAttempt((value) => value + 1);
                  }}
                  className="mt-5 inline-flex min-h-11 items-center rounded-lg border border-border px-5 py-2 text-sm font-semibold text-foreground transition-colors hover:border-[var(--gold)]/60"
               >
                  Try again
               </button>
            </div>
         );
      }
      if (signin === "signed-out") {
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
   }

   // Not switched on: every reader sees the same state. The one thing the sign-in check decides is whether
   // the practice-history link is offered; a failed check leaves it out without complaint.
   return (
      <div className="mt-6">
         <p className="text-base leading-relaxed text-muted-foreground">
            Progress is not switched on yet. When it is, it will hold your goals, recently viewed items,
            practice attempts and revision schedule in one place, all read from your real activity.
         </p>
         <p className="mt-4 text-base leading-relaxed text-muted-foreground">Available now:</p>
         <div className="mt-5 flex flex-wrap gap-3">
            {practiceLink(signin === "signed-in")}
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
