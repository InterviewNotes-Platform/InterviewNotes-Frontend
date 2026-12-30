"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { usePracticeSession } from "@/components/practice-workspace/practiceSession";
import type { AttemptDetailOut, EvaluationDimensionOut, EvaluationResultOut, ReferenceOut } from "@/lib/practice-workspace/types";
import { FeedbackStatusMark, OwnMark, feedbackWords, markWords } from "./marks";
import { supportSentence } from "./SkillsOverTime";

type EvaluationLoad =
   | { kind: "loading" }
   | { kind: "ready"; result: EvaluationResultOut | null }
   | { kind: "failed" };

type ReferenceLoad<T> =
   | { kind: "loading" }
   | { kind: "ready"; data: T }
   | { kind: "not_available" }
   | { kind: "withdrawn" }
   | { kind: "entitlement"; retryAfter: number }
   | { kind: "failed"; signedOut: boolean };

const supportRank = (support: EvaluationDimensionOut["support"]): number => {
   if (support === "before_help") return 0;
   if (support === "both") return 1;
   if (support === "after_help") return 2;
   if (support === "no_help_used") return 3;
   return 4;
};

function assistanceText(result: EvaluationResultOut | null): string | null {
   const help = result?.assistance;
   if (!help) return null;
   const rows: string[] = [];
   const add = (count: number, one: string, many: string) => {
      if (count > 0) rows.push(`${count} ${count === 1 ? one : many}`);
   };
   add(help.authored_hints, "authored hint", "authored hints");
   add(help.model_nudges, "model nudge", "model nudges");
   add(help.interviewer_replies, "interviewer reply", "interviewer replies");
   add(help.stage_checks, "stage check", "stage checks");
   add(help.clarification_reveals, "clarification reveal", "clarification reveals");
   add(help.adaptive_followups, "follow-up", "follow-ups");
   return rows.length ? rows.join(", ") : "No assistance recorded";
}

export function HelpUsedPanel({ detail, referenceLoad, onReferenceRetry }: { detail: AttemptDetailOut; referenceLoad: ReferenceLoad<ReferenceOut>; onReferenceRetry: () => void }) {
   const { client, signal } = usePracticeSession();
   const [settledEvaluation, setSettledEvaluation] = useState<{ key: string; state: Exclude<EvaluationLoad, { kind: "loading" }> } | null>(null);
   const [reads, setReads] = useState(0);
   const evaluationKey = `${detail.id}:${detail.mode}:${reads}`;
   useEffect(() => {
      if (detail.mode !== "ai") return;
      let current = true;
      client.getEvaluationResult(detail.id, { signal }).then((result) => {
         if (!current || signal.aborted) return;
         const state = result.status === "ok" ? { kind: "ready" as const, result: result.data } : result.status === "notFound" ? { kind: "ready" as const, result: null } : { kind: "failed" as const };
         setSettledEvaluation({ key: evaluationKey, state });
      });
      return () => {
         current = false;
      };
   }, [client, signal, detail.id, detail.mode, evaluationKey]);
   const evaluation: EvaluationLoad = useMemo(
      () => (detail.mode !== "ai" ? { kind: "ready", result: null } : settledEvaluation?.key === evaluationKey ? settledEvaluation.state : { kind: "loading" }),
      [detail.mode, settledEvaluation, evaluationKey]
   );

   const rows = useMemo(() => {
      const rubric = referenceLoad.kind === "ready" ? referenceLoad.data.rubric : [];
      const dimensions = evaluation.kind === "ready" ? evaluation.result?.dimensions ?? [] : [];
      const ids = new Set<string>();
      for (const row of rubric) ids.add(row.dimension_id);
      for (const row of dimensions) ids.add(row.dimension_id);
      return [...ids].map((id) => ({
         rubric: rubric.find((row) => row.dimension_id === id) ?? null,
         dimension: dimensions.find((row) => row.dimension_id === id) ?? null,
      })).sort((a, b) => supportRank(a.dimension?.support) - supportRank(b.dimension?.support));
   }, [referenceLoad, evaluation]);

   if (evaluation.kind === "failed") {
      return (
         <section aria-labelledby="help-used-heading" className="mt-8 rounded-lg border border-border bg-card p-4">
            <h2 id="help-used-heading" className="m-0 text-lg font-semibold">Help used</h2>
            <p className="m-0 mt-2 text-body text-foreground">Written feedback could not be read. Your own review is not changed.</p>
            <Button type="button" className="mt-3 min-h-11" onClick={() => setReads((count) => count + 1)}>Try again</Button>
         </section>
      );
   }
   if (referenceLoad.kind === "loading" || evaluation.kind === "loading") {
      return (
         <section aria-labelledby="help-used-heading" className="mt-8 rounded-lg border border-border bg-card p-4">
            <h2 id="help-used-heading" className="m-0 text-lg font-semibold">Help used</h2>
            <p role="status" className="m-0 mt-2 text-body text-muted-foreground">Arranging what was written…</p>
         </section>
      );
   }
   const result = evaluation.kind === "ready" ? evaluation.result : null;
   const counts = assistanceText(result);
   return (
      <section aria-labelledby="help-used-heading" className="mt-8 rounded-lg border border-border bg-card p-5">
         <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
               <h2 id="help-used-heading" className="m-0 text-lg font-semibold">Help used</h2>
               <p className="m-0 mt-1 max-w-2xl text-sm text-muted-foreground">
                  Your own review stays dark. Written feedback stays separate; while AI grading is off it is not shown as a level.
               </p>
            </div>
            <Link href={`/practice/attempts/${detail.id}/compare`} prefetch={false} className="inline-flex min-h-11 items-center text-sm font-medium text-primary underline-offset-4 hover:underline">
               Compare attempts
            </Link>
         </div>
         {counts ? (
            <div className="m-0 mt-3 rounded-md border border-border bg-background p-2 text-sm text-foreground">
               <p className="m-0">{counts}</p>
               <p className="m-0 mt-1 text-muted-foreground">&lsquo;Hint&rsquo; means a hint you opened, a nudge or a stage check. We only see help given here. It never counts against you.</p>
            </div>
         ) : null}
         {!result ? <p className="m-0 mt-3 text-sm text-muted-foreground">Written feedback is not available for this attempt. Your own review is shown on its own.</p> : null}
         {referenceLoad.kind === "failed" ? (
            <div className="mt-3 rounded-md border border-border bg-background p-2 text-sm text-foreground">
               <p className="m-0">Your own review cannot be read right now. Written feedback below is still readable.</p>
               <button type="button" onClick={onReferenceRetry} className="mt-1 inline-flex min-h-11 items-center text-primary underline underline-offset-4">Try again</button>
            </div>
         ) : null}
         {referenceLoad.kind !== "ready" && referenceLoad.kind !== "failed" ? <p className="m-0 mt-3 text-sm text-muted-foreground">Your own review is not available for this attempt. No mark is inferred.</p> : null}
         {rows.length === 0 ? <p className="m-0 mt-3 text-sm text-muted-foreground">No review parts are available for this attempt.</p> : null}
         <ul className="m-0 mt-4 grid list-none gap-3 p-0">
            {rows.map(({ rubric, dimension }, index) => {
               const resolvedFeedbackLabel = dimension?.display_label && dimension.display_label !== dimension.dimension_id ? dimension.display_label : null;
               const label = resolvedFeedbackLabel ?? rubric?.title ?? null;
               if (!label) return null;
               const own = rubric?.self_review ?? null;
               const support = supportSentence(dimension?.support);
               return (
                  <li key={dimension?.dimension_id ?? rubric?.dimension_id ?? index} className="rounded-md border border-border bg-background p-3">
                     <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="m-0 text-base font-medium text-foreground">{label}</h3>
                        <div className="flex flex-wrap items-center gap-3 text-sm">
                           <span className="inline-flex items-center gap-1.5"><OwnMark mark={own?.mark ?? null} className="h-3.5 w-3.5" /> {own?.mark ? markWords(own.mark) : "No mark yet"}</span>
                           {dimension ? <span className="inline-flex items-center gap-1.5 text-primary"><FeedbackStatusMark status={dimension.status} className="h-3.5 w-3.5" /> {feedbackWords(dimension.status)}</span> : null}
                        </div>
                     </div>
                     {support ? <p className="m-0 mt-2 text-sm text-muted-foreground">{support}</p> : null}
                     {dimension?.comment ? <p className="m-0 mt-2 text-sm text-foreground">{dimension.comment}</p> : null}
                     {dimension?.evidence.length ? (
                        <div className="mt-2">
                           <p className="m-0 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Evidence in this attempt</p>
                           <ul className="m-0 mt-1 grid list-none gap-1 p-0">
                              {dimension.evidence.slice(0, 3).map((item, evidenceIndex) => (
                                 <li key={`${item.source_id}-${evidenceIndex}`} className="border-l-2 border-border pl-2 text-sm text-muted-foreground"><q>{item.quote}</q></li>
                              ))}
                           </ul>
                        </div>
                     ) : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}
