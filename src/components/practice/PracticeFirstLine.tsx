"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { usePracticeCardsState } from "@/components/practice/CardPracticeEntry";
import { useProblemEntryState } from "@/components/practice/ProblemEntryState";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";
import { practiceEnabled } from "@/lib/practice-flag";

const KNOWN: readonly string[] = ["junior", "mid", "senior", "staff", "principal"];

/**
 * The Practise-first line (RD-1 §6.2): the one nudge above the summary — practise before reading on, because the
 * summary and everything after the problem statement contain the worked answer. It never blocks or blurs reading,
 * and it is absent whenever practice is not available to this reader for this Problem: signed out, practice off or
 * not ready, a Problem without a practice release, a premium Problem. While the reads are pending it renders nothing
 * rather than a state it would have to take back. The button goes to the one practice entry — the Practise card,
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
   const cards = usePracticeCardsState();
   const entry = useProblemEntryState();

   if (!practiceEnabled()) return null;
   const practisable = seniorities.some((value) => KNOWN.includes(value)) && (!access || access === "free");
   if (!practisable) return null;
   // Signed-out and session-pending readers see nothing: practice is not available to them here, and a line that
   // appears only to vanish is worse than none.
   if (owner == null) return null;
   if (entry?.report?.availability !== "ready") return null;
   // The open-attempt answer comes from the one batched read the page already made — pending means no line yet,
   // failed means none at all, exactly the states the card itself treats as not-offered.
   if (cards == null || cards.resume.kind !== "ok") return null;
   const active = cards.resume.map.get(contentId) ?? null;

   return (
      <div data-practice-first-line="" className="mt-8 rounded-lg border border-border bg-surface px-4 py-3">
         <p className="m-0 text-body text-pretty">
            <strong className="font-semibold">Want to try it first?</strong> Practise before reading on. The summary and everything after the problem statement contain the worked answer.
         </p>
         {active ? (
            <Button asChild className="mt-3 min-h-11 w-full sm:w-auto">
               <Link href={`/practice/attempts/${encodeURIComponent(active.attemptId)}`} prefetch={false}>
                  Resume practice
               </Link>
            </Button>
         ) : (
            <Button asChild variant="outline" className="mt-3 min-h-11 w-full sm:w-auto">
               <a href="#practice-card-heading">Practise</a>
            </Button>
         )}
      </div>
   );
}
