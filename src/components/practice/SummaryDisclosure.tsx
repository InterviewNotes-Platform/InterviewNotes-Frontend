"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { useProblemEntryState } from "@/components/practice-workspace/ProblemEntryState";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { practiceEnabled } from "@/lib/practice-flag";

const KNOWN: readonly string[] = ["junior", "mid", "senior", "staff", "principal"];

/**
 * The client chrome of the closed summary place (RD-1 §6.3): the native disclosure and the one-directional
 * auto-open, with the worked answer in short server-rendered inside as children — so the reading body never
 * enters the client bundle. The effect can only ever open, never close: signed-out readers, practice switched off,
 * a Problem that cannot be practiced, and a submitted, evaluating, evaluated or revealed attempt on this Problem
 * (the same attempt read the Practice card already made — never a request of its own) open the place; every other
 * and every unknown state stays closed exactly as served.
 */
export function SummaryDisclosure({
   children,
   seniorities = [],
   access,
   serveOpen = false,
   owner: givenOwner,
   id,
}: {
   children: ReactNode;
   seniorities?: readonly string[];
   access?: string;
   /** What the server already knows: practice switched off in the build, or a Problem without practice levels or
       with paid access — the box is served open, so the page never moves after loading (integrator, 8116524593). */
   serveOpen?: boolean;
   /** Test injection only; production follows the session live. */
   owner?: string | null;
   /** The summary section's anchor: the place keeps the deep-link contract every section always had — and the
       released id reaches the reader in every channel, exactly as when the summary rendered as an ordinary section. */
   id?: string;
}) {
   const detailsRef = useRef<HTMLDetailsElement | null>(null);
   const { generation, owner } = useKeyedSession(givenOwner);
   const entry = useProblemEntryState();

   const practisable = seniorities.some((value) => KNOWN.includes(value)) && (!access || access === "free");
   const terminal = entry?.report?.terminalAttempt === true;
   // The server's own answers that practice cannot be used here open the box too — it is "a Problem the learner
   // can't practice" in the approved rule; only a check still running or a failed check keeps it closed.
   const practiceUnavailable = entry?.report?.availability === "service-unavailable" || entry?.report?.availability === "not-ready";

   // The reader's own toggle wins over every later opening: once they close the box no state resolution reopens it.
   // The flag is bound to the session generation it happened in: the key remounts the box for another account, and
   // the FIRST reader's toggle must not stop the box opening by itself for the second (8118375574).
   const toggledRef = useRef<number | null>(null);

   useEffect(() => {
      const details = detailsRef.current;
      // One-directional by construction: this effect can only ever open, and a place the reader opened themselves
      // is already open — nothing ever sets it back. And it never undoes what the reader did: the session resolving
      // after they already closed the box must not reopen it (the browser pin toggles both ways to prove it).
      if (!details || details.open || toggledRef.current === generation) return;
      if (!practiceEnabled() || owner === null || !practisable || terminal || practiceUnavailable) details.open = true;
   }, [owner, practisable, terminal, practiceUnavailable, generation]);

   return (
      // Another account in the same open page starts again from the served state: the key remounts the disclosure,
      // so reader A's open box — whether it opened itself or A opened it — is closed again for reader B, who can
      // still practice. Nothing else ever closes it: the effect above only ever opens.
      <details key={generation} ref={detailsRef} {...(serveOpen ? {} : { "data-open-close": "" })} open={serveOpen} onToggle={() => { toggledRef.current = generation; }} id={id} className="group mt-8 scroll-mt-48 rounded-lg border border-border bg-surface" data-summary-place="">
         <summary className="relative block min-h-11 cursor-pointer list-none rounded-lg px-4 py-3 pr-12 text-left text-body font-semibold transition-micro -outline-offset-2 hover:text-[var(--primary-text)] [&::-webkit-details-marker]:hidden">
            <span className="text-supporting font-semibold uppercase tracking-wide text-muted-foreground">In five lines</span>{" "}
<span className="text-supporting font-normal text-muted-foreground">contains the worked answer</span>
            <span aria-hidden="true" className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none">▾</span>
         </summary>
         <div className="border-t border-border px-4 pt-3 pb-4">{children}</div>
      </details>
   );
}
