"use client";

import { Check, Circle, CircleDot } from "lucide-react";
import { createContext, useContext, type ReactNode } from "react";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { useCompletionMark, useStepProgress } from "./CompletionMarks";

/*
 * The Track and Module pages' own completion marks and counts, all from recorded completions (learning-progress §2.2.9).
 */

/** The learner's next step on the Track page, so its row can say so. */
export const CurrentStepContext = createContext<string | null>(null);

/** Marks the learner's next step of the whole Track for the rows below, once every step is known. `first` are read first. */
export function CurrentStep({ trackSteps, first, children }: { trackSteps: string[]; first?: string[]; children: ReactNode }) {
   return <CurrentStepContext value={useStepProgress(trackSteps, first)?.next ?? null}>{children}</CurrentStepContext>;
}

/** " · 2 of 5 done", once every step is known. `of` false gives " · 2 done" for a section header. */
export function DoneCount({ ids, of = false }: { ids: string[]; of?: boolean }) {
   const progress = useStepProgress(ids);
   return progress ? ` · ${progress.done}${of ? ` of ${progress.total}` : ""} done` : null;
}

/** A step's leading slot: its mark, in a fixed box so nothing moves when it arrives. */
export function StepState({ contentId }: { contentId: string }) {
   const own = useCompletionMark(contentId);
   const current = useContext(CurrentStepContext) === contentId;
   const [state, label, Icon] =
      own === "complete"
         ? (["completed", "Completed", Check] as const)
         : current
           ? (["current", "Current", CircleDot] as const)
           : own === "incomplete"
           ? (["incomplete", "Not started", Circle] as const)
           : ([undefined, null, null] as const);
   return (
      <span data-slot="entry-leading" data-state={state} className="flex size-6 shrink-0 items-center justify-center text-[var(--track-ink)]">
         {Icon ? <Icon aria-hidden="true" className="size-4" /> : <span aria-hidden="true" className="size-1.5 rounded-full bg-muted-foreground" />}
         {label ? <span className="sr-only">{label} </span> : null}
      </span>
   );
}

/** The one chip of a Module page row: Done, else Current, else Free or Premium (FE-3 §6.4). */
export function StepChip({ contentId, premium }: { contentId: string; premium: boolean }) {
   const done = useCompletionMark(contentId) === "complete";
   const current = useContext(CurrentStepContext) === contentId;
   if (!done && !current && premium) return <PremiumMark />;
   return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--track-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--track-ink)]">
         {done ? "Done" : current ? "Current" : "Free"}
      </span>
   );
}
