"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import type React from "react";
import { preparationResourceHref } from "@/lib/preparation/href";
import { newPreparationWriteKey, PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { RevisionCompletionInput, RevisionScheduleEntry } from "@/lib/preparation/types";
import { ConfidenceScale } from "./ConfidenceScale";
import { nextRevisionGap, previewGapDate, revisitWhen } from "./revision";
import { topicPresentation } from "./presentation";

type WriteState =
   | { kind: "idle" }
   | { kind: "saving" }
   | { kind: "saved"; next: string }
   | { kind: "failed" }
   | { kind: "conflict" };

type AwayState = "idle" | "saving" | "failed" | "conflict";
export type RevisionChangeReason = "success" | "conflict";

function writeInput(outcome: "not-yet" | "got-it", confidence: number | null): RevisionCompletionInput {
   return outcome === "not-yet" ? { outcome: "unsuccessful" } : { outcome: "successful", confidence: confidence ?? undefined };
}

function backWhen(nextRevisionDueAt: string, timezone: string | null): string {
   const label = revisitWhen(nextRevisionDueAt, timezone);
   return label === "Today" ? "today" : label === "Tomorrow" ? "tomorrow" : label;
}

/** The approved fixed revisit answers. “Not yet” returns tomorrow; “Got it” asks how sure and the server picks the fixed gap. */
export function RevisionAnswers({
   entry,
   detail,
   timezone,
   repository,
   onCompleted,
   onEdit,
   editButtonRef,
}: {
   entry: RevisionScheduleEntry;
   detail: string;
   timezone: string | null;
   repository: PreparationRepository;
   onCompleted: (reason?: RevisionChangeReason, message?: string) => void;
   onEdit?: () => void;
   editButtonRef?: React.Ref<HTMLButtonElement>;
}) {
   const [choosing, setChoosing] = useState(false);
   const [state, setState] = useState<WriteState>({ kind: "idle" });
   const keyRef = useRef<string | null>(null);
   const [pendingAction, setPendingAction] = useState<{ outcome: "not-yet" | "got-it"; confidence: number | null } | null>(null);
   const [awayState, setAwayState] = useState<AwayState>("idle");
   const busy = state.kind === "saving" || state.kind === "saved" || awayState === "saving";
   const topic = topicPresentation(entry.topic_keys[0]);
   const href = entry.resource ? preparationResourceHref(entry.resource) : null;

   async function complete(outcome: "not-yet" | "got-it", confidence: number | null) {
      if (busy) return;
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("rc");
      setPendingAction({ outcome, confidence });
      setState({ kind: "saving" });
      try {
         const completion = await repository.completeRevision(entry.mistake_id, writeInput(outcome, confidence), { idempotencyKey: keyRef.current });
         keyRef.current = null;
         setPendingAction(null);
         const next = backWhen(completion.next_revision_due_at, timezone);
         setState({ kind: "saved", next });
         onCompleted("success", `Saved — back ${next}.`);
      } catch (error) {
         if (error instanceof PreparationReadError && error.conflict) {
            keyRef.current = null;
            setState({ kind: "conflict" });
            onCompleted("conflict", "Your answer was not saved — the mistake changed elsewhere. The schedule has been read again.");
         } else {
            setState({ kind: "failed" });
         }
      }
   }

   async function putAway() {
      if (busy) return;
      setAwayState("saving");
      try {
         await repository.patchMistake(entry.mistake_id, { status: "resolved", version: entry.version });
         onCompleted("success", "Put away.");
      } catch (error) {
         setAwayState(error instanceof PreparationReadError && error.conflict ? "conflict" : "failed");
         if (error instanceof PreparationReadError && error.conflict) onCompleted("conflict", "Put-away was not saved — the mistake changed elsewhere. The schedule has been read again.");
      }
   }

   function retry() {
      if (pendingAction) void complete(pendingAction.outcome, pendingAction.confidence);
   }

   return (
      <div className="grid gap-3">
         {detail ? <p className="m-0 text-body text-foreground">{detail}</p> : null}
         <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-supporting text-muted-foreground">
            {href ? (
               <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center text-foreground underline underline-offset-4">
                  Open the linked page
               </Link>
            ) : entry.resource ? (
               <span>Linked {entry.resource.kind.replaceAll("_", " ")}</span>
            ) : null}
            <span>{entry.topic_keys.length ? `Topics: ${entry.topic_keys.join(", ")}` : topic.label}</span>
         </p>
         {state.kind === "saved" ? (
            <p role="status" className="m-0 font-semibold text-[var(--primary-text)]">
               Saved — back {state.next}.
            </p>
         ) : (
            <>
               <div className="grid grid-cols-2 gap-2.5">
                  <button
                     type="button"
                     aria-disabled={busy}
                     aria-pressed={state.kind === "saving" && pendingAction?.outcome === "not-yet"}
                     onClick={() => void complete("not-yet", null)}
                     className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary aria-disabled:cursor-progress aria-disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary/15"
                  >
                     Not yet
                     <small className="text-supporting font-normal text-muted-foreground">Back tomorrow</small>
                  </button>
                  <button
                     type="button"
                     aria-disabled={busy}
                     aria-expanded={choosing}
                     aria-pressed={choosing}
                     onClick={() => {
                        if (!busy) setChoosing((open) => !open);
                     }}
                     className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary aria-disabled:cursor-progress aria-disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary/15"
                  >
                     Got it
                     <small className="text-supporting font-normal text-muted-foreground">Choose how sure</small>
                  </button>
               </div>
               {choosing ? (
                  <div className="grid gap-2">
                     <p className="m-0 text-[15px] font-semibold text-foreground">How sure are you now?</p>
                     <ConfidenceScale
                        label="How sure are you now?"
                        selected={null}
                        disabled={busy}
                        busyLevel={state.kind === "saving" ? (pendingAction?.confidence ?? null) : null}
                        subtitle={(level) => {
                           const gap = nextRevisionGap(entry, level);
                           return gap === 1 ? "Tomorrow" : previewGapDate(gap, timezone);
                        }}
                        onSelect={(level) => void complete("got-it", level)}
                     />
                  </div>
               ) : null}
            </>
         )}
         {state.kind !== "saved" ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
               <button type="button" aria-disabled={busy} onClick={() => void putAway()} className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60">
                  {awayState === "saving" ? "Putting away…" : "Put away"}
               </button>
               {onEdit ? (
                  <button type="button" ref={editButtonRef} aria-disabled={busy} onClick={onEdit} className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60">
                     Edit
                  </button>
               ) : null}
            </div>
         ) : null}
         {awayState === "failed" ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">Didn&apos;t put it away.</b> Nothing is lost.
               </span>
               <button type="button" onClick={() => void putAway()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Try again
               </button>
            </div>
         ) : null}
         {awayState === "conflict" ? (
            <p role="alert" className="m-0 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <b className="text-[#83502a] dark:text-[#d9ad84]">Changed elsewhere.</b> The schedule has been read again; check it before putting it away.
            </p>
         ) : null}
         {state.kind === "failed" ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">Didn&apos;t save.</b> Nothing is lost.
               </span>
               <button type="button" onClick={retry} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Try again
               </button>
            </div>
         ) : null}
         {state.kind === "conflict" ? (
            <p role="alert" className="m-0 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <b className="text-[#83502a] dark:text-[#d9ad84]">Changed elsewhere.</b> The schedule has been read again; check it before trying once more.
            </p>
         ) : null}
      </div>
   );
}
