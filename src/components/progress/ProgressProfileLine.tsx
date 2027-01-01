"use client";

import { useEffect, useLayoutEffect, useState } from "react";
import { preparationRepository } from "@/lib/preparation/client";
import { usePreparationRead, useSignin } from "@/components/preparation/reads";
import { clearInterviewFlag, hasInterviewFlag, setInterviewFlag, syncInterviewAttribute } from "@/lib/preparation/interviewFlag";

/** The interview date day then month, the platform's way — "15 Jan 2027"; formatted in UTC so server and browser agree. */
function interviewDateLabel(date: string): string {
   const [y, m, d] = date.split("-").map(Number);
   return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(Date.UTC(y, m - 1, d)));
}


/*
 * The interview line directly under the Progress H1 (MO-1 v1.1 F4): 'Preparing for {role}' and 'interview on
 * {date}', two lines below 640 px and one line from there up — one line cannot hold both at 320 px. The role
 * truncates with an ellipsis (the full text stays in the DOM, so screen readers read it whole); the date never
 * truncates. The same read and the same show rules the line always had: signed in with the preparation
 * experience on, shown when a role or a date is set, with only the parts that are set.
 *
 * The slot's height is a paint-time decision from the in-interview device flag — the pre-paint script on a
 * full load, the mount sync here on a client navigation — and never changes while the page is on screen. The
 * read may write the flag (the number of lines, never the content); the reserved space applies from the next
 * visit. The one exception by design: the first arrival on a device, where the line lands and moves the card
 * once.
 */
export function ProgressProfileLine({ repository: injected }: { repository?: ReturnType<typeof preparationRepository> }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const [attempt, setAttempt] = useState(0);
   useLayoutEffect(() => {
      syncInterviewAttribute();
   }, []);
   // The read's settlement is keyed by attempt alone, and this line — unlike the older sections — stays mounted
   // across a sign-out: without the bump below, the next account would see the previous learner's role and date
   // until its own read settled (Devin Review). Leaving signed-in retires every settlement, so a returning or
   // new session reads afresh and never another account's profile — and the device flag leaves with the account
   // exactly as the v1.1 rule says.
   const [prevSignin, setPrevSignin] = useState(signin);
   if (signin !== prevSignin) {
      setPrevSignin(signin);
      if (signin !== "signed-in") setAttempt((value) => value + 1);
   }
   // The device flag leaves with the account (v1.1 F4) — an effect, never the render pass, and only on the
   // definitive signed-out answer: the transient checking state must never destroy a signed-in learner's
   // flag before the session check even answers.
   useEffect(() => {
      if (signin === "signed-out") clearInterviewFlag();
   }, [signin]);
   // The read is never fired without a session — the same rule every preparation surface follows.
   const state = usePreparationRead(signin === "signed-in" ? repository : null, (repo) => repo.readProfile(), attempt);
   useEffect(() => {
      if (state.kind !== "ready") return;
      const hasContent = Boolean(state.value.target_role || state.value.interview_on);
      if (!hasContent) clearInterviewFlag();
      else setInterviewFlag(state.value.target_role && state.value.interview_on ? 2 : 1);
   }, [state]);

   if (!repository || signin !== "signed-in") return null;

   if (state.kind === "failed") {
      // Without the device flag the line is optional information and shows nothing (v1.1 F4); with it the retry
      // sits in the reserved slot and may grow it once. The button is a full-height target on its own flow,
      // never inside the truncating line.
      if (!hasInterviewFlag()) return null;
      return (
         <p className="m-0 flex min-h-11 flex-wrap items-center gap-x-2 text-supporting text-muted-foreground">
            Your profile could not be read right now.
            <button
               type="button"
               onClick={() => setAttempt((value) => value + 1)}
               className="inline-flex min-h-11 cursor-pointer items-center px-1 font-medium text-foreground underline underline-offset-4 hover:text-foreground"
            >
               Try again
            </button>
         </p>
      );
   }
   if (state.kind !== "ready") return null;
   const role = state.value.target_role;
   const date = state.value.interview_on;
   // The flag holds the number of lines the line takes on a phone — never the content — and it is written in an
   // effect below, never in the render pass; the reserved space it buys applies from the next visit, so this
   // visit's paint never renegotiates its height.
   if (!role && !date) return null;
   return (
      <p data-progress-profile="" className="m-0 flex flex-col overflow-hidden text-body text-muted-foreground sm:flex-row sm:items-baseline sm:whitespace-nowrap">
         {role ? (
            <span className="min-w-0 truncate">
               Preparing for {role}
               {!date ? "." : ""}
            </span>
         ) : null}
         {role && date ? <span className="hidden shrink-0 sm:inline">&nbsp;·&nbsp;</span> : null}
         {date ? (
            // One DOM text, the case by the place: a line of its own opens capitalized (below 640 always, a
            // lone date everywhere); following the middot from 640 it stays small. Screen readers meet it once.
            <span className={`shrink-0 [&::first-letter]:uppercase${role ? " sm:[&::first-letter]:lowercase" : ""}`}>interview on {date ? interviewDateLabel(date) : "No date set"}.</span>
         ) : null}
      </p>
   );
}
