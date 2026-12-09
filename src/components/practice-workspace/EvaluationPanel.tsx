"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { newIdempotencyKey, type PracticeResult } from "@/lib/practice-workspace/client";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import type { EvaluationDimensionOut, EvaluationEvidenceOut, EvaluationOut, EvaluationResultOut, EvaluationSignal } from "@/lib/practice-workspace/types";
import { isKnownPosition, OTHER_NOTES_LABEL, STAGE_COPY, stageFields } from "@/lib/practice-workspace/stages";
import { usePracticeSession } from "./practiceSession";

const ERROR_COPY: Record<string, string> = {
   ai_unavailable: "The AI provider was unavailable, so the evaluation did not finish.",
   ai_busy: "The evaluation service was at capacity, so the evaluation did not finish.",
   ai_quota_exhausted: "The evaluation could not start within the current AI allowance.",
   evaluation_failed: "The evaluation did not finish. Your submitted work is safe.",
};

function refusal(result: PracticeResult<unknown>): string {
   if (result.status === "unavailable") return "We could not confirm that request. Try again; the same operation is not repeated.";
   if (result.status === "unauthenticated") return "Your session has ended. Sign in again to continue.";
   if (result.status === "failed" && result.code === "retry_exhausted") return "This evaluation has no retries left. You can close it and keep your submitted work.";
   if (result.status === "failed" && result.code === "ai_consent_required") return "AI-guided practice needs your current consent before the evaluation can be retried.";
   if (result.status === "failed" && result.code === "ai_busy") return AI_BUSY_MESSAGE;
   if (result.status === "failed" && result.code === "ai_quota_exhausted") return quotaMessage(result);
   if (result.status === "failed" && result.code === "ai_unavailable") return "AI evaluation is unavailable right now. Your submitted work is safe.";
   return "We could not update the evaluation. Your submitted work is safe.";
}

type ResultState =
   | { kind: "idle" }
   | { kind: "loading" }
   | { kind: "ready"; data: EvaluationResultOut }
   | { kind: "failed"; message: string; retryable: boolean };

const LEVEL_NAME: Readonly<Record<NonNullable<EvaluationDimensionOut["level"]>, string>> = {
   not_yet_shown: "Not yet shown",
   partly_shown: "Partly shown",
   clearly_shown: "Clearly shown",
};
const SIGNAL_NAME: Readonly<Record<EvaluationSignal, string>> = {
   present: "Present",
   partial: "Partly present",
   absent: "Absent",
   not_applicable: "Not applicable",
};
const REASONING_ROWS: readonly { key: keyof EvaluationDimensionOut["reasoning"]; label: string }[] = [
   { key: "states_choice", label: "States a choice" },
   { key: "links_to_requirement_or_assumption", label: "Links it to a requirement or assumption" },
   { key: "names_alternative", label: "Names an alternative" },
   { key: "states_trade_off_cost", label: "States the trade-off cost" },
   { key: "addresses_failure_or_operation", label: "Addresses failure or operation" },
   { key: "adapts_to_changed_constraint", label: "Adapts to a changed constraint" },
];

function dimensionName(id: string): string {
   const words = id.replace(/^rubric-/, "").split(/[-_]+/).filter(Boolean);
   return words.length === 0 ? id : words.map((word) => word[0].toUpperCase() + word.slice(1)).join(" ");
}

function resultFailure(result: PracticeResult<unknown>): ResultState {
   if (result.status === "unauthenticated") return { kind: "failed", message: "Your session has ended. Sign in again to read the evaluation.", retryable: false };
   if (result.status === "notFound") return { kind: "failed", message: "This evaluation result is not available now. Your submitted work is safe.", retryable: false };
   if (result.status === "failed" && result.code === "content_withdrawn") return { kind: "failed", message: "This Problem has been withdrawn, so its evaluation result is no longer shown. Your submitted work is safe.", retryable: false };
   return { kind: "failed", message: "We could not load the evaluation result. Your submitted work is safe.", retryable: true };
}

function statusLabel(dimension: EvaluationDimensionOut): string {
   if (dimension.status === "unassessable") return "Not assessable this time";
   if (dimension.status === "ambiguous") return "Ambiguous";
   return dimension.level ? LEVEL_NAME[dimension.level] : "Assessed";
}

function evidenceSourceLabel(item: EvaluationEvidenceOut): string {
   if (item.alias) return item.alias;
   const source = item.source_id;
   if (source.startsWith("stage:")) {
      const rest = source.slice("stage:".length);
      const slash = rest.indexOf("/");
      const position = slash < 0 ? rest : rest.slice(0, slash);
      const field = slash < 0 ? "" : rest.slice(slash + 1);
      if (isKnownPosition(position)) {
         const label = stageFields(position).find((candidate) => candidate.key === field)?.label ?? OTHER_NOTES_LABEL;
         return `${STAGE_COPY[position].label} · ${label}`;
      }
      return "Your written answer";
   }
   if (source.startsWith("node:")) return "Diagram component";
   if (source.startsWith("edge:")) return "Diagram connection";
   if (source.startsWith("boundary:")) return "Diagram boundary";
   if (source.startsWith("event:")) return "Your interview answer";
   return "Your submitted work";
}

function ResultBody({ result }: { result: EvaluationResultOut }) {
   return (
      <div className="grid gap-4 border-t border-border pt-4">
         <div>
            <h3 className="m-0 text-body font-semibold text-foreground">AI feedback</h3>
            <p className="m-0 mt-1 text-supporting text-muted-foreground">
               Generation {result.generation} · {result.completeness === "partial" ? "Partial result" : "Complete result"}
            </p>
         </div>
         <details className="text-body">
            <summary className="min-h-11 cursor-pointer content-center text-primary">Result details</summary>
            <dl className="m-0 grid gap-2 pt-1 text-supporting">
               <div>
                  <dt className="inline font-semibold text-muted-foreground">Feedback ID: </dt>
                  <dd className="m-0 inline break-all">{result.feedback_id}</dd>
               </div>
               <div>
                  <dt className="inline font-semibold text-muted-foreground">Rubric version: </dt>
                  <dd className="m-0 inline break-all">{result.rubric_version}</dd>
               </div>
            </dl>
         </details>
         <div className="grid gap-4 md:grid-cols-2">
            <section aria-label="Strengths" className="rounded-md border border-border bg-background p-3">
               <h4 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">Strengths</h4>
               {result.overall.strengths.length ? (
                  <ul className="m-0 mt-2 grid list-disc gap-1 pl-5 text-body">
                     {result.overall.strengths.map((item) => (
                        <li key={item}>{item}</li>
                     ))}
                  </ul>
               ) : (
                  <p className="m-0 mt-2 text-body text-muted-foreground">No overall strengths were recorded.</p>
               )}
            </section>
            <section aria-label="Next steps" className="rounded-md border border-border bg-background p-3">
               <h4 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">Next steps</h4>
               {result.overall.next_steps.length ? (
                  <ul className="m-0 mt-2 grid list-disc gap-1 pl-5 text-body">
                     {result.overall.next_steps.map((item) => (
                        <li key={item}>{item}</li>
                     ))}
                  </ul>
               ) : (
                  <p className="m-0 mt-2 text-body text-muted-foreground">No overall next steps were recorded.</p>
               )}
            </section>
         </div>
         <ol className="m-0 grid list-none gap-3 p-0">
            {result.dimensions.map((dimension) => (
               <li key={dimension.dimension_id} className="rounded-md border border-border bg-background p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                     <h4 className="m-0 text-body font-semibold text-foreground">{dimensionName(dimension.dimension_id)}</h4>
                     <span className="rounded-full border border-border px-2.5 py-0.5 text-supporting text-muted-foreground">{statusLabel(dimension)}</span>
                  </div>
                  {dimension.comment ? <p className="m-0 mt-2 text-body text-foreground">{dimension.comment}</p> : null}
                  {dimension.evidence.length ? (
                     <div className="mt-3">
                        <p className="m-0 text-supporting font-semibold text-muted-foreground">Evidence from your work</p>
                        <ul className="m-0 mt-1 grid gap-2 pl-0 text-body">
                           {dimension.evidence.map((item, index) => (
                              <li key={`${item.source_id}:${index}`} className="list-none border-l-2 border-border pl-3">
                                 <q className="whitespace-pre-wrap">{item.quote}</q>
                                 <span className="block break-all text-supporting text-muted-foreground">{evidenceSourceLabel(item)}</span>
                              </li>
                           ))}
                        </ul>
                     </div>
                  ) : null}
                  {dimension.open_questions.length ? (
                     <div className="mt-3">
                        <p className="m-0 text-supporting font-semibold text-muted-foreground">Open questions</p>
                        <ul className="m-0 mt-1 grid list-disc gap-1 pl-5 text-body">
                           {dimension.open_questions.map((item) => (
                              <li key={item}>{item}</li>
                           ))}
                        </ul>
                     </div>
                  ) : null}
                  <details className="mt-3 text-body">
                     <summary className="min-h-11 cursor-pointer content-center text-primary">Reasoning signals</summary>
                     <dl className="m-0 grid gap-2 pt-1">
                        {REASONING_ROWS.map((row) => (
                           <div key={row.key} className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-baseline">
                              <dt className="text-muted-foreground">{row.label}</dt>
                              <dd className="m-0 font-medium">{SIGNAL_NAME[dimension.reasoning[row.key]]}</dd>
                           </div>
                        ))}
                     </dl>
                  </details>
               </li>
            ))}
         </ol>
      </div>
   );
}

/**
 * The AI evaluation lifecycle after submit: poll only while the job is active, then show completion, a partial result's retry,
 * or failure with retry and close. Closing waives evaluation; it never discards or reopens the submitted work.
 */
export function EvaluationPanel({ attemptId, initial, onChanged }: { attemptId: string; initial: EvaluationOut | null; onChanged?: () => void }) {
   const { client, signal } = usePracticeSession();
   const [evaluation, setEvaluation] = useState<EvaluationOut | null>(initial);
   const [note, setNote] = useState<string | null>(null);
   const [resultState, setResultState] = useState<ResultState>({ kind: "idle" });
   const [resultRound, setResultRound] = useState(0);
   const requestedResult = useRef<string | null>(null);
   const [busy, setBusy] = useState<"poll" | "retry" | "close" | null>(null);
   const retryKey = useRef<string | null>(null);
   const reported = useRef<string | null>(null);
   const observedLive = useRef(false);
   const [pollRound, setPollRound] = useState(0);

   useEffect(() => {
      if (!evaluation || (evaluation.state !== "queued" && evaluation.state !== "waiting_for_capacity" && evaluation.state !== "running")) return;
      observedLive.current = true;
      const delay = Math.max(1, evaluation.poll_after_seconds ?? 2) * 1000;
      const timer = window.setTimeout(() => {
         setBusy("poll");
         void client.getEvaluation(attemptId, { signal }).then((result) => {
            setBusy(null);
            if (signal.aborted) return;
            if (result.status === "ok") setEvaluation(result.data);
            else {
               setNote(refusal(result));
               setPollRound((round) => round + 1);
            }
         });
      }, delay);
      return () => window.clearTimeout(timer);
   }, [client, signal, attemptId, evaluation, pollRound]);

   useEffect(() => {
      if (!evaluation || evaluation.state !== "completed" || !evaluation.feedback_id) return;
      const key = `${evaluation.feedback_id}:${evaluation.updated_at}`;
      if (requestedResult.current === key) return;
      requestedResult.current = key;
      setResultState({ kind: "loading" });
      void client.getEvaluationResult(attemptId, { signal }).then((result) => {
         if (signal.aborted) return;
         if (result.status === "ok") setResultState({ kind: "ready", data: result.data });
         else setResultState(resultFailure(result));
      });
   }, [client, signal, attemptId, evaluation, resultRound]);

   useEffect(() => {
      if (!evaluation || !onChanged) return;
      if (observedLive.current && (evaluation.state === "completed" || evaluation.state === "failed" || evaluation.state === "cancelled") && reported.current !== evaluation.updated_at + evaluation.state) {
         reported.current = evaluation.updated_at + evaluation.state;
         const timer = window.setTimeout(onChanged, 1200);
         return () => window.clearTimeout(timer);
      }
   }, [evaluation, onChanged]);

   if (!evaluation) return null;

   async function retryEvaluation() {
      if (busy) return;
      setBusy("retry");
      setNote(null);
      retryKey.current ??= newIdempotencyKey();
      const result = await client.retryEvaluation(attemptId, retryKey.current, { signal });
      setBusy(null);
      if (signal.aborted) return;
      if (result.status === "ok") {
         retryKey.current = null;
         setEvaluation(result.data);
      } else if (result.status !== "unavailable") retryKey.current = null;
      if (result.status !== "ok") setNote(refusal(result));
   }

   async function closeEvaluation() {
      if (busy) return;
      setBusy("close");
      setNote(null);
      const result = await client.closeEvaluation(attemptId, { signal });
      setBusy(null);
      if (signal.aborted) return;
      if (result.status === "ok") {
         setEvaluation((current) => (current ? { ...current, state: "cancelled" } : current));
         onChanged?.();
      } else setNote(refusal(result));
   }

   const active = evaluation.state === "queued" || evaluation.state === "waiting_for_capacity" || evaluation.state === "running";
   const title = active ? "Evaluating your submission" : evaluation.state === "completed" ? "Evaluation complete" : evaluation.state === "cancelled" ? "Evaluation closed" : "Evaluation did not finish";
   const body = active
      ? evaluation.state === "waiting_for_capacity"
         ? "Your submission is waiting for evaluation capacity. You can leave this page; it will keep its place."
         : "Your submission is being evaluated. This usually takes a short time; you can leave and come back."
      : evaluation.state === "completed"
        ? evaluation.completeness === "partial"
           ? "The evaluation finished, but part of it could not be completed. You can retry it or continue with your submitted work."
           : "Your evaluation is ready with your submitted attempt."
        : evaluation.state === "cancelled"
          ? "The evaluation was closed. Your submitted work remains available."
          : ERROR_COPY[evaluation.error_code ?? "evaluation_failed"] ?? ERROR_COPY.evaluation_failed;

   return (
      <section aria-labelledby="evaluation-heading" className="mt-4 rounded-lg border border-border bg-surface p-4">
         <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
               <h2 id="evaluation-heading" className="m-0 text-body font-semibold text-foreground">
                  {title}
               </h2>
               <p role={active ? "status" : undefined} className="m-0 mt-1 text-body text-muted-foreground">
                  {body}
               </p>
            </div>
            {active ? <p className="m-0 rounded-full border border-border px-2.5 py-0.5 text-supporting text-muted-foreground">{busy === "poll" ? "Checking…" : "Waiting"}</p> : null}
         </div>
         {evaluation.state === "failed" || (evaluation.state === "completed" && evaluation.completeness === "partial") ? (
            <div className="mt-3 flex flex-wrap gap-3">
               {evaluation.retry.allowed ? (
                  <Button type="button" className="min-h-11" disabled={busy !== null} onClick={() => void retryEvaluation()}>
                     {busy === "retry" ? "Retrying…" : `Retry evaluation${evaluation.retry.remaining > 0 ? ` (${evaluation.retry.remaining} left)` : ""}`}
                  </Button>
               ) : null}
               {evaluation.state === "failed" ? (
                  <Button type="button" variant="outline" className="min-h-11" disabled={busy !== null} onClick={() => void closeEvaluation()}>
                     {busy === "close" ? "Closing…" : "Close without evaluation"}
                  </Button>
               ) : null}
            </div>
         ) : null}
         {note ? (
            <p role="alert" className="m-0 mt-3 text-body text-foreground">
               {note}
            </p>
         ) : null}
         {evaluation.state === "completed" || resultState.kind === "ready" ? (
            <div className="mt-4">
               {resultState.kind === "loading" || resultState.kind === "idle" ? (
                  <p role="status" className="m-0 border-t border-border pt-4 text-body text-muted-foreground">
                     Loading AI feedback…
                  </p>
               ) : resultState.kind === "failed" ? (
                  <div role="alert" className="grid gap-2 border-t border-border pt-4">
                     <p className="m-0 text-body text-muted-foreground">{resultState.message}</p>
                     {resultState.retryable ? (
                        <div>
                           <Button
                              type="button"
                              variant="outline"
                              className="min-h-11"
                              onClick={() => {
                                 requestedResult.current = null;
                                 setResultRound((round) => round + 1);
                              }}
                           >
                              Try loading feedback again
                           </Button>
                        </div>
                     ) : null}
                  </div>
               ) : (
                  <ResultBody result={resultState.data} />
               )}
            </div>
         ) : null}
      </section>
   );
}
