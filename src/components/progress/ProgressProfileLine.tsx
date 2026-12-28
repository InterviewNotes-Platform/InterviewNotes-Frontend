"use client";

import { useState } from "react";
import { preparationRepository } from "@/lib/preparation/client";
import { usePreparationRead, useSignin } from "@/components/preparation/reads";
import { dateLabel } from "@/components/behavioral-v2/ui";

/*
 * The interview line directly under the Progress H1 (the launch-layout decision): 'Preparing for {role} ·
 * interview on {date}'. The same read and the same show rules the line always had — the profile read, shown
 * only where a role or a date is set, the failed read's retry in the same slot. What changed is the place and
 * the discipline: one line high, never wrapping — the role truncates, the date never shrinks — and a 200 ms
 * fade-in behind motion-safe, so its arrival never jars. Its slot is the page's own and always rendered, so
 * the card below never moves.
 */
export function ProgressProfileLine({ repository: injected }: { repository?: ReturnType<typeof preparationRepository> }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const [attempt, setAttempt] = useState(0);
   // The read's settlement is keyed by attempt alone, and this line — unlike the older sections — stays mounted
   // across a sign-out: without the bump below, the next account would see the previous learner's role and date
   // until its own read settled (Devin Review). Leaving signed-in retires every settlement, so a returning or
   // new session reads afresh and never another account's profile.
   const [prevSignin, setPrevSignin] = useState(signin);
   if (signin !== prevSignin) {
      setPrevSignin(signin);
      if (signin !== "signed-in") setAttempt((value) => value + 1);
   }
   // The read is never fired without a session — the same rule every preparation surface follows.
   const state = usePreparationRead(signin === "signed-in" ? repository : null, (repo) => repo.readProfile(), attempt);

   if (!repository || signin !== "signed-in") return null;

   if (state.kind === "failed") {
      return (
         <p className="m-0 truncate text-supporting text-muted-foreground">
            Your profile could not be read right now.{" "}
            <button
               type="button"
               onClick={() => setAttempt((value) => value + 1)}
               className="cursor-pointer underline underline-offset-4 hover:text-foreground"
            >
               Try again
            </button>
         </p>
      );
   }
   if (state.kind !== "ready") return null;
   const role = state.value.target_role;
   const date = state.value.interview_on;
   if (!role && !date) return null;
   return (
      <p data-progress-profile="" className="m-0 flex items-baseline overflow-hidden whitespace-nowrap text-body text-muted-foreground">
         {role ? (
            <>
               <span className="shrink-0">Preparing for&nbsp;</span>
               {/* The role truncates; the date never shrinks — the line never wraps. */}
               <span className="min-w-0 truncate">
                  {role}
                  {date ? "" : "."}
               </span>
            </>
         ) : null}
         {role && date ? <span className="shrink-0">&nbsp;·&nbsp;</span> : null}
         {date ? <span className="shrink-0">interview on {dateLabel(date)}.</span> : null}
      </p>
   );
}
