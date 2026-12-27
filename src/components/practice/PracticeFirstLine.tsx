"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { useProblemEntryState } from "@/components/practice-workspace/ProblemEntryState";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { practiceEnabled } from "@/lib/practice-flag";

const KNOWN: readonly string[] = ["junior", "mid", "senior", "staff", "principal"];

/**
 * The Practice-first line (RD-1 §6.2): the one nudge above the summary — practice before reading on, because the
 * summary and everything after the problem statement contain the worked answer. It never blocks or blurs reading,
 * and it is absent whenever practice is not available to this reader for this Problem: signed out, practice off or
 * not ready, a Problem without a practice release, a premium Problem. While the reads are pending it renders nothing
 * rather than a state it would have to take back. The button goes to the one practice entry — the Practice card,
 * which owns the level choice and the acknowledgement — or straight to the open attempt when there is one.
 */
export function PracticeFirstLine({
   contentId,
   seniorities,
   access,
   owner: givenOwner,
}: {
   contentId: string;
   seniorities: readonly string[];
   access?: string;
   /** Test injection only; production follows the session live. */
   owner?: string | null;
}) {
   const { owner } = useKeyedSession(givenOwner);
   const entry = useProblemEntryState();

   if (!practiceEnabled()) return null;
   const practisable = seniorities.some((value) => KNOWN.includes(value)) && (!access || access === "free");
   if (!practisable) return null;
   // Signed-out and session-pending readers see nothing: practice is not available to them here, and a line that
   // appears only to vanish is worse than none.
   if (owner == null) return null;
   if (entry?.report?.availability !== "ready") return null;
   // The open-attempt answer is the card's own read answer, published beside the capability: pending means no line
   // yet, failed means none at all — never a state the line would have to take back.
   if (entry.report.activeResolved !== true) return null;
   const activeId = entry.report.activeAttemptId;
   // Once the learner has a submitted or revealed attempt and none open there is nothing left to protect: the box
   // opens by itself and the line would only repeat it. Resume stays whenever an attempt is open (8117133369/2).
   if (entry.report.terminalAttempt === true && !activeId) return null;

   return (
      <div
         data-practice-first-line=""
         className="mt-8 rounded-lg border px-4 py-3"
         style={{
            // The stronger tint of the design review (look 6): about 11 % of --primary over --background.
            backgroundColor: "color-mix(in srgb, var(--primary) 11%, var(--background))",
            borderColor: "color-mix(in srgb, var(--primary) 30%, var(--background))",
         }}
      >
         <p className="m-0 text-body">
            <strong className="font-semibold">Want to try it first?</strong> Practice before reading on. The summary and everything after the problem statement contain the worked answer.
         </p>
         {activeId ? (
            <Button asChild className="mt-3 min-h-11 w-full sm:w-auto">
               <Link href={`/practice/attempts/${encodeURIComponent(activeId)}`} prefetch={false}>
                  Resume practice
               </Link>
            </Button>
         ) : (
            <Button asChild variant="outline" className="mt-3 min-h-11 w-full sm:w-auto">
               <a href="#practice-card-heading">Practice</a>
            </Button>
         )}
      </div>
   );
}
