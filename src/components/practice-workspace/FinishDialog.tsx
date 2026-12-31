"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useCallback, useEffect, useState } from "react";
import { AlertCircle, Flag } from "lucide-react";
import { Button } from "@/components/ui/button";
import { STAGE_COPY } from "@/lib/practice-workspace/stages";
import type { Position, StageStatus } from "@/lib/practice-workspace/types";
import type { DiagramState } from "./useAttemptWorkspace";
import { useEvaluationBudget, type EvaluationBudgetState } from "./useEvaluationBudget";
import type { FinishAction, FinishState } from "./useFinish";

const STATUS_WORDS: Readonly<Record<StageStatus, string>> = { not_started: "not started", in_progress: "in progress", done: "done", skipped: "skipped" };
const WORKING: Readonly<Record<FinishAction, string>> = { submit: "Saving and submitting…", reveal: "Saving and revealing…", abandon: "Saving and abandoning…" };
const countLabel = (count: number, singular: string, plural: string) => `${count} ${count === 1 ? singular : plural}`;

interface Props {
   attemptId: string;
   mode: "self" | "ai";
   /** Unsaved work makes the server-derived budget answer stale, so the check waits for the workspace to settle. */
   pending: boolean;
   positions: readonly Position[];
   statuses: ReadonlyMap<Position, StageStatus>;
   diagram: DiagramState;
   finish: { state: FinishState; start: (action: FinishAction) => void; checkAgain: () => void; dismiss: () => void };
   onReload: () => void;
}

function EvaluationBudgetNotice({ state, onRetry }: { state: EvaluationBudgetState; onRetry: () => void }) {
   if (state.kind === "idle") return null;
   if (state.kind === "waiting" || state.kind === "loading") {
      return (
         <p role="status" className="m-0 rounded-md border border-border bg-surface px-3 py-2 text-supporting text-muted-foreground">
            {state.kind === "waiting" ? "Waiting for your latest work to finish saving before checking the evaluation input size…" : "Checking the evaluation input size…"}
         </p>
      );
   }
   if (state.kind === "unavailable") {
      return (
         <div role="status" className="grid gap-2 rounded-md border border-border bg-surface px-3 py-2">
            <p className="m-0 text-supporting text-muted-foreground">We could not check the evaluation input size. You can still submit; the server checks again before freezing your answer.</p>
            <div>
               <Button type="button" variant="outline" className="min-h-11" onClick={onRetry}>
                  Check again
               </Button>
            </div>
         </div>
      );
   }
   const { budget } = state;
   if (budget.final_evaluation_available === false) {
      return (
         <div role="note" className="flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="m-0 text-supporting text-foreground">Final AI evaluation is not included in your current plan. Submitting freezes your work for self-guided review; no AI score is calculated.</p>
         </div>
      );
   }
   // §6.6: monthly exhaustion is a factual capacity state, never a submit blocker — the freeze always proceeds.
   if (budget.final_evaluation_monthly_exhausted === true) {
      const resets = budget.final_evaluation_monthly_resets_at ? new Date(budget.final_evaluation_monthly_resets_at).toLocaleDateString(undefined, { day: "numeric", month: "short" }) : null;
      return (
         <div role="note" className="flex items-start gap-2 rounded-md border border-border bg-surface px-3 py-2" data-monthly-exhausted="">
            <AlertCircle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="m-0 text-supporting text-foreground">
               {`You’ve used this period’s final evaluations. Your submission is saved, and you can use self-review now.${resets ? ` Final evaluations renew on ${resets}.` : ""}`}
            </p>
         </div>
      );
   }
   if (!budget.near_limit && !budget.split_required && budget.can_evaluate) return null;
   const estimate = `estimated ${budget.input_tokens.toLocaleString()} input tokens; input limit ${budget.input_limit.toLocaleString()}`;
   const blocked = !budget.can_evaluate;
   const inputInfeasible = budget.input_infeasible === true;
   const budgetExceeded = budget.attempt_budget_exceeded === true;
   const shorteningCanFit = budget.budget_shortening_can_fit === true;
   const text = blocked
      ? budgetExceeded && inputInfeasible
        ? shorteningCanFit
          ? `The server reports that this answer both cannot be evaluated within the final-evaluation input limits, even in bounded parts, and does not fit the remaining final-evaluation token budget (${estimate}). A shorter or revised submission must pass both checks before evaluation can occur. Submitting it unchanged is expected to fail before freezing, and the attempt will stay active.`
          : `The server reports that this answer both cannot be evaluated within the final-evaluation input limits, even in bounded parts, and does not fit the remaining final-evaluation token budget (${estimate}). The budget check cannot be satisfied by shortening this answer, so shortening alone cannot restore evaluation. Submitting it unchanged is expected to fail before freezing, and the attempt will stay active.`
        : budgetExceeded && !shorteningCanFit
          ? `The server reports that final evaluation cannot fit within this attempt's remaining token budget, even for the smallest possible evaluation input, because earlier AI usage is counted (${estimate}). Shortening the answer cannot restore evaluation for this attempt. Submitting freezes and preserves your work; evaluation is expected to stop before a result is produced. You can close without evaluation for self-guided review, or retry only if the same submission later fits.`
          : budgetExceeded && shorteningCanFit
            ? `The server reports that this answer does not fit the remaining final-evaluation token budget (${estimate}). A shorter submission can still be evaluated. Revise or shorten the answer, then check again; submitting it unchanged is expected to fail before freezing, and the attempt will stay active.`
            : inputInfeasible
              ? `The server reports that this answer cannot be evaluated within the final-evaluation input limits, even in bounded parts (${estimate}). Revise or shorten the answer, then check again. Submitting it unchanged is expected to fail before freezing; the attempt will stay active.`
              : `The server reports that this answer cannot be evaluated with the available final-evaluation input budget (${estimate}). Revise or shorten the answer, then check again. Submitting it unchanged is expected to fail before freezing; the attempt will stay active.`
      : budget.split_required
        ? `This answer is large (${estimate}). Final evaluation remains available; the server may evaluate it in bounded parts because of its length.`
        : `This answer is close to the final-evaluation input limit (${estimate}). You can still submit; shortening it now reduces the chance that evaluation needs bounded parts.`;
   return (
      <div role={blocked ? "alert" : "note"} className={`flex items-start gap-2 rounded-md border px-3 py-2 ${blocked ? "border-destructive/40 bg-destructive/5" : "border-amber-400/60 bg-amber-50/70 dark:border-amber-500/50 dark:bg-amber-950/20"}`}>
         <AlertCircle aria-hidden="true" className={`mt-0.5 size-4 shrink-0 ${blocked ? "text-destructive" : "text-amber-600 dark:text-amber-400"}`} />
         <p className="m-0 text-supporting text-foreground">{text}</p>
      </div>
   );
}

function EvaluationBudgetCheck({ attemptId, saved, checkId, onState }: { attemptId: string; saved: boolean; checkId: number; onState: (checkId: number, state: EvaluationBudgetState) => void }) {
   const budget = useEvaluationBudget(attemptId, saved);
   useEffect(() => {
      onState(checkId, budget.state);
   }, [checkId, onState, budget.state]);
   return <EvaluationBudgetNotice state={budget.state} onRetry={budget.refresh} />;
}

function Message({ state, diagram, onReload, checkAgain }: { state: FinishState; diagram: DiagramState; onReload: () => void; checkAgain: () => void }) {
   if (state.kind === "working") return <p className="m-0">{WORKING[state.action]}</p>;
   if (state.kind === "blocked") {
      if (state.reason === "diagram_loading") return <p className="m-0">Your diagram is still loading. Wait a moment, then try again.</p>;
      if (state.reason === "diagram_failed")
         return (
            <div className="grid gap-2">
               <p className="m-0">Your diagram could not be read, so nothing was sent. Load it first.</p>
               {diagram.kind === "failed" ? (
                  <div>
                     <Button type="button" variant="outline" className="min-h-11" onClick={diagram.retry}>
                        Load the diagram
                     </Button>
                  </div>
               ) : null}
            </div>
         );
      return <p className="m-0">Some work is not saved yet, so nothing was sent. The save status shows what needs attention; try again once it says Saved.</p>;
   }
   if (state.kind === "release_required")
      return <p className="m-0">Not finished yet. The task has changed. The change is now shown under the brief — read it, then press Finish again.</p>;
   if (state.kind === "unknown")
      return (
         <div className="grid gap-2">
            <p className="m-0">We could not confirm the result, so nothing is shown as ended yet. Your work stays locked until we know.</p>
            <div>
               <Button type="button" className="min-h-11" onClick={checkAgain}>
                  Check again
               </Button>
            </div>
         </div>
      );
   if (state.kind === "conflict")
      return (
         <div className="grid gap-2">
            <p className="m-0">Your work was changed in another tab or device after you last saved here. Nothing was submitted. Load the latest saved work, review it, then submit.</p>
            <div>
               <Button type="button" className="min-h-11" onClick={onReload}>
                  Load the latest saved work
               </Button>
            </div>
         </div>
      );
   if (state.kind === "failed") {
      if (state.code === "ai_input_too_large")
         return <p className="m-0">The server could not evaluate an answer of this size within the final-evaluation input limits. Nothing was submitted or frozen; the attempt is still active. Shorten or revise the answer, then submit again.</p>;
      return <p className="m-0">{state.signedOut ? "Your session has ended. Sign in again; your saved work is kept." : "Nothing was changed. Try again."}</p>;
   }
   return null;
}

/**
 * Ending an attempt: a review of what will be submitted, then submit, or one of the other two endings (reveal, abandon), each with
 * its own explicit confirmation. Placed in the sticky header, so the phone's Canvas/Outline switch never covers it.
 */
export function FinishDialog({ attemptId, mode, pending, positions, statuses, diagram, finish, onReload }: Props) {
   const [open, setOpen] = useState(false);
   const [view, setView] = useState<FinishAction>("submit");
   const [budgetCheckId, setBudgetCheckId] = useState(0);
   const [budgetReport, setBudgetReport] = useState<{ checkId: number; state: EvaluationBudgetState } | null>(null);
   const reportBudget = useCallback((checkId: number, state: EvaluationBudgetState) => setBudgetReport({ checkId, state }), []);
   const busy = finish.state.kind === "working";
   const unresolved = finish.state.kind === "unknown";
   const graph = diagram.kind === "ready" ? diagram.engine.getSnapshot().saved.graph : null;
   const budgetSettled = budgetReport?.checkId === budgetCheckId && (budgetReport.state.kind === "ready" || budgetReport.state.kind === "unavailable");
   const budgetChecking = view === "submit" && mode === "ai" && (pending || !budgetSettled);
   const close = (next: boolean) => {
      if (busy || unresolved) return;
      setOpen(next);
      if (!next) {
         setView("submit");
         finish.dismiss();
      }
   };
   const title = view === "submit" ? "Submit this attempt?" : view === "reveal" ? "Reveal the reference without submitting?" : "Abandon this attempt?";
   return (
      <Dialog.Root open={open || busy || unresolved} onOpenChange={close}>
         <Dialog.Trigger asChild>
            <Button type="button" className="min-h-11 gap-2" onClick={() => setBudgetCheckId((value) => value + 1)}>
               <Flag aria-hidden="true" className="size-4" />
               Finish
            </Button>
         </Dialog.Trigger>
         <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content
               onPointerDownOutside={(event) => event.preventDefault()}
               className="bg-background fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-lg border p-6 shadow-lg"
            >
               <Dialog.Title className="m-0 font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-subsection text-foreground">{title}</Dialog.Title>
               <Dialog.Description asChild>
                  <div className="grid gap-3 text-body text-muted-foreground">
                     {view === "submit" && mode === "ai" ? (
                        <div aria-live="polite" className="empty:hidden">
                           <EvaluationBudgetCheck key={pending ? "saving" : "saved"} attemptId={attemptId} saved={!pending} checkId={budgetCheckId} onState={reportBudget} />
                        </div>
                     ) : null}
                     {view === "submit" ? (
                        <>
                           <p className="m-0">Your saved work is frozen as it is now and becomes read-only. You can then compare it with the reference and mark your own self-review. Stages that are not done are submitted as they are.</p>
                           <ul className="m-0 grid list-none gap-1 p-0 text-foreground">
                              {positions.map((position) => (
                                 <li key={position}>
                                    {STAGE_COPY[position].label}: {STATUS_WORDS[statuses.get(position) ?? "not_started"]}
                                 </li>
                              ))}
                              <li>{graph ? `Diagram: ${countLabel(graph.nodes.length, "component", "components")}, ${countLabel(graph.edges.length, "connection", "connections")}` : "Diagram: not loaded"}</li>
                           </ul>
                        </>
                     ) : view === "reveal" ? (
                        <p className="m-0">The attempt ends without a submission and becomes read-only. The reveal is recorded in its history. You can still mark your self-review.</p>
                     ) : (
                        <p className="m-0">The attempt ends and becomes read-only. Abandoning deletes nothing: your work stays in your attempts and in your export.</p>
                     )}
                  </div>
               </Dialog.Description>
               <div role="status" aria-live="polite" className="text-body text-foreground empty:hidden">
                  <Message state={finish.state} diagram={diagram} onReload={onReload} checkAgain={finish.checkAgain} />
               </div>
               <div className="flex flex-wrap justify-end gap-3">
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy || unresolved} onClick={() => (view === "submit" ? close(false) : setView("submit"))}>
                     {view === "submit" ? "Keep working" : "Back"}
                  </Button>
                  {/* release_required: the change is on the page behind this dialog and the copy says read it, then press
                      Finish again — submitting from the still-open dialog would freeze the answer unseen, so here it cannot.
                      Only submit carries the freeze: revealing and abandoning end nothing the change protects. */}
                  <Button type="button" variant={view === "abandon" ? "destructive" : "default"} className="min-h-11" disabled={busy || unresolved || budgetChecking || (view === "submit" && finish.state.kind === "release_required")} aria-busy={busy || undefined} onClick={() => finish.start(view)}>
                     {view === "submit" ? "Submit attempt" : view === "reveal" ? "Reveal the reference" : "Abandon attempt"}
                  </Button>
               </div>
               {view === "submit" ? (
                  <div className="grid gap-2 border-t border-border pt-4">
                     <p className="m-0 text-supporting text-muted-foreground">Other ways to end</p>
                     <div className="flex flex-wrap gap-3">
                        <Button type="button" variant="ghost" className="min-h-11" disabled={busy || unresolved} onClick={() => setView("reveal")}>
                           Reveal the reference instead
                        </Button>
                        <Button type="button" variant="ghost" className="min-h-11" disabled={busy || unresolved} onClick={() => setView("abandon")}>
                           Abandon this attempt
                        </Button>
                     </div>
                  </div>
               ) : null}
            </Dialog.Content>
         </Dialog.Portal>
      </Dialog.Root>
   );
}
