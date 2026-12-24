"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { newIdempotencyKey, type PracticeResult } from "@/lib/practice-workspace/client";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import Link from "next/link";
import type { EvaluationDimensionOut, EvaluationEvidenceOut, EvaluationHistoryItemOut, EvaluationOut, EvaluationReferenceOut, EvaluationResultOut, EvaluationSignal, ShowInAnswerLocator } from "@/lib/practice-workspace/types";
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
/* The approved final-evaluation design: each reasoning signal is a fixed glyph followed by its word —
   never colour or glyph alone. */
const SIGNAL_NAME: Readonly<Record<EvaluationSignal, string>> = {
   present: "shown",
   partial: "partly",
   absent: "not seen",
   not_applicable: "not asked",
};
const SIGNAL_GLYPH: Readonly<Record<EvaluationSignal, string>> = {
   present: "●",
   partial: "◐",
   absent: "○",
   not_applicable: "–",
};
const REASONING_ROWS: readonly { key: keyof EvaluationDimensionOut["reasoning"]; label: string }[] = [
   { key: "states_choice", label: "States a choice" },
   { key: "links_to_requirement_or_assumption", label: "Links it to a requirement or assumption" },
   { key: "names_alternative", label: "Names an alternative" },
   { key: "states_trade_off_cost", label: "States the trade-off cost" },
   { key: "addresses_failure_or_operation", label: "Addresses failure or operation" },
   { key: "adapts_to_changed_constraint", label: "Adapts to a changed constraint" },
];

/* Dimension names are sentence case: the first word is capitalised, the rest lowercase,
   except a fixed list of acronyms that keep their capitals (API, not Api). */
const ACRONYMS = new Set(["api", "ai", "ml", "llm", "sql", "nosql", "ttl", "cdn", "dns", "http", "https", "rpc", "qps", "sla", "cpu", "gpu", "ram", "io", "id", "ui"]);
function dimensionName(id: string): string {
   const words = id.replace(/^rubric-/, "").split(/[-_]+/).filter(Boolean);
   if (words.length === 0) return id;
   return words
      .map((word, index) => {
         const lower = word.toLowerCase();
         if (ACRONYMS.has(lower)) return lower.toUpperCase();
         if (index === 0) return lower[0].toUpperCase() + lower.slice(1);
         return lower;
      })
      .join(" ");
}

function resultFailure(result: PracticeResult<unknown>): ResultState {
   if (result.status === "unauthenticated") return { kind: "failed", message: "Your session has ended. Sign in again to read the evaluation.", retryable: false };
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

const LEVEL_ORDER = ["not_yet_shown", "partly_shown", "clearly_shown"] as const;

/** The three-step level track (approved design): the filled step carries a tick and a bold word, never colour alone. */
function LevelTrack({ level }: { level: NonNullable<EvaluationDimensionOut["level"]> }) {
   return (
      <ol className="m-0 flex list-none flex-wrap items-center gap-x-2 gap-y-1 p-0 text-supporting" aria-label={`Level: ${LEVEL_NAME[level]}`}>
         {LEVEL_ORDER.map((step, index) => (
            <li key={step} aria-current={step === level ? "true" : undefined} className={`flex items-center gap-1 ${step === level ? "font-semibold text-foreground" : "text-muted-foreground"}`}>
               {index > 0 ? <span aria-hidden="true" className="text-border">·</span> : null}
               {step === level ? <span aria-hidden="true">✓</span> : null}
               <span>{step === "not_yet_shown" ? "Not yet" : step === "partly_shown" ? "Partly" : "Clearly"}</span>
               <span className="sr-only">{step === level ? ` (${LEVEL_NAME[step]}, the level of this dimension)` : ""}</span>
            </li>
         ))}
      </ol>
   );
}

/** Counts of what the attempt showed, built only from the contract's own levels (approved design). */
function LevelCounts({ dimensions }: { dimensions: readonly EvaluationDimensionOut[] }) {
   const assessed = dimensions.filter((dimension) => dimension.status === "assessed");
   const counts = {
      clearly_shown: assessed.filter((dimension) => dimension.level === "clearly_shown").length,
      partly_shown: assessed.filter((dimension) => dimension.level === "partly_shown").length,
      not_yet_shown: assessed.filter((dimension) => dimension.level === "not_yet_shown").length,
   };
   const ambiguous = dimensions.filter((dimension) => dimension.status === "ambiguous").length;
   const unassessable = dimensions.filter((dimension) => dimension.status === "unassessable").length;
   const rows: { count: number; label: string }[] = [
      { count: counts.clearly_shown, label: counts.clearly_shown === 1 ? "dimension clearly shown" : "dimensions clearly shown" },
      { count: counts.partly_shown, label: "partly shown" },
      { count: counts.not_yet_shown, label: "not yet shown" },
   ];
   return (
      <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-supporting" data-evaluation-counts="">
         {rows.map(({ count, label }) => (
            <div key={label} className="flex items-baseline gap-1.5">
               <dt className="order-2 text-muted-foreground">{label}</dt>
               <dd className="order-1 m-0 text-body font-semibold text-foreground">{count}</dd>
            </div>
         ))}
         <div className="flex items-baseline gap-1.5">
            <dt className="order-2 text-muted-foreground">assessed</dt>
            <dd className="order-1 m-0 text-body font-semibold text-foreground">{assessed.length === dimensions.length ? `All ${dimensions.length}` : `${assessed.length} of ${dimensions.length}`}</dd>
         </div>
         {ambiguous > 0 ? (
            <div className="flex items-baseline gap-1.5">
               <dt className="order-2 text-muted-foreground">ambiguous</dt>
               <dd className="order-1 m-0 text-body font-semibold text-foreground">{ambiguous}</dd>
            </div>
         ) : null}
         {unassessable > 0 ? (
            <div className="flex items-baseline gap-1.5">
               <dt className="order-2 text-muted-foreground">not assessable this time</dt>
               <dd className="order-1 m-0 text-body font-semibold text-foreground">{unassessable}</dd>
            </div>
         ) : null}
      </dl>
   );
}

/** §6.4: the pinned rubric unit's authored title when the wire carries it, else the derived sentence-case name. */
function dimensionLabel(dimension: EvaluationDimensionOut): string {
   return dimension.display_label ?? dimensionName(dimension.dimension_id);
}

/** §6.1: catalog routes are frontend presentation; the wire carries stable metadata, never URLs. */
function referenceHref(reference: EvaluationReferenceOut): string {
   const root = reference.type === "lesson" ? "/lessons" : reference.type === "knowledge" ? "/knowledge" : "/problems";
   return `${root}/${reference.slug}`;
}

function ReferenceList({ label, intro, references }: { label: string; intro: string; references: readonly EvaluationReferenceOut[] }) {
   if (!references.length) return null;
   return (
      <section aria-label={label} className="rounded-md border border-border bg-background p-3">
         <h4 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{label}</h4>
         <p className="m-0 mt-1 text-supporting text-muted-foreground">{intro}</p>
         <ul className="m-0 mt-2 grid list-none gap-2 p-0">
            {references.map((reference) => (
               <li key={reference.content_id}>
                  <Link href={referenceHref(reference)} prefetch={false} className="inline-flex min-h-11 items-center text-body font-medium text-primary underline-offset-2 hover:underline">
                     {reference.title}
                     {reference.access === "premium" ? <span className="ml-2 rounded-full border border-premium/40 bg-premium/10 px-2 py-0.5 text-xs font-semibold text-premium">Premium</span> : null}
                  </Link>
               </li>
            ))}
         </ul>
      </section>
   );
}

/** A jump control renders only when the locator carries what the jump uses: a stage jump scrolls to the
    stage section, so it needs the position; a diagram jump scrolls to the diagram as a whole; conversation
    locators have no review surface at all. Every locator field but surface is nullable in the contract, and
    null is absent (design review). */
function jumpable(locator: ShowInAnswerLocator): boolean {
   if (locator.surface === "stage") return typeof locator.position === "string";
   if (locator.surface === "diagram") return true;
   return false;
}

function DimensionCard({ dimension, defaultOpen, onShowInAnswer }: { dimension: EvaluationDimensionOut; defaultOpen: boolean; onShowInAnswer?: (locator: ShowInAnswerLocator, controlId: string) => void }) {
   /* Ambiguous and unassessable dimensions open so their comment and open questions are visible (design
      re-review): a collapsed card that showed only "Ambiguous" dropped the explanation the wire sends. */
   const mustOpen = dimension.status !== "assessed";
   return (
      <details open={defaultOpen || mustOpen} className="rounded-md border border-border bg-background p-3">
         <summary className="min-h-11 cursor-pointer list-none content-center [&::-webkit-details-marker]:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
               <h4 className="m-0 text-body font-semibold text-foreground">{dimensionLabel(dimension)}</h4>
               {dimension.status === "assessed" && dimension.level ? <LevelTrack level={dimension.level} /> : <span className="text-supporting text-muted-foreground">{statusLabel(dimension)}</span>}
            </div>
         </summary>
         {dimension.status === "unassessable" ? (
            <p className="m-0 mt-2 text-body text-foreground">We could not assess this dimension this time. Nothing was held against you.</p>
         ) : null}
         {dimension.comment ? <p className="m-0 mt-2 text-body text-foreground">{dimension.comment}</p> : null}
         {dimension.status === "assessed" ? (
            <ul className="m-0 mt-3 grid list-none gap-1 p-0 text-supporting">
               {REASONING_ROWS.map((row) => (
                  <li key={row.key} className="flex flex-wrap items-baseline gap-x-2">
                     <span aria-hidden="true" className="text-muted-foreground">{SIGNAL_GLYPH[dimension.reasoning[row.key]]}</span>
                     <span className="text-foreground">{row.label}</span>
                     <span className="text-muted-foreground">{SIGNAL_NAME[dimension.reasoning[row.key]]}</span>
                  </li>
               ))}
            </ul>
         ) : null}
         {dimension.evidence.length ? (
            <div className="mt-3">
               <p className="m-0 text-supporting font-semibold text-muted-foreground">Evidence from your work</p>
               <ul className="m-0 mt-1 grid gap-2 pl-0 text-body">
                  {dimension.evidence.slice(0, 3).map((item, index) => (
                     <li key={`${item.source_id}:${index}`} className="list-none border-l-2 border-border pl-3">
                        <q className="whitespace-pre-wrap">{item.quote}</q>
                        <span className="block break-all text-supporting text-muted-foreground">{evidenceSourceLabel(item)}</span>
                        {item.show_in_answer && onShowInAnswer && jumpable(item.show_in_answer) ? (
                           <button type="button" id={`evidence-jump-${dimension.dimension_id}-${index}`} className="mt-1 inline-flex min-h-11 items-center text-supporting text-primary underline underline-offset-2" onClick={() => onShowInAnswer(item.show_in_answer!, `evidence-jump-${dimension.dimension_id}-${index}`)}>
                              {item.show_in_answer.surface === "diagram" ? "Show on my diagram" : "Show in my answer"}
                           </button>
                        ) : null}
                     </li>
                  ))}
               </ul>
               {dimension.evidence.length > 3 ? (
                  <details className="mt-2">
                     <summary className="min-h-11 cursor-pointer content-center text-supporting text-primary">Show all {dimension.evidence.length}</summary>
                     <ul className="m-0 mt-1 grid gap-2 pl-0 text-body">
                        {dimension.evidence.slice(3).map((item, index) => (
                           <li key={`${item.source_id}:${index + 3}`} className="list-none border-l-2 border-border pl-3">
                              <q className="whitespace-pre-wrap">{item.quote}</q>
                              <span className="block break-all text-supporting text-muted-foreground">{evidenceSourceLabel(item)}</span>
                              {item.show_in_answer && onShowInAnswer && jumpable(item.show_in_answer) ? (
                                 <button type="button" id={`evidence-jump-${dimension.dimension_id}-${index + 3}`} className="mt-1 inline-flex min-h-11 items-center text-supporting text-primary underline underline-offset-2" onClick={() => onShowInAnswer(item.show_in_answer!, `evidence-jump-${dimension.dimension_id}-${index + 3}`)}>
                                    {item.show_in_answer.surface === "diagram" ? "Show on my diagram" : "Show in my answer"}
                                 </button>
                              ) : null}
                           </li>
                        ))}
                     </ul>
                  </details>
               ) : null}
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
      </details>
   );
}

function SeniorityExpectation({ expectation }: { expectation: NonNullable<EvaluationResultOut["seniority_expectation"]> }) {
   // §6.2: the attempt's own target bar, authored curriculum text. While a seniority stays hidden its label is
   // null and the bar is presented without naming the level rather than inventing one.
   return (
      <section aria-label="The bar for this attempt" className="rounded-md border border-border bg-background p-3" data-seniority-expectation="">
         <h4 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{expectation.presentation_label ? `The ${expectation.presentation_label} bar` : "The bar for this attempt"}</h4>
         <p className="m-0 mt-2 text-body text-foreground">{expectation.text}</p>
      </section>
   );
}

function ResultBody({ result, completedAt, retry, onShowInAnswer, lastFinishedAfterFailure = false }: { result: EvaluationResultOut; completedAt: string | null; retry?: { label: string; busy: boolean; onRetry: () => void }; onShowInAnswer?: (locator: ShowInAnswerLocator, controlId: string) => void; lastFinishedAfterFailure?: boolean }) {
   const completedLabel = completedAt ? new Date(completedAt).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : null;
   // The whole-attempt nothing-assessable state (approved design): every dimension unassessable means the
   // attempt gets the dedicated reassurance, the retry action and no counts at all — a row of zeros would
   // read as a failing score, which this outcome is not. Whether it uses an allowance is a contract
   // question still open with D1/D2, so the copy says nothing about allowances either way.
   const nothingAssessable = result.dimensions.length > 0 && result.dimensions.every((dimension) => dimension.status === "unassessable");
   if (nothingAssessable) {
      return (
         <div className="grid gap-4 border-t border-border pt-4" data-evaluation-nothing-assessable="">
            <div>
               <h3 className="m-0 text-body font-semibold text-foreground">We couldn&rsquo;t assess this attempt</h3>
               <p className="m-0 mt-2 text-body text-foreground">Nothing was held against you.</p>
               <p className="m-0 mt-1 text-supporting text-muted-foreground">The evaluation could not read enough of this attempt to assess any dimension. You can retry it.</p>
            </div>
            {retry ? (
               <div>
                  <Button type="button" className="min-h-11" disabled={retry.busy} onClick={retry.onRetry}>
                     {retry.busy ? "Retrying…" : retry.label}
                  </Button>
               </div>
            ) : null}
            <details className="text-body">
               <summary className="min-h-11 cursor-pointer content-center text-primary">Result details</summary>
               <dl className="m-0 grid gap-2 pt-1 text-supporting">
                  <div>
                     <dt className="inline font-semibold text-muted-foreground">Feedback ID: </dt>
                     <dd className="m-0 inline break-all">{result.feedback_id}</dd>
                  </div>
                  <div>
                     <dt className="inline font-semibold text-muted-foreground">Evaluation version: </dt>
                     <dd className="m-0 inline break-all">{result.rubric_version}</dd>
                  </div>
               </dl>
            </details>
         </div>
      );
   }
   // The first dimension not yet clearly shown opens by default (the design opens the first dimension
   // with a next step; per-step dimension attribution is not in the current wire, so this is the nearest honest rule).
   const firstOpen = result.dimensions.findIndex((dimension) => dimension.status !== "assessed" || dimension.level !== "clearly_shown");
   return (
      <div className="grid gap-4 border-t border-border pt-4">
         <p className="m-0 border-l-2 border-border pl-3 text-supporting text-foreground">InterviewNotes evaluation · checked against this Problem</p>
         <div>
            <h3 className="m-0 text-body font-semibold text-foreground">What this attempt showed</h3>
            <div className="mt-2">
               <LevelCounts dimensions={result.dimensions} />
            </div>
            <p className="m-0 mt-2 text-supporting text-muted-foreground">
               {lastFinishedAfterFailure ? (
                  /* The failed retry produced nothing, so the result below is the earlier finished generation —
                     labelled and dated as itself, or it would read as the failed run's own result (its completion
                     time is null). */
                  <>Your last finished evaluation · Evaluation {result.generation}{completedLabel ? `, ${completedLabel}` : ""}. The failed retry didn&rsquo;t change it.</>
               ) : (
                  <>
                     {/* A missing completion time is simply omitted (design re-review), never printed as a placeholder. */}
                     {result.completeness === "partial" ? "Partial" : "Complete"}{completedLabel ? ` · ${completedLabel}` : ""}
                  </>
               )}
            </p>
         </div>
         {result.seniority_expectation ? <SeniorityExpectation expectation={result.seniority_expectation} /> : null}
         {result.ordered_next_steps?.length ? (
            <section aria-label="Do these next" className="rounded-md border border-border bg-background p-3">
               <h4 className="m-0 text-body font-semibold text-foreground">Do these next</h4>
               <p className="m-0 mt-1 text-supporting text-muted-foreground">In this order.</p>
               <ol className="m-0 mt-2 grid list-none gap-2 p-0">
                  {result.ordered_next_steps.map((step, index) => {
                     const dimension = result.dimensions.find((candidate) => candidate.dimension_id === step.dimension_id);
                     return (
                        <li key={`${step.dimension_id}:${index}`} className="flex items-baseline gap-2 text-body">
                           <span aria-hidden="true" className="font-semibold text-foreground">{index + 1}</span>
                           <span>
                              {step.text}
                              {dimension ? <span className="block text-supporting text-muted-foreground">{dimensionLabel(dimension)} · {statusLabel(dimension)}</span> : null}
                           </span>
                        </li>
                     );
                  })}
               </ol>
            </section>
         ) : result.overall.next_steps.length ? (
            <section aria-label="Do these next" className="rounded-md border border-border bg-background p-3">
               <h4 className="m-0 text-body font-semibold text-foreground">Do these next</h4>
               <p className="m-0 mt-1 text-supporting text-muted-foreground">In this order.</p>
               <ol className="m-0 mt-2 grid list-none gap-2 p-0">
                  {result.overall.next_steps.map((item, index) => (
                     <li key={item} className="flex items-baseline gap-2 text-body">
                        <span aria-hidden="true" className="font-semibold text-foreground">{index + 1}</span>
                        <span>{item}</span>
                     </li>
                  ))}
               </ol>
            </section>
         ) : null}
         {result.overall.strengths.length ? (
            <section aria-label="Strengths" className="rounded-md border border-border bg-background p-3">
               <h4 className="m-0 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">Strengths</h4>
               <ul className="m-0 mt-2 grid list-disc gap-1 pl-5 text-body">
                  {result.overall.strengths.map((item) => (
                     <li key={item}>{item}</li>
                  ))}
               </ul>
            </section>
         ) : null}
         <div>
            <h4 className="m-0 text-body font-semibold text-foreground">Dimensions</h4>
            <ol className="m-0 mt-2 grid list-none gap-3 p-0">
               {result.dimensions.map((dimension, index) => (
                  <li key={dimension.dimension_id}>
                     <DimensionCard dimension={dimension} defaultOpen={index === (firstOpen < 0 ? 0 : firstOpen)} onShowInAnswer={onShowInAnswer} />
                  </li>
               ))}
            </ol>
         </div>
         {result.read_next?.length ? <ReferenceList label="Read next" intro="Linked from this Problem." references={result.read_next} /> : null}
         {result.practice_next?.length ? <ReferenceList label="Practice next" intro="Related Problems to practise next." references={result.practice_next} /> : null}
         <details className="text-body">
            <summary className="min-h-11 cursor-pointer content-center text-primary">Result details</summary>
            <dl className="m-0 grid gap-2 pt-1 text-supporting">
               <div>
                  <dt className="inline font-semibold text-muted-foreground">Feedback ID: </dt>
                  <dd className="m-0 inline break-all">{result.feedback_id}</dd>
               </div>
               <div>
                  <dt className="inline font-semibold text-muted-foreground">Evaluation version: </dt>
                  <dd className="m-0 inline break-all">{result.rubric_version}</dd>
               </div>
            </dl>
         </details>
      </div>
   );
}

type HistoryState =
   | { kind: "idle" }
   | { kind: "loading" }
   | { kind: "ready"; items: EvaluationHistoryItemOut[] }
   | { kind: "empty" }
   | { kind: "unavailable" };

/** §7: the immutable generation list. Retry creates a new generation; nothing here edits or merges them. */
function EvaluationHistory({ attemptId, currentFeedbackId, viewing, onView }: { attemptId: string; currentFeedbackId: string | null; viewing: string | null; onView: (feedbackId: string | null) => void }) {
   const { client, signal } = usePracticeSession();
   const [state, setState] = useState<HistoryState>({ kind: "idle" });

   function load() {
      setState({ kind: "loading" });
      void client.listEvaluations(attemptId, { signal }).then((result) => {
         if (signal.aborted) return;
         if (result.status === "ok" && result.data.items.length > 0) setState({ kind: "ready", items: result.data.items });
         else if (result.status === "ok") setState({ kind: "empty" });
         else setState({ kind: "unavailable" });
      });
   }

   if (state.kind === "unavailable" || state.kind === "empty") return null;
   return (
      <details className="text-body" onToggle={(event) => {
         if ((event.target as HTMLDetailsElement).open && state.kind === "idle") load();
      }}>
         <summary className="min-h-11 cursor-pointer content-center text-primary">Evaluation history</summary>
         <div className="pt-1">
            {state.kind === "loading" || state.kind === "idle" ? (
               <p role="status" className="m-0 text-supporting text-muted-foreground">Loading earlier evaluations…</p>
            ) : (
               <ol className="m-0 grid list-none gap-2 p-0">
                  {state.items.map((item) => {
                     const isCurrent = item.feedback_id === currentFeedbackId && !item.superseded;
                     const isViewing = viewing === item.feedback_id || (viewing === null && isCurrent);
                     const date = new Date(item.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
                     return (
                        <li key={item.feedback_id} className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-supporting">
                           <span className="font-semibold text-foreground">Evaluation {item.generation}</span>
                           <span className="text-muted-foreground">{item.completeness === "partial" ? "Partial" : "Complete"} · {date}{item.superseded ? " · replaced by a newer evaluation" : ""}</span>
                           {isViewing ? (
                              <span className="text-muted-foreground">Showing</span>
                           ) : (
                              <button type="button" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2" onClick={() => onView(isCurrent ? null : item.feedback_id)}>
                                 {isCurrent ? "Show" : "Show this evaluation"}
                              </button>
                           )}
                        </li>
                     );
                  })}
               </ol>
            )}
         </div>
      </details>
   );
}

/**
 * The AI evaluation lifecycle after submit: poll only while the job is active, then show completion, a partial result's retry,
 * or failure with retry and close. Closing waives evaluation; it never discards or reopens the submitted work.
 */
export function EvaluationPanel({ attemptId, initial, onChanged, onShowInAnswer }: { attemptId: string; initial: EvaluationOut | null; onChanged?: () => void; onShowInAnswer?: (locator: ShowInAnswerLocator, controlId: string) => void }) {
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
   const [viewingGeneration, setViewingGeneration] = useState<{ feedbackId: string; result: EvaluationResultOut } | null>(null);
   const [generationLoading, setGenerationLoading] = useState(false);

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
      if (!evaluation) return;
      const key = `${attemptId}:${evaluation.feedback_id ?? "latest"}`;
      if (requestedResult.current === key) return;
      requestedResult.current = key;
      setResultState({ kind: "loading" });
      void client.getEvaluationResult(attemptId, { signal }).then((result) => {
         if (signal.aborted || requestedResult.current !== key) return;
         if (result.status === "ok") setResultState({ kind: "ready", data: result.data });
         else if (result.status === "notFound") setResultState({ kind: "idle" });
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

   function viewGeneration(feedbackId: string | null) {
      if (feedbackId === null) {
         setViewingGeneration(null);
         return;
      }
      setGenerationLoading(true);
      void client.getEvaluationGeneration(attemptId, feedbackId, { signal }).then((result) => {
         setGenerationLoading(false);
         if (signal.aborted) return;
         if (result.status === "ok") setViewingGeneration({ feedbackId, result: result.data });
         else setNote("We could not load that earlier evaluation. Your submitted work is safe.");
      });
   }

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
   // The whole-attempt nothing-assessable result has its own dedicated state inside the result body —
   // header, reassurance and one retry. While it is what the panel shows, the panel header follows the
   // body (no "complete", no partial sentence) and the panel-level retry row stays out entirely, so the
   // reader sees exactly one retry and no contradictory heading (design re-check).
   const nothingAssessable =
      evaluation.state === "completed" &&
      resultState.kind === "ready" &&
      resultState.data.dimensions.length > 0 &&
      resultState.data.dimensions.every((dimension) => dimension.status === "unassessable");
   const title = active
      ? "Evaluating your submission"
      : evaluation.state === "completed"
        ? nothingAssessable
           ? "Evaluation finished"
           : "Evaluation complete"
        : evaluation.state === "cancelled"
          ? "Evaluation closed"
          : "Evaluation did not finish";
   const body = active
      ? evaluation.state === "waiting_for_capacity"
         ? "Your submission is waiting for evaluation capacity. You can leave this page; it will keep its place."
         : "Your submission is being evaluated. This usually takes a short time; you can leave and come back."
      : evaluation.state === "completed"
        ? nothingAssessable
           ? "The evaluation finished. Its result is below."
           : evaluation.completeness === "partial"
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
         {/* Retry always mints a new generation from the latest — never the one being viewed — so it hides in the read-only
             historical view. The whole-attempt nothing-assessable result keeps only its body retry, so the row stays out there too. */}
         {!viewingGeneration && (evaluation.state === "failed" || (evaluation.state === "completed" && evaluation.completeness === "partial" && !nothingAssessable)) ? (
            <div className="mt-3 flex flex-wrap gap-3">
               {evaluation.retry.allowed ? (
                  <Button type="button" className="min-h-11" disabled={busy !== null} onClick={() => void retryEvaluation()}>
                     {busy === "retry"
                        ? "Retrying…"
                        : evaluation.state === "completed" && evaluation.completeness === "partial"
                          ? `Retry the dimensions that couldn't be assessed${evaluation.retry.remaining > 0 ? ` (${evaluation.retry.remaining} left)` : ""}`
                          : `Retry the evaluation${evaluation.retry.remaining > 0 ? ` (${evaluation.retry.remaining} left)` : ""}`}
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
         {evaluation.state === "completed" || resultState.kind === "ready" || resultState.kind === "failed" ? (
            <div className="mt-4">
               {resultState.kind === "idle" ? null : resultState.kind === "loading" ? (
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
                  <>
                     {viewingGeneration ? (
                        <div className="mb-3 flex flex-wrap items-center gap-x-4 gap-y-1 rounded-md border border-border bg-background px-3 py-2" data-viewing-generation="">
                           <p className="m-0 text-supporting text-foreground">
                              Showing evaluation {viewingGeneration.result.generation}{viewingGeneration.result.superseded ? " — replaced by a newer evaluation" : ""}. Kept exactly as it was; retries never rewrite it.
                           </p>
                           <button type="button" className="inline-flex min-h-11 items-center text-supporting text-primary underline underline-offset-2" onClick={() => setViewingGeneration(null)}>
                              Back to the latest
                           </button>
                        </div>
                     ) : null}
                     {generationLoading ? (
                        <p role="status" className="m-0 text-body text-muted-foreground">Loading that evaluation…</p>
                     ) : (
                        <ResultBody
                           result={viewingGeneration ? viewingGeneration.result : resultState.data}
                           completedAt={
                              viewingGeneration
                                 ? viewingGeneration.result.created_at ?? null
                                 : evaluation.state === "completed"
                                   ? evaluation.updated_at
                                   : evaluation.state === "failed"
                                     ? resultState.data.created_at ?? null
                                     : null
                           }
                           lastFinishedAfterFailure={!viewingGeneration && evaluation.state === "failed"}
                           retry={
                              viewingGeneration
                                 ? undefined
                                 : evaluation.retry.allowed
                                   ? {
                                         label: `Retry the evaluation${evaluation.retry.remaining > 0 ? ` (${evaluation.retry.remaining} left)` : ""}`,
                                         busy: busy !== null,
                                         onRetry: () => void retryEvaluation(),
                                      }
                                   : undefined
                           }
                           onShowInAnswer={onShowInAnswer}
                        />
                     )}
                     {evaluation.state === "completed" || evaluation.state === "failed" ? (
                        <div className="mt-3 border-t border-border pt-3">
                           <EvaluationHistory attemptId={attemptId} currentFeedbackId={evaluation.feedback_id} viewing={viewingGeneration?.feedbackId ?? null} onView={viewGeneration} />
                        </div>
                     ) : null}
                  </>
               )}
            </div>
         ) : null}
      </section>
   );
}
