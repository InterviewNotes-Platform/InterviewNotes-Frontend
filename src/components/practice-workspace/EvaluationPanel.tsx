"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { newIdempotencyKey, type PracticeResult } from "@/lib/practice-workspace/client";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import type { EvaluationOut } from "@/lib/practice-workspace/types";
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

/**
 * The AI evaluation lifecycle after submit: poll only while the job is active, then show completion, a partial result's retry,
 * or failure with retry and close. Closing waives evaluation; it never discards or reopens the submitted work.
 */
export function EvaluationPanel({ attemptId, initial, onChanged }: { attemptId: string; initial: EvaluationOut | null; onChanged?: () => void }) {
   const { client, signal } = usePracticeSession();
   const [evaluation, setEvaluation] = useState<EvaluationOut | null>(initial);
   const [note, setNote] = useState<string | null>(null);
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
      </section>
   );
}
