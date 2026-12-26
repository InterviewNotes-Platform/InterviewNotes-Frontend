"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";

/**
 * The Progress page's state island (spec §5.6): the server render carries no learner fact — the page
 * asks who is reading with the reader's own token and shows one honest state. No number is ever
 * invented: until the learner's real reads answer, the page shows the empty state with one next action.
 */
export function ProgressState() {
   const [state, setState] = useState<"checking" | "signed-out" | "empty">("checking");

   useEffect(() => {
      let live = true;
      createClient()
         .auth.getSession()
         .then(({ data }) => {
            if (!live) return;
            // Signed in, and nothing read yet: the empty state is the honest one — every real figure
            // arrives with the preparation client, never a placeholder.
            setState(data.session ? "empty" : "signed-out");
         })
         .catch(() => {
            if (live) setState("signed-out");
         });
      return () => {
         live = false;
      };
   }, []);

   if (state === "checking") {
      return <p className="mt-6 text-sm text-muted-foreground">Checking your sign-in…</p>;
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
               href="/login?next=/progress"
               className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
            >
               Sign in
            </Link>
         </div>
      );
   }

   return (
      <div className="mt-6">
         <p className="text-base leading-relaxed text-muted-foreground">
            Nothing here yet. Progress fills in as you read, practise and revise — your goals, recently viewed items,
            attempts and revision schedule appear here once they exist.
         </p>
         <p className="mt-4 text-base leading-relaxed text-muted-foreground">One good first step:</p>
         <Link
            href="/tracks"
            className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
         >
            Browse Tracks and start reading
         </Link>
      </div>
   );
}
