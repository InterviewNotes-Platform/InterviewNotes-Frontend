"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";
import type { ChangedConstraintState } from "./useChangedConstraint";

/**
 * The changed constraint as design D "One line" has it: a quiet line under the brief while the change is pending or
 * there is none, and once released the change row with the whole question. The fresh arrival is the sticky bar at the
 * bottom of the page — never a dialog over the work — with the whole question in it, and the screen reader hears the
 * whole question. Nothing moves the learner, deletes their focus or discards a draft: "Got it" simply puts the bar
 * away, and "Answer" is the learner's own choice to go to the follow-ups box in step 6.
 */
/** The task text in the row and the bar: the whole question once read — never empty. Until then it says it is loading; a failed read says so and offers the retry. */
export function ChangeTaskText({ change }: { change: ChangedConstraintState }) {
   if (change.question !== null) return <p className="m-0 mt-1 text-body text-foreground">{change.question}</p>;
   if (change.questionFailed)
      return (
         <p className="m-0 mt-1 text-body text-foreground">
            The changed task could not be loaded.{" "}
            <button type="button" className="min-h-11 font-semibold text-primary underline underline-offset-2" onClick={change.retryQuestion}>
               Try again
            </button>
         </p>
      );
   return <p className="m-0 mt-1 text-body text-muted-foreground">Loading the changed task…</p>;
}

export function ChangedConstraintLine({ change, before, onToggleBefore, onAnswer }: { change: ChangedConstraintState; before: boolean; onToggleBefore: () => void; onAnswer: () => void }) {
   const constraint = change.constraint;
   if (!constraint) return null;
   if (constraint.state === "pending") {
      return (
         <p className="m-0 mt-2 text-supporting text-muted-foreground" data-testid="changed-constraint-line">
            The task may change part-way. You get no extra time.
         </p>
      );
   }
   if (constraint.state === "unavailable") {
      return (
         <p className="m-0 mt-2 text-supporting text-muted-foreground" data-testid="changed-constraint-line">
            There is no change to the task this time. Carry on.
         </p>
      );
   }
   return (
      <div className="m-0 mt-2 rounded-lg border border-border bg-surface px-4 py-3" data-testid="changed-constraint-row">
         <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <p className="m-0 text-supporting font-semibold text-foreground">
               The task changed
               {change.unseen ? <span className="ml-2 rounded-full border border-border bg-background px-2 py-0.5 text-supporting text-primary">New</span> : null}
            </p>
            <span className="flex-1" />
            {constraint.state === "released" ? (
               <div className="flex items-center gap-2">
                  <Button type="button" variant="ghost" className="min-h-11 px-2 text-supporting" onClick={onToggleBefore}>
                     {before ? "Back to now" : "See before"}
                  </Button>
                  <Button type="button" variant="ghost" className="min-h-11 px-2 text-supporting" onClick={onAnswer}>
                     Answer
                  </Button>
               </div>
            ) : null}
         </div>
         <ChangeTaskText change={change} />
      </div>
   );
}

/** The fresh arrival: a slim bar at the bottom edge, the whole question in it, focus never moved. */
export function ChangedConstraintBar({ change, onAnswer }: { change: ChangedConstraintState; onAnswer: () => void }) {
   const ref = useRef<HTMLDivElement>(null);
   const liveRef = useRef<HTMLDivElement>(null);
   // The screen reader hears the whole question once when it arrives; focus stays exactly where the learner is.
   useEffect(() => {
      if (change.unseen && liveRef.current) {
         liveRef.current.textContent = "";
         const text = change.question ? `The task changed. ${change.question}` : "The task changed.";
         const write = setTimeout(() => {
            if (liveRef.current) liveRef.current.textContent = text;
         }, 50);
         return () => clearTimeout(write);
      }
   }, [change.unseen, change.question]);
   return (
      <>
         <div ref={liveRef} aria-live="polite" className="sr-only" />
         {change.unseen ? (
            <div ref={ref} role="region" aria-label="The task changed" className="sticky bottom-0 z-40 mt-3 rounded-lg border border-border bg-background p-4 shadow-lg" data-testid="changed-constraint-bar">
               <p className="m-0 text-supporting font-semibold text-muted-foreground">The task changed</p>
               <ChangeTaskText change={change} />
               <div className="mt-3 flex flex-wrap gap-2">
                  <Button type="button" variant="outline" className="min-h-11" onClick={change.gotIt}>
                     Got it
                  </Button>
                  <Button type="button" className="min-h-11" onClick={onAnswer}>
                     Answer
                  </Button>
               </div>
            </div>
         ) : null}
      </>
   );
}
