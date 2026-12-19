"use client";

import { Check, Circle } from "lucide-react";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { useCompletionMark } from "./CompletionMarks";

/*
 * One step's own completion mark on the Track and Module pages. The copy rule (P7-T42 A-4) allows per-entry marks only:
 * nothing here or on those pages counts, totals or infers a learner's progress through a Module or Track.
 */

/** A step's leading slot: its mark, in a fixed box so nothing moves when it arrives. */
export function StepState({ contentId }: { contentId: string }) {
   const own = useCompletionMark(contentId);
   const [state, label, Icon] =
      own === "complete"
         ? (["completed", "Completed", Check] as const)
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

/** The one chip of a Module page row: Done, then Free or Premium. */
export function StepChip({ contentId, premium }: { contentId: string; premium: boolean }) {
   const done = useCompletionMark(contentId) === "complete";
   if (!done && premium) return <PremiumMark />;
   return (
      <span className="inline-flex shrink-0 items-center rounded-full bg-[var(--track-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--track-ink)]">{done ? "Done" : "Free"}</span>
   );
}
