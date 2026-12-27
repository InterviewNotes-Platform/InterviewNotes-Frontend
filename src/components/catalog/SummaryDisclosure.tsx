"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useProblemEntryState } from "@/components/practice/ProblemEntryState";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { practiceEnabled } from "@/lib/practice-flag";

const KNOWN: readonly string[] = ["junior", "mid", "senior", "staff", "principal"];

/**
 * The client chrome of the closed summary place (RD-1 §6.3): the native disclosure and the one-directional
 * auto-open, with the worked answer in short server-rendered inside as children — so the reading body never
 * enters the client bundle. The effect can only ever open, never close: signed-out readers, practice switched off,
 * a Problem that cannot be practised, and a submitted, evaluating, evaluated or revealed attempt on this Problem
 * (the same attempt read the Practise card already made — never a request of its own) open the place; every other
 * and every unknown state stays closed exactly as served.
 */
export function SummaryDisclosure({
   children,
   seniorities = [],
   access,
   owner: givenOwner,
}: {
   children: ReactNode;
   seniorities?: readonly string[];
   access?: string;
   /** Test injection only; production follows the session live. */
   owner?: string | null;
}) {
   const detailsRef = useRef<HTMLDetailsElement | null>(null);
   const { owner } = useKeyedSession(givenOwner);
   const entry = useProblemEntryState();

   const practisable = seniorities.some((value) => KNOWN.includes(value)) && (!access || access === "free");
   const terminal = entry?.report?.terminalAttempt === true;

   useEffect(() => {
      const details = detailsRef.current;
      // One-directional by construction: this effect can only ever open, and a place the reader opened themselves
      // is already open — nothing ever sets it back.
      if (!details || details.open) return;
      if (!practiceEnabled() || owner === null || !practisable || terminal) details.open = true;
   }, [owner, practisable, terminal]);

   return (
      <details ref={detailsRef} className="group mt-8 rounded-lg border border-border bg-surface" data-summary-place="">
         <summary className="relative block min-h-11 cursor-pointer list-none rounded-lg px-4 py-3 pr-12 text-left text-body font-semibold transition-micro -outline-offset-2 hover:text-[var(--primary-text)] [&::-webkit-details-marker]:hidden">
            In five lines · contains the worked answer
            <span aria-hidden="true" className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none">▾</span>
         </summary>
         <div className="border-t border-border px-4 pt-3 pb-4">{children}</div>
      </details>
   );
}
