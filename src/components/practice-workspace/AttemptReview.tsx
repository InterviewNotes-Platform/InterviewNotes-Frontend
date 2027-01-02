"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { DiagramEditorLoader } from "@/components/practice-graph/DiagramEditorLoader";
import { Button } from "@/components/ui/button";
import { useLeaveGuard } from "@/components/prepare/editor/useLeaveGuard";
import { STAGE_COPY, isKnownPosition, stageFields, withSavedFields } from "@/lib/practice-workspace/stages";
import type { AttemptDetailOut, AttemptStatus, Position, PromptCalloutBlock, PromptMarkdownBlock, ReferenceRubricOut } from "@/lib/practice-workspace/types";
import { SENIORITY_NAME } from "./HistoryRoute";
import { EvaluationPanel } from "./EvaluationPanel";
import { AfterAttemptPreparation } from "@/components/preparation/trail/AfterAttempt";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import { HelpUsedPanel } from "@/components/review-progress/HelpUsedPanel";
import { PastebackCardLoader } from "./PastebackCardLoader";
import { AttemptDataControls } from "./PracticeDataControls";
import { PromptBlocks } from "./PromptBlocks";
import { usePracticeSession } from "./practiceSession";
import { isUnsaved, useReadOnlyDiagram, useReference, useSelfReviews, type ReferenceLoad } from "./reviewState";
import { MARK_NAME, SelfReviewStep } from "./SelfReviewStep";

const SERIF = "font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif]";
const ENDING: Readonly<Partial<Record<AttemptStatus, string>>> = {
   submitted: "Submitted",
   evaluating: "Submitted",
   evaluated: "Submitted",
   evaluation_failed: "Submitted",
   ended_by_reveal: "Ended by revealing the reference",
   abandoned: "Abandoned",
};
const REVIEWABLE: readonly AttemptStatus[] = ["submitted", "evaluated", "evaluation_failed", "ended_by_reveal"];

/** The Problem's reader page from its content ID; null for anything else (no link is invented). Practicing again starts there, as a NEW attempt. */
export const readerHref = (contentId: string) => (/^problem\.[a-z0-9][a-z0-9._-]*$/.test(contentId) ? `/problems/${contentId.slice("problem.".length)}` : null);

function Blocks({ blocks }: { blocks: (PromptMarkdownBlock | PromptCalloutBlock)[] }) {
   return <PromptBlocks blocks={blocks as unknown as Record<string, unknown>[]} />;
}

/** One stage's saved text, read-only; a field whose sub-prompt is no longer listed keeps a neutral label. */
function StageText({ detail, position }: { detail: AttemptDetailOut; position: Position }) {
   const stage = detail.stage_work.find((s) => s.position === position);
   const subsections = detail.challenge?.stages.find((s) => s.position === "ml_reasoning")?.subsections;
   const fields = withSavedFields(stageFields(position, subsections), stage?.fields ?? {}).filter((field) => (stage?.fields[field.key] ?? "").trim() !== "");
   if (fields.length === 0) return <p className="m-0 text-body text-muted-foreground">Nothing written in this stage.</p>;
   return (
      <dl className="m-0 grid gap-3">
         {fields.map((field) => (
            <div key={field.key}>
               <dt className="text-supporting font-semibold text-muted-foreground">{field.label}</dt>
               <dd className="m-0 text-body whitespace-pre-wrap">{stage!.fields[field.key]}</dd>
            </div>
         ))}
      </dl>
   );
}

function ReadOnlyDiagram({ attemptId }: { attemptId: string }) {
   const { state, retry } = useReadOnlyDiagram(attemptId);
   if (state.kind === "loading") return <p role="status" className="m-0 text-body text-muted-foreground">Loading your diagram…</p>;
   if (state.kind === "failed")
      return (
         <div role="alert" className="grid gap-2">
            <p className="m-0 text-body text-muted-foreground">We could not load your diagram. Your written work is not affected.</p>
            <div>
               <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
                  Try again
               </Button>
            </div>
         </div>
      );
   return <DiagramEditorLoader engine={state.engine} refusal={null} readOnly variant="split" />;
}

function ReferencePanel({ load, retry }: { load: ReferenceLoad; retry: () => void }) {
   if (load.kind === "loading") return <p role="status" className="m-0 text-body text-muted-foreground">Loading the reference…</p>;
   const problem: Record<Exclude<ReferenceLoad["kind"], "loading" | "ready">, string> = {
      not_available: "The reference is not available for this attempt.",
      withdrawn: "This Problem has been withdrawn, so its reference is no longer shown. Your own work is kept.",
      entitlement: "We could not check your plan just now, so the reference is not shown. Your submission is safe.",
      failed: "We could not load the reference. Your submission is safe.",
   };
   if (load.kind !== "ready")
      return (
         <div role="alert" className="grid gap-2">
            <p className="m-0 text-body text-muted-foreground">{load.kind === "failed" && load.signedOut ? "Your session has ended. Sign in again to see the reference." : problem[load.kind]}</p>
            {load.kind === "entitlement" || (load.kind === "failed" && !load.signedOut) ? (
               <div>
                  <Button type="button" variant="outline" className="min-h-11" onClick={retry}>
                     Try again
                  </Button>
               </div>
            ) : null}
         </div>
      );
   if (load.data.sections.length === 0) return <p className="m-0 text-body text-muted-foreground">There is no reference to compare with on your plan for this Problem.</p>;
   return (
      <div className="grid gap-6">
         {load.data.sections.map((section, index) => (
            <section key={index} aria-label={section.title} className="min-w-0">
               <h3 className={`m-0 mb-2 ${SERIF} text-body font-semibold`}>{section.title}</h3>
               <PromptBlocks blocks={section.body} authored />
            </section>
         ))}
      </div>
   );
}

function referenceUnavailableCopy(status: AttemptStatus) {
   if (status === "evaluating") return "Your submission is being evaluated. This reference panel will update when evaluation finishes.";
   if (status === "abandoned") return "An abandoned attempt has no reference comparison. Practice again to submit a new attempt.";
   return "Submit this attempt to compare your work with the reference.";
}

function Card({ title, children }: { title: string; children: React.ReactNode }) {
   return (
      <section aria-label={title} className="min-w-0 rounded-lg border border-border bg-background p-4">
         <h2 className="m-0 mb-3 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">{title}</h2>
         {children}
      </section>
   );
}

function History({ detail }: { detail: AttemptDetailOut }) {
   const events = detail.history.filter((e) => e.kind === "hint_authored" || e.kind === "clarification_reveal");
   const when = (iso: string) => new Date(iso).toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
   return (
      <div className="grid gap-2 text-body">
         {detail.status === "ended_by_reveal" ? <p className="m-0">You revealed the reference before submitting.</p> : null}
         {events.length === 0 ? (
            <p className="m-0 text-muted-foreground">No hints or clarification answers were opened.</p>
         ) : (
            <ul className="m-0 grid gap-1 pl-5">
               {events.map((e) => (
                  <li key={e.event_id}>
                     {e.kind === "hint_authored" ? "Hint" : "Clarification answer"}
                     {e.position && isKnownPosition(e.position) ? ` in ${STAGE_COPY[e.position].label}` : ""}, <time dateTime={e.created_at}>{when(e.created_at)}</time>
                  </li>
               ))}
            </ul>
         )}
         {detail.history_total > detail.history.length ? <p className="m-0 text-supporting text-muted-foreground">Showing the latest {detail.history.length} of {detail.history_total} events. Your export holds all of them.</p> : null}
      </div>
   );
}

/**
 * The read-only review of an ended attempt (Design B, guided): compare your work with the reference, then each rubric dimension
 * one at a time with your own mark, then a summary. Nothing here can edit the attempt's work; only self-review is saved.
 */
/** After a jump into the submitted work, the way back: focus returns to the evidence control in the
    evaluation the jump started from, so keyboard readers never re-walk the page. */
function BackToEvaluation({ controlId, done }: { controlId: string; done: () => void }) {
   return (
      <button
         type="button"
         className="mt-2 inline-flex min-h-11 items-center text-supporting text-primary underline underline-offset-2"
         onClick={() => {
            const control = document.getElementById(controlId);
            control?.scrollIntoView({ block: "center" });
            control?.focus();
            done();
         }}
      >
         Back to evaluation
      </button>
   );
}

export function reviewStepIds(reviewable: boolean, rubric: readonly ReferenceRubricOut[], includeAfter: boolean): string[] {
   const first = includeAfter ? ["after"] : [];
   return reviewable ? [...first, "compare", ...rubric.map((d) => d.dimension_id), "summary"] : [...first, "compare", "summary"];
}

export function AttemptReview({ detail, onChanged }: { detail: AttemptDetailOut; onChanged?: () => void }) {
   const session = usePracticeSession();
   const router = useRouter();
   const reviewable = REVIEWABLE.includes(detail.status);
   const { load, retry } = useReference(detail.id, reviewable);
   // Every dimension's mark and note for this visit, held above the steps: moving between steps keeps an unsaved note and a pending
   // save, never sends an old version (compare-and-set), and keeps the summary current.
   const reviews = useSelfReviews(detail.id, retry);
   const rubric: ReferenceRubricOut[] = load.kind === "ready" ? load.data.rubric : [];
   // The reflection is preparation experience: while that feature is off, the existing review starts exactly at compare.
   const steps = reviewStepIds(reviewable, rubric, preparationExperienceEnabled());
   const compareIndex = steps.indexOf("compare");
   const [jumpReturn, setJumpReturn] = useState<{ targetId: string; controlId: string } | null>(null);
   const [at, setAt] = useState(0);
   const step = steps[Math.min(at, steps.length - 1)];
   const heading = useRef<HTMLHeadingElement>(null);
   const moved = useRef(false);
   const pendingJump = useRef<string | null>(null);
   const positions = detail.spine.filter(isKnownPosition);
   const back = readerHref(detail.content_id);
   const markOf = (d: ReferenceRubricOut) => reviews.entry(d).saved;
   const unsavedOf = (d: ReferenceRubricOut) => isUnsaved(reviews.entry(d));
   // Warn before the tab closes with a note or mark the server does not hold; nothing is sent on unload.
   const { anyUnsaved } = reviews;
   // In-app exits are client navigations and never reach beforeunload. Self-review drafts cannot be settled
   // automatically because a note without a mark is not a complete review, so the shared guard asks instead.
   useLeaveGuard({ active: anyUnsaved, settle: async () => false });
   useEffect(() => {
      if (!anyUnsaved) return;
      const warn = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener("beforeunload", warn);
      return () => window.removeEventListener("beforeunload", warn);
   }, [anyUnsaved]);
   useEffect(() => {
      // A jump into the submitted work is a deliberate target; it must win over the step change's own
      // heading focus, or keyboard focus would land on the heading instead of the evidence's subject.
      if (pendingJump.current) {
         const id = pendingJump.current;
         pendingJump.current = null;
         const target = document.getElementById(id);
         target?.scrollIntoView();
         target?.focus();
         return;
      }
      if (moved.current) heading.current?.focus();
   }, [at]);
   const go = (index: number) => {
      moved.current = true;
      setAt(Math.max(0, Math.min(steps.length - 1, index)));
   };
   const dimension = rubric.find((d) => d.dimension_id === step);
   const seniority = SENIORITY_NAME[detail.target_seniority];

   return (
      <div data-practice-review="" className="mx-auto w-full max-w-page px-4 pt-6 pb-24 md:px-6 lg:px-8">
         <header className="grid gap-2 border-b border-border pb-4">
            <p className={`m-0 ${SERIF} text-title`}>{detail.challenge?.title ?? "Practice attempt"}</p>
            <p className="m-0 flex flex-wrap items-center gap-2 text-supporting text-muted-foreground">
               <span className="rounded-full border border-border px-2.5 py-0.5">{ENDING[detail.status] ?? detail.status}</span>
               <span className="rounded-full border border-border px-2.5 py-0.5">{seniority} bar</span>
               {reviewable ? <Link href={`/practice/attempts/${detail.id}/compare`} prefetch={false} className="inline-flex min-h-11 items-center font-medium text-primary underline-offset-4 hover:underline">Compare attempts</Link> : null}
            </p>
         </header>

         {detail.mode === "ai" ? (
            <EvaluationPanel
               attemptId={detail.id}
               initial={detail.evaluation}
               onChanged={onChanged}
               onShowInAnswer={(locator, controlId) => {
                  // Both resolved surfaces live in the compare view; the diagram sits above the stage sections there.
                  const targetId = locator.surface === "diagram" ? "review-diagram" : `review-stage-${locator.position}`;
                  setJumpReturn({ targetId, controlId });
                  if (at === compareIndex) {
                     // Already in the compare view: nothing else moves focus, so the jump can take it directly.
                     requestAnimationFrame(() => {
                        const target = document.getElementById(targetId);
                        target?.scrollIntoView();
                        target?.focus?.();
                     });
                  } else {
                     pendingJump.current = targetId;
                     go(compareIndex);
                  }
               }}
            />
         ) : null}

         {REVIEWABLE.includes(detail.status) ? <HelpUsedPanel detail={detail} referenceLoad={load} /> : null}

         <nav aria-label="Review steps" className="relative mt-4 overflow-x-auto">
            <ol className="m-0 flex list-none gap-2 p-0">
               {steps.map((id, index) => {
                  const d = rubric.find((r) => r.dimension_id === id);
                  const label = id === "after" ? "After the attempt" : id === "compare" ? "Your work and the reference" : id === "summary" ? "Summary" : `Dimension ${rubric.findIndex((r) => r.dimension_id === id) + 1}`;
                  return (
                     <li key={id}>
                        <button type="button" aria-current={index === at ? "step" : undefined} onClick={() => go(index)} className="min-h-11 rounded-full border border-border px-3 text-supporting whitespace-nowrap aria-[current=step]:border-primary aria-[current=step]:bg-primary/10 aria-[current=step]:font-semibold">
                           {label}
                           {d && markOf(d) ? <span className="sr-only">, marked {MARK_NAME[markOf(d)!.mark]}</span> : null}
                           {d && unsavedOf(d) ? <span className="sr-only">, not saved yet</span> : null}
                        </button>
                     </li>
                  );
               })}
            </ol>
         </nav>

         <main className="mt-6 grid gap-6">
            {steps.includes("after") ? (
               <div hidden={step !== "after"}>
                  <h1 ref={step === "after" ? heading : null} tabIndex={-1} className={`m-0 ${SERIF} text-title outline-none`}>
                     After this attempt
                  </h1>
                  <p className="m-0 max-w-reading text-body text-muted-foreground">Mark how sure you felt, then note one thing to fix. Nothing copies your answer or the reference.</p>
                  <AfterAttemptPreparation key={detail.id} attemptId={detail.id} contentId={detail.content_id} />
               </div>
            ) : null}

            {step === "compare" ? (
               <>
                  <h1 ref={heading} tabIndex={-1} className={`m-0 ${SERIF} text-title outline-none`}>
                     Your work and the reference
                  </h1>
                  <div className="grid gap-6 lg:grid-cols-2">
                     <Card title={detail.status === "ended_by_reveal" ? "Your work" : "Your submitted work"}>
                        <div className="grid gap-6">
                           <div id="review-diagram" tabIndex={-1} className="scroll-mt-20 outline-none">
                              <ReadOnlyDiagram attemptId={detail.id} />
                           </div>
                           {jumpReturn?.targetId === "review-diagram" ? <BackToEvaluation controlId={jumpReturn.controlId} done={() => setJumpReturn(null)} /> : null}
                           {positions.map((position) => (
                              <section key={position} id={`review-stage-${position}`} tabIndex={-1} aria-label={STAGE_COPY[position].label} className="scroll-mt-20 outline-none">
                                 <h3 className={`m-0 mb-2 ${SERIF} text-body font-semibold`}>{STAGE_COPY[position].label}</h3>
                                 <StageText detail={detail} position={position} />
                                 {jumpReturn?.targetId === `review-stage-${position}` ? <BackToEvaluation controlId={jumpReturn.controlId} done={() => setJumpReturn(null)} /> : null}
                              </section>
                           ))}
                        </div>
                     </Card>
                     <Card title="Reference">{reviewable ? <ReferencePanel load={load} retry={retry} /> : <p className="m-0 text-body text-muted-foreground">{referenceUnavailableCopy(detail.status)}</p>}</Card>
                  </div>
               </>
            ) : null}

            {dimension ? (
               <>
                  <div>
                     <p className="m-0 text-supporting text-muted-foreground">
                        Dimension {rubric.findIndex((d) => d.dimension_id === step) + 1} of {rubric.length}
                     </p>
                     <h1 ref={heading} tabIndex={-1} className={`m-0 mt-1 ${SERIF} text-title outline-none`}>
                        {dimension.title}
                     </h1>
                  </div>
                  <div className="rounded-lg bg-primary/10 p-4">
                     <p className="m-0 mb-1 text-body font-semibold">{seniority} bar</p>
                     {dimension.bar ? <Blocks blocks={dimension.bar} /> : <p className="m-0 text-body text-muted-foreground">This Problem has no separate bar for this level.</p>}
                  </div>
                  <p className="m-0 text-body text-muted-foreground">Read the bar and what strong and weak evidence look like, compare them with your work below, then choose your own mark. Nothing here is marked for you.</p>
                  <details key={`evidence-${dimension.dimension_id}`} open className="text-body">
                     <summary className="min-h-11 cursor-pointer content-center text-primary">Strong and weak evidence</summary>
                     <div className="grid gap-3 pt-2 md:grid-cols-2">
                        <div>
                           <p className="m-0 mb-1 font-semibold">Strong evidence</p>
                           <Blocks blocks={dimension.strong_evidence} />
                        </div>
                        <div>
                           <p className="m-0 mb-1 font-semibold">Weak evidence</p>
                           <Blocks blocks={dimension.weak_evidence} />
                        </div>
                     </div>
                  </details>
                  <Card title={dimension.stage && isKnownPosition(dimension.stage) ? `Your work · ${STAGE_COPY[dimension.stage].label}` : "Your work"}>
                     {dimension.stage && isKnownPosition(dimension.stage) ? <StageText detail={detail} position={dimension.stage} /> : <p className="m-0 text-body text-muted-foreground">This dimension draws on your whole answer.</p>}
                     <p className="m-0 mt-3">
                        <button type="button" className="min-h-11 text-supporting text-primary underline" onClick={() => go(compareIndex)}>
                           Compare your diagram and the reference
                        </button>
                     </p>
                  </Card>
                  <SelfReviewStep
                     key={dimension.dimension_id}
                     dimension={dimension}
                     review={reviews.entry(dimension)}
                     onEdit={(draft) => reviews.edit(dimension, draft)}
                     onSubmit={(mark, note) => void reviews.submit(dimension, mark, note)}
                     onKeepMine={() => void reviews.keepMine(dimension)}
                     onLoadTheirs={() => reviews.loadTheirs(dimension)}
                  />
               </>
            ) : null}

            {step === "summary" ? (
               <>
                  <h1 ref={heading} tabIndex={-1} className={`m-0 ${SERIF} text-title outline-none`}>
                     Summary
                  </h1>
                  {rubric.length > 0 ? (
                     <Card title="Your self-review">
                        <p className="m-0 mb-3 text-supporting text-muted-foreground">Your own marks. No score is calculated.</p>
                        <ul className="m-0 grid gap-2 p-0">
                           {rubric.map((d) => (
                              <li key={d.dimension_id} className="list-none">
                                 <span className="font-semibold">{markOf(d) ? MARK_NAME[markOf(d)!.mark] : "Not marked yet"}</span> · {d.title}
                                 {unsavedOf(d) ? <span className="text-supporting text-muted-foreground"> · Not saved yet</span> : null}
                              </li>
                           ))}
                        </ul>
                     </Card>
                  ) : null}
                  <PastebackCardLoader
                     detail={detail}
                     onGoToStage={(position) => {
                        go(compareIndex);
                        requestAnimationFrame(() => document.getElementById(`review-stage-${position}`)?.scrollIntoView());
                     }}
                  />
                  <Card title="Hints and reveals">
                     <History detail={detail} />
                  </Card>
                  <Card title="This attempt">
                     <div className="grid gap-4">
                        <p className="m-0 text-body">Target: {seniority} bar. Practicing again starts a new attempt; this one stays as it is.</p>
                        <div className="flex flex-wrap gap-3">
                           {back ? (
                              <Button asChild className="min-h-11">
                                 <Link href={back} prefetch={false}>
                                    Practice again
                                 </Link>
                              </Button>
                           ) : null}
                           <Button asChild variant="outline" className="min-h-11">
                              <Link href="/practice/history" prefetch={false}>
                                 Your attempts
                              </Link>
                           </Button>
                        </div>
                        <AttemptDataControls session={session} attemptId={detail.id} onDeleted={() => router.replace("/practice/history")} />
                     </div>
                  </Card>
               </>
            ) : null}

            <div className="flex flex-wrap justify-between gap-3">
               <Button type="button" variant="outline" className="min-h-11" disabled={at === 0} onClick={() => go(at - 1)}>
                  Back
               </Button>
               {at < steps.length - 1 ? (
                  <Button type="button" className="min-h-11" onClick={() => go(at + 1)}>
                     {steps[at + 1] === "summary" ? "See the summary" : "Next"}
                  </Button>
               ) : null}
            </div>
         </main>
      </div>
   );
}
