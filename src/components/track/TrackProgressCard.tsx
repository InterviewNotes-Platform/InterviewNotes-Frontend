"use client";

import { ArrowRight } from "lucide-react";
import { useMemo, type ReactNode } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { Button } from "@/components/ui/button";
import { useStepProgress } from "./CompletionMarks";
import { ProgressBar, percentOf, unitNoun } from "./ProgressBar";

export interface TrackStep {
   id: string;
   href: string;
   title: string;
}

/**
 * The Track header's "Your progress" card (FE-3 §6.2). Until every step's completion is known, and always for a
 * signed-out visitor, it is whatever the page gave it: the recommended start.
 */
export function TrackProgressCard({ steps, children, unit = "step", completedVerb }: { steps: TrackStep[]; children: ReactNode; unit?: string; /** Optional outcome word, for example “studied” on a design-first Track. */ completedVerb?: string }) {
   const progress = useStepProgress(useMemo(() => steps.map(({ id }) => id), [steps]));
   if (!progress) return children;
   const { done, total } = progress;
   const next = steps.find(({ id }) => id === progress.next);
   return (
      <div data-slot="progress-card" className="grid w-full shrink-0 lg:w-72">
         {/* The start card holds the box, so nothing below moves when the counts arrive. */}
         <div className="col-start-1 row-start-1" style={{ visibility: "hidden" }}>
            {children}
         </div>
         <div className="col-start-1 row-start-1 flex flex-col rounded-xl border border-border bg-background p-4">
            <p className="m-0 flex justify-between gap-3 text-xs font-semibold text-muted-foreground tabular-nums">
               <span className="tracking-[0.08em] uppercase">Your progress</span>
               <span>
                  {done} of {total} {unitNoun(unit, total)}{completedVerb ? ` ${completedVerb}` : ""}
               </span>
            </p>
            <div className="mt-2 flex items-center gap-3 text-supporting font-semibold tabular-nums">
               <ProgressBar done={done} total={total} label="Track progress" unit={unit} className="flex-1" />
               {percentOf(done, total)}%
            </div>
            {next ? (
               <>
                  <span id="track_next_note" className="sr-only">
                     {next.title}
                  </span>
                  <Button
                     asChild
                     size="lg"
                     className="mt-auto h-auto min-h-11 w-full rounded-full bg-[var(--track-ink)] px-6 text-body text-background hover:bg-[var(--track-ink)] hover:opacity-90 md:rounded-md"
                  >
                     <PendingLink href={next.href} aria-describedby="track_next_note">
                        {done ? "Continue" : "Start the Track"}
                        <ArrowRight aria-hidden="true" />
                     </PendingLink>
                  </Button>
               </>
            ) : (
               <p className="m-0 mt-auto text-body font-semibold">Track complete</p>
            )}
         </div>
      </div>
   );
}
