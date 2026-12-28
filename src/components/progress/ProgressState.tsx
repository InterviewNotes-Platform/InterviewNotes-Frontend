"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FlashcardsDueEntry } from "@/components/prepare/flashcards/FlashcardEntry";
import { preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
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

function quietRows(signedIn: boolean) {
   const practice = signedIn && practiceEnabled();
   const flashcards = signedIn && preparationFlashcardsEnabled();
   if (!practice && !flashcards) return null;
   // One quiet row in the style of the other quiet rows — never a button block (the launch-layout decision).
   return (
      <section aria-label="Practice" className="mt-8">
         <ul role="list" className="m-0 list-none divide-y divide-border p-0">
            {practice ? (
               <li data-quiet-row="" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                  <div className="min-w-0 flex-1">
                     <p className="m-0 truncate text-body text-foreground">Practice history</p>
                     <p className="m-0 text-supporting text-muted-foreground">Your past attempts.</p>
                  </div>
                  <Link href="/practice/history" prefetch={false} className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium text-foreground underline-offset-4 hover:underline md:min-h-9">
                     Open
                  </Link>
               </li>
            ) : null}
            {flashcards ? <FlashcardsDueEntry /> : null}
         </ul>
      </section>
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
         // Nothing under the card (design review 8120812022/4): the card is the only sign-in on the page.
         return null;
      }
   }

   // Not switched on: one muted line under the card, and — for a signed-in reader with Practice on — the one
   // quiet row that exists today. A failed check leaves the row out without complaint.
   return (
      <div className="mt-6">
         <p className="m-0 text-supporting text-muted-foreground">Your plan, what is due and your notes will show here once Progress opens.</p>
         {quietRows(signin === "signed-in")}
      </div>
   );
}
