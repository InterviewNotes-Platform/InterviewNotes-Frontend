"use client";

import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { usePracticeSession } from "@/components/practice-workspace/practiceSession";
import type { AttemptDetailOut, EvaluationDimensionOut, EvaluationResultOut, ReferenceOut } from "@/lib/practice-workspace/types";
import { FeedbackStatusMark, feedbackWords } from "./marks";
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

function assistanceText(result: EvaluationResultOut): string | null {
   const help = result.assistance;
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
   return rows.length ? rows.join(", ") : null;
}

function HintLamp() {
   return (
      <svg viewBox="0 0 32 32" aria-hidden="true" className="b1-lamp h-8 w-8 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
         <path d="M12 22h8M13.5 26h5M11.5 16.5a6.5 6.5 0 1 1 9 0v3h-9z" />
         <path d="M16 2v3M5 8l2 2M27 8l-2 2" opacity="0.55" />
      </svg>
   );
}

function PartPicture() {
   return (
      <svg viewBox="0 0 40 40" aria-hidden="true" className="h-9 w-9 shrink-0 text-muted-foreground" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
         <rect x="6" y="6" width="28" height="28" rx="5" fill="currentColor" opacity="0.07" stroke="currentColor" />
         <circle cx="14" cy="15" r="2.4" fill="currentColor" opacity="0.28" />
         <circle cx="26" cy="15" r="2.4" />
         <circle cx="20" cy="26" r="2.4" fill="currentColor" opacity="0.28" />
         <path d="M16.2 16.2l7.6 7.6M23.8 16.2l-7.6 7.6" opacity="0.7" />
      </svg>
   );
}

/**
 * Only the arrangement the rest of the review does not already carry: which written-feedback parts were present
 * before or after first help. The evaluation panel owns comments and evidence quotes; the self-review steps own
 * the learner's marks. Neither is repeated here.
 */
export function HelpUsedPanel({ detail, referenceLoad }: { detail: AttemptDetailOut; referenceLoad: ReferenceLoad<ReferenceOut> }) {
   const { client, signal } = usePracticeSession();
   const [settledEvaluation, setSettledEvaluation] = useState<{ key: string; state: Exclude<EvaluationLoad, { kind: "loading" }> } | null>(null);
   const [reads, setReads] = useState(0);
   const evaluationKey = `${detail.id}:${detail.mode}:${detail.evaluation?.feedback_id ?? "none"}:${detail.evaluation?.updated_at ?? ""}:${reads}`;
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
      if (evaluation.kind !== "ready" || !evaluation.result) return [];
      const rubric = referenceLoad.kind === "ready" ? referenceLoad.data.rubric : [];
      return evaluation.result.dimensions
         .map((dimension) => ({ dimension, rubric: rubric.find((row) => row.dimension_id === dimension.dimension_id) ?? null }))
         .sort((a, b) => supportRank(a.dimension.support) - supportRank(b.dimension.support));
   }, [referenceLoad, evaluation]);
   const rowGroups = useMemo(() => [
      { key: "before_help", title: "Before", note: "Already written", rows: rows.filter((row) => row.dimension.support === "before_help") },
      { key: "both", title: "Part before, part after", note: null, rows: rows.filter((row) => row.dimension.support === "both") },
      { key: "after_help", title: "After", note: "Written or changed", rows: rows.filter((row) => row.dimension.support === "after_help") },
      { key: "no_help_used", title: "No hint recorded", note: null, rows: rows.filter((row) => row.dimension.support === "no_help_used") },
      { key: "unknown", title: "Also in feedback", note: null, rows: rows.filter((row) => !row.dimension.support || row.dimension.support === "not_known" || row.dimension.support === "not_shown") },
   ].filter((group) => group.rows.length), [rows]);

   if (evaluation.kind === "failed") {
      return (
         <section aria-labelledby="help-used-heading" className="mt-8 rounded-lg border border-border bg-card p-4">
            <h2 id="help-used-heading" className="m-0 text-lg font-semibold">Help used</h2>
            <p className="m-0 mt-2 text-body text-foreground">Written feedback could not be read. Your own review is not changed.</p>
            <Button type="button" className="mt-3 min-h-11" onClick={() => setReads((count) => count + 1)}>Try again</Button>
         </section>
      );
   }
   if (evaluation.kind !== "ready" || !evaluation.result) return null;

   const result = evaluation.result;
   const counts = assistanceText(result);
   return (
      <section aria-labelledby="help-used-heading" className="mt-8 rounded-lg border border-border bg-card p-5">
         <h2 id="help-used-heading" className="m-0 text-lg font-semibold">Help used</h2>
         <p className="m-0 mt-1 max-w-2xl text-sm text-muted-foreground">Written feedback stays separate; while AI grading is off it is not shown as a level.</p>
         {counts ? (
            <div className="m-0 mt-3 flex items-start gap-3 rounded-md border border-border bg-background p-3 text-sm text-foreground">
               <HintLamp />
               <div>
                  <p className="m-0 font-medium">{(result.assistance?.authored_hints ?? 0) > 0 || (result.assistance?.model_nudges ?? 0) > 0 || (result.assistance?.stage_checks ?? 0) > 0 ? "First hint" : "Help in this attempt"}</p>
                  <p className="m-0 mt-1">{counts}</p>
                  <p className="m-0 mt-1 text-muted-foreground">&lsquo;Hint&rsquo; means a hint you opened, a nudge or a stage check. We only see help given here. It never counts against you.</p>
               </div>
            </div>
         ) : null}
         {rows.length === 0 ? <p className="m-0 mt-3 text-sm text-muted-foreground">No written-feedback parts are available for this attempt.</p> : null}
         {rows.length ? (
            <section aria-labelledby="help-feedback-list" className="mt-5">
               <h3 id="help-feedback-list" className="m-0 text-base font-semibold text-primary">Written feedback timing</h3>
               {rowGroups.map((group) => (
                  <section key={group.key} aria-label={group.title} className="mt-4 first:mt-3">
                     <h4 className="m-0 text-sm font-semibold text-foreground">{group.title}{group.note ? <span className="ml-2 text-xs font-normal text-muted-foreground">{group.note}</span> : null}</h4>
                     <ul className="m-0 mt-3 grid list-none gap-3 p-0">
                        {group.rows.map(({ rubric, dimension }, index) => {
                           const resolvedFeedbackLabel = dimension.display_label && dimension.display_label !== dimension.dimension_id ? dimension.display_label : null;
                           const label = resolvedFeedbackLabel ?? rubric?.title ?? null;
                           if (!label) return null;
                           const support = supportSentence(dimension.support);
                           return (
                              <li key={dimension.dimension_id ?? index} className="rounded-md border border-border bg-background p-3">
                                 <div className="flex min-w-0 items-center gap-3">
                                    <PartPicture />
                                    <div>
                                       <h4 className="m-0 text-base font-medium text-foreground">{label}</h4>
                                       <p className="m-0 mt-1 inline-flex items-center gap-1.5 text-sm text-primary"><FeedbackStatusMark status={dimension.status} className="h-3.5 w-3.5" /> {feedbackWords(dimension.status)}</p>
                                    </div>
                                 </div>
                                 {support ? <p className="m-0 mt-2 text-sm text-muted-foreground">{support}</p> : null}
                              </li>
                           );
                        })}
                     </ul>
                  </section>
               ))}
            </section>
         ) : null}
      </section>
   );
}
