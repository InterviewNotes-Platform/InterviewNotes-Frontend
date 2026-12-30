"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { usePracticeSession } from "@/components/practice-workspace/practiceSession";
import type { PracticeResult } from "@/lib/practice-workspace/client";
import type { AttemptComparisonOut, AttemptListItem, ComparisonSkillOut, EvaluationDimensionOut, EvaluationResultOut } from "@/lib/practice-workspace/types";
import { OwnMark, feedbackWords, markWords } from "./marks";
import { ProblemPicture, SkillMark, skillInlineStyle, skillVisual } from "./skillVisuals";

type Load =
   | { kind: "loading" }
   | { kind: "ready"; comparison: AttemptComparisonOut }
   | { kind: "missing" }
   | { kind: "featureOff" }
   | { kind: "refused"; reasons: string[] }
   | { kind: "failed"; signedOut: boolean };

type EvaluationSideLoad =
   | { kind: "none" }
   | { kind: "unreadable" }
   | { kind: "ready"; result: EvaluationResultOut };

type EvaluationPairLoad =
   | { kind: "idle" | "loading" }
   | { kind: "ready"; earlier: EvaluationSideLoad; later: EvaluationSideLoad };

const REFUSAL_TEXT: Record<string, string> = {
   same_attempt: "Choose two different attempts.",
   target_seniority_mismatch: "They were for different target levels, so they aren't compared side by side.",
   problem_mismatch: "These attempts are for different Problems, so they aren't compared side by side.",
   rubric_version_missing: "One of these attempts does not record its rubric version, so they aren't compared side by side.",
   rubric_version_mismatch: "These were checked against different rubric versions, so they aren't compared side by side.",
};

const FINISHED_ATTEMPT_STATUSES: readonly AttemptListItem["status"][] = ["submitted", "evaluating", "evaluated", "evaluation_failed", "ended_by_reveal"];
const ATTEMPT_STATUS_WORD: Readonly<Partial<Record<AttemptListItem["status"], string>>> = {
   submitted: "Submitted",
   evaluating: "Submitted",
   evaluated: "Submitted",
   evaluation_failed: "Submitted",
   ended_by_reveal: "Ended by revealing the reference",
};
const isFinishedAttempt = (item: Pick<AttemptListItem, "status">) => FINISHED_ATTEMPT_STATUSES.includes(item.status);

const shortDate = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : "No submitted date");
const transitionWord = (transition: string) => (transition === "stronger" || transition === "weaker" ? "Changed" : transition === "same" ? "Same" : "Can't tell");
export function CompareAttempts({ attemptId, otherAttemptId }: { attemptId: string; otherAttemptId?: string }) {
   const { client, signal } = usePracticeSession();
   const router = useRouter();
   type SettledLoad = Exclude<Load, { kind: "loading" }>;
   const [settledLoad, setSettledLoad] = useState<{ key: string; state: SettledLoad } | null>(null);
   const [settledAttempts, setSettledAttempts] = useState<{ key: string; items: AttemptListItem[] | null; failed: boolean; complete: boolean } | null>(null);
   const [reads, setReads] = useState(0);
   const loadKey = `${attemptId}:${otherAttemptId ?? "entry"}:${reads}`;

   useEffect(() => {
      if (!otherAttemptId) return;
      let current = true;
      client.getAttemptComparison(attemptId, otherAttemptId, { signal }).then((result) => {
         if (!current || signal.aborted) return;
         const state: SettledLoad =
            result.status === "ok"
               ? { kind: "ready", comparison: result.data }
               : result.status === "notFound"
                  ? { kind: "missing" }
                  : result.status === "disabled" || (result.status === "failed" && result.code === "comparison_disabled")
                     ? { kind: "featureOff" }
                     : result.status === "failed" && result.code === "practice_attempts_not_comparable"
                        ? { kind: "refused", reasons: result.comparisonReasons ?? [] }
                        : { kind: "failed", signedOut: result.status === "unauthenticated" };
         setSettledLoad({ key: loadKey, state });
      });
      return () => {
         current = false;
      };
   }, [client, signal, attemptId, otherAttemptId, loadKey]);

   const settledComparison = settledLoad?.key === loadKey ? settledLoad.state : null;
   const comparisonContentId = otherAttemptId && settledComparison?.kind === "ready" ? settledComparison.comparison.later_attempt.content_id : null;

   useEffect(() => {
      if (otherAttemptId && !comparisonContentId) return;
      let current = true;
      const readList = async () => {
         let contentId = comparisonContentId;
         if (!otherAttemptId) {
            const detail = await client.getAttempt(attemptId, { signal });
            if (!current || signal.aborted) return;
            if (detail.status !== "ok") {
               setSettledAttempts({ key: loadKey, items: null, failed: true, complete: false });
               return;
            }
            contentId = detail.data.content_id;
         }
         if (!contentId) return;
         const items: AttemptListItem[] = [];
         let cursor: string | undefined;
         let complete = true;
         let failed = false;
         // With the Problem filter the list is normally one short page. Pages are followed so the approved
         // one-attempt empty state is never drawn while a later page may hold another attempt of that Problem.
         for (let page = 0; page < 20; page += 1) {
            const result = await client.listAttempts(cursor ? { contentId, cursor, limit: 50 } : { contentId, limit: 50 }, { signal });
            if (!current || signal.aborted) return;
            if (result.status !== "ok") {
               failed = true;
               break;
            }
            items.push(...result.data.items);
            if (!result.data.next_cursor) {
               cursor = undefined;
               break;
            }
            cursor = result.data.next_cursor;
         }
         if (cursor) complete = false;
         setSettledAttempts({ key: loadKey, items: failed ? null : items, failed, complete });
      };
      void readList();
      return () => {
         current = false;
      };
   }, [client, signal, attemptId, otherAttemptId, comparisonContentId, loadKey]);

   const load: Load = !otherAttemptId ? { kind: "missing" } : settledComparison ?? { kind: "loading" };
   const attempts = settledAttempts?.key === loadKey ? settledAttempts.items : null;
   const attemptsFailed = settledAttempts?.key === loadKey && settledAttempts.failed;
   const attemptsComplete = settledAttempts?.key === loadKey && settledAttempts.complete;

   if (!otherAttemptId) {
      return <Chooser attemptId={attemptId} attempts={attempts} attemptsComplete={attemptsComplete} attemptsFailed={attemptsFailed} onRetry={() => setReads((count) => count + 1)} />;
   }
   if (load.kind === "loading") return <p role="status" className="py-12 text-center text-body text-muted-foreground">Loading the comparison…</p>;
   if (load.kind === "missing") {
      return <State title="We could not find that comparison." body="One or both attempts are not available." back={`/practice/attempts/${attemptId}`} />;
   }
   if (load.kind === "featureOff") {
      return <State title="Comparisons are not available" body="Attempt comparison is currently off. This is not empty evidence." back={`/practice/attempts/${attemptId}`} />;
   }
   if (load.kind === "refused") {
      return (
         <div className="mx-auto max-w-reading py-8">
            <h1 className="text-2xl font-bold tracking-tight text-foreground">Compare attempts</h1>
            <div role="status" className="mt-6 rounded-lg border border-border bg-card p-5">
               <h2 className="m-0 text-lg font-semibold">These two can&apos;t be compared</h2>
               {(load.reasons.length ? load.reasons : ["not_comparable"]).map((reason) => (
                  <p key={reason} className="mb-0 mt-2 text-body text-foreground">{REFUSAL_TEXT[reason] ?? "These attempts aren't compared side by side."}</p>
               ))}
               <Button asChild variant="outline" className="mt-4 min-h-11"><Link href={`/practice/attempts/${attemptId}`} prefetch={false}>Back to the attempt</Link></Button>
            </div>
         </div>
      );
   }
   if (load.kind === "failed") {
      return (
         <div role="alert" className="mx-auto max-w-reading py-12 text-center">
            <p className="text-body text-foreground">{load.signedOut ? "Your session has ended. Sign in again to continue." : "The comparison could not be loaded. Nothing was changed."}</p>
            {load.signedOut ? (
               <Button asChild className="mt-4 min-h-11"><Link href={`/login?redirect=${encodeURIComponent(`/practice/attempts/${attemptId}/compare/${otherAttemptId}`)}`} prefetch={false}>Sign in</Link></Button>
            ) : (
               <Button type="button" className="mt-4 min-h-11" onClick={() => setReads((count) => count + 1)}>Try again</Button>
            )}
         </div>
      );
   }
   return (
      <ComparisonReady
         comparison={load.comparison}
         attempts={attempts}
         onChoosePair={(earlier, later) => router.push(`/practice/attempts/${earlier}/compare/${later}`)}
      />
   );
}

function Chooser({ attemptId, attempts, attemptsComplete, attemptsFailed, onRetry }: { attemptId: string; attempts: AttemptListItem[] | null; attemptsComplete: boolean; attemptsFailed: boolean; onRetry: () => void }) {
   if (attemptsFailed) {
      return (
         <div role="alert" className="mx-auto max-w-reading py-12 text-center">
            <p className="text-body text-foreground">Your attempts could not be read. Nothing was changed.</p>
            <Button type="button" className="mt-4 min-h-11" onClick={onRetry}>Try again</Button>
         </div>
      );
   }
   if (!attempts) return <p role="status" className="py-12 text-center text-body text-muted-foreground">Reading your attempts…</p>;
   const current = attempts.find((item) => item.id === attemptId);
   const candidates = attempts.filter((item) => item.id !== attemptId && isFinishedAttempt(item) && (!current || item.content_id === current.content_id));
   return (
      <div className="mx-auto max-w-reading py-8">
         <h1 className="text-2xl font-bold tracking-tight text-foreground">Compare attempts</h1>
         {candidates.length ? (
            <>
               <p className="mt-3 text-body text-muted-foreground">Choose another attempt of the same Problem.</p>
               <ul className="m-0 mt-5 grid list-none gap-2 p-0">
                  {candidates.map((item) => (
                     <li key={item.id}>
                        <Link href={`/practice/attempts/${attemptId}/compare/${item.id}`} prefetch={false} className="flex min-h-11 items-center justify-between rounded-md border border-border px-4 py-2 text-body text-foreground underline-offset-4 hover:bg-accent/50 hover:underline">
                           <span>{shortDate(item.submitted_at ?? item.updated_at)}</span>
                           {ATTEMPT_STATUS_WORD[item.status] ? <span className="text-sm text-muted-foreground">{ATTEMPT_STATUS_WORD[item.status]}</span> : null}
                        </Link>
                     </li>
                  ))}
               </ul>
            </>
         ) : current && attemptsComplete && attempts.filter((item) => item.content_id === current.content_id).length === 1 ? (
            <div className="mt-6 grid justify-items-center rounded-lg border border-border bg-card px-6 py-8 text-center">
               <ProblemPicture className="h-16 w-16 text-muted-foreground" />
               <h2 className="m-0 mt-3 text-xl font-semibold">One attempt so far</h2>
               <p className="mb-0 mt-2 max-w-md text-body text-muted-foreground">Practice this Problem again to see the two together.</p>
               <Link href="/practice" prefetch={false} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90">Practice again</Link>
            </div>
         ) : (
            <div className="mt-6 rounded-lg border border-border bg-card p-5">
               <h2 className="m-0 text-lg font-semibold">No other attempt of this Problem is visible here</h2>
               <p className="mb-0 mt-2 text-body text-muted-foreground">The visible attempts are not enough to compare. Nothing is inferred.</p>
            </div>
         )}
      </div>
   );
}

function State({ title, body, back }: { title: string; body: string; back: string }) {
   return (
      <div className="mx-auto max-w-reading py-8">
         <h1 className="text-2xl font-bold tracking-tight text-foreground">{title}</h1>
         <div role="status" className="mt-6 rounded-lg border border-border bg-card p-5">
            <p className="m-0 text-body text-foreground">{body}</p>
            <Button asChild variant="outline" className="mt-4 min-h-11"><Link href={back} prefetch={false}>Back to the attempt</Link></Button>
         </div>
      </div>
   );
}

function ComparisonReady({ comparison, attempts, onChoosePair }: { comparison: AttemptComparisonOut; attempts: AttemptListItem[] | null; onChoosePair: (earlier: string, later: string) => void }) {
   const { client, signal } = usePracticeSession();
   const [evaluations, setEvaluations] = useState<EvaluationPairLoad>({ kind: "idle" });
   useEffect(() => {
      const earlierId = comparison.earlier_attempt.final_evaluation?.feedback_id;
      const laterId = comparison.later_attempt.final_evaluation?.feedback_id;
      if (!earlierId && !laterId) return;
      let current = true;
      const read = async (attempt: string, feedback: string | undefined): Promise<EvaluationSideLoad> => {
         if (!feedback) return { kind: "none" };
         const result: PracticeResult<EvaluationResultOut> = await client.getEvaluationGeneration(attempt, feedback, { signal });
         return result.status === "ok" ? { kind: "ready", result: result.data } : { kind: "unreadable" };
      };
      void Promise.all([read(comparison.earlier_attempt.id, earlierId), read(comparison.later_attempt.id, laterId)]).then(([earlier, later]) => {
         if (!current || signal.aborted) return;
         setEvaluations({ kind: "ready", earlier, later });
      });
      return () => {
         current = false;
      };
   }, [client, signal, comparison]);

   const noFeedbackPair = !comparison.earlier_attempt.final_evaluation?.feedback_id && !comparison.later_attempt.final_evaluation?.feedback_id;
   const evaluationPair: EvaluationPairLoad = noFeedbackPair ? { kind: "ready", earlier: { kind: "none" }, later: { kind: "none" } } : evaluations.kind === "idle" ? { kind: "loading" } : evaluations;
   const [presentation, setPresentation] = useState<"own" | "feedback">("own");
   const ownRows = useMemo(() => comparison.skills.filter((skill) => skill.self_review), [comparison.skills]);
   const ownUnits = useMemo(() => ownRows.flatMap((skill) => (skill.self_review?.units ?? []).map((unit) => ({ key: `${skill.skill_label}-${unit.dimension_id}`, skill, unit }))), [ownRows]);
   const grouped = useMemo(() => {
      const rows = { changed: [] as typeof ownUnits, same: [] as typeof ownUnits, unclear: [] as typeof ownUnits };
      for (const row of ownUnits) {
         const presentation = transitionWord(row.unit.transition);
         if (presentation === "Changed") rows.changed.push(row);
         else if (presentation === "Same") rows.same.push(row);
         else rows.unclear.push(row);
      }
      return rows;
   }, [ownUnits]);
   const choosePresentation = (next: "own" | "feedback") => {
      setPresentation(next);
      window.setTimeout(() => document.getElementById(next === "own" ? "compare-own-tab" : "compare-feedback-tab")?.focus(), 0);
   };
   const title = comparison.later_attempt.problem_title ?? comparison.earlier_attempt.problem_title ?? "A Problem";

   return (
      <div className="mx-auto max-w-4xl py-8">
         <h1 className="text-2xl font-bold tracking-tight text-foreground">Compare attempts</h1>
         <p className="m-0 mt-2 text-body text-muted-foreground">This compares your own reviews first. Written feedback stays separate and is never added into a score.</p>
         <section aria-labelledby="pair-heading" className="mt-6 rounded-lg border border-border bg-card p-5">
            <h2 id="pair-heading" className="m-0 text-lg font-semibold">{title}</h2>
            {comparison.later_attempt.problem_title === null && comparison.earlier_attempt.problem_title === null ? <p className="m-0 mt-1 text-sm text-muted-foreground">The Problem title is not available.</p> : null}
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
               {[comparison.earlier_attempt, comparison.later_attempt].map((attempt, index) => (
                  <div key={attempt.id} className="rounded-md border border-border bg-background p-3">
                     <div className="flex items-center gap-3">
                        <ProblemPicture className="h-10 w-10 shrink-0 text-muted-foreground" />
                        <p className="m-0 text-sm font-semibold">{index === 0 ? "Earlier" : "Later"} · {shortDate(attempt.submitted_at ?? attempt.created_at)}</p>
                     </div>
                     <p className="m-0 mt-1 text-sm text-muted-foreground">{attempt.practice_format === "interview" ? "Interview" : "Guided Practice"} · {attempt.mode === "ai" ? "AI practice" : "Independent practice"}</p>
                     {attempt.finished_over_time ? <p className="m-0 mt-1 text-sm text-muted-foreground">Finished after the timer.</p> : null}
                     {attempt.final_evaluation ? <p className="m-0 mt-1 text-sm text-muted-foreground">Written feedback {attempt.final_evaluation.completeness === "partial" ? "partial" : "complete"}.</p> : <p className="m-0 mt-1 text-sm text-muted-foreground">No written feedback.</p>}
                     <Link href={`/practice/attempts/${attempt.id}`} prefetch={false} className="mt-1 inline-flex min-h-11 items-center text-sm text-primary underline-offset-4 hover:underline">Open this attempt</Link>
                  </div>
               ))}
            </div>
            {comparison.prior_exposure_recorded ? (
               <details className="mt-4 rounded-md border border-border bg-background p-3">
                  <summary className="min-h-11 cursor-pointer content-center text-sm font-medium">Prior exposure recorded</summary>
                  <p className="m-0 text-sm text-muted-foreground">Feedback, a reveal or your own review was recorded on this Problem before the later attempt. We cannot tell whether you read it.</p>
               </details>
            ) : (
               <p className="m-0 mt-4 text-sm text-muted-foreground">No prior exposure recorded</p>
            )}
            {attempts ? <AttemptPairMenus comparison={comparison} attempts={attempts} onChoosePair={onChoosePair} /> : null}
         </section>
         <div role="tablist" aria-label="Comparison presentation" className="mt-6 flex flex-wrap gap-2">
            <button type="button" role="tab" id="compare-own-tab" aria-selected={presentation === "own"} aria-controls="compare-own-panel" onClick={() => setPresentation("own")} onKeyDown={(event) => { if (event.key === "ArrowRight") { event.preventDefault(); choosePresentation("feedback"); } }} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${presentation === "own" ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground"}`}>Your review</button>
            <button type="button" role="tab" id="compare-feedback-tab" aria-selected={presentation === "feedback"} aria-controls="compare-feedback-panel" onClick={() => setPresentation("feedback")} onKeyDown={(event) => { if (event.key === "ArrowLeft") { event.preventDefault(); choosePresentation("own"); } }} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${presentation === "feedback" ? "border-foreground bg-foreground text-background" : "border-border bg-card text-foreground"}`}>Written feedback</button>
         </div>
         <div role="tabpanel" id="compare-own-panel" aria-labelledby="compare-own-tab" hidden={presentation !== "own"}>
         {ownUnits.length === 0 ? (
               <section className="mt-6 rounded-lg border border-border bg-card p-5">
                  <h2 className="m-0 text-lg font-semibold">No own-review rows can be compared</h2>
                  <p className="m-0 mt-2 text-body text-muted-foreground">Your own review is not available in either attempt for a shared skill.</p>
               </section>
         ) : (
            <>
               <OwnUnitGroup title="Changed" rows={grouped.changed} />
               <OwnUnitGroup title="Same" rows={grouped.same} />
               <OwnUnitGroup title="Can't tell" rows={grouped.unclear} />
            </>
         )}
         </div>
         <div role="tabpanel" id="compare-feedback-panel" aria-labelledby="compare-feedback-tab" hidden={presentation !== "feedback"}>
            {comparison.skills.filter((skill) => skill.final_evaluation).length === 0 ? (
               <section className="mt-6 rounded-lg border border-border bg-card p-5">
                  <h2 className="m-0 text-lg font-semibold">No written feedback can be compared</h2>
                  <p className="m-0 mt-2 text-body text-muted-foreground">Written feedback is not available for either attempt.</p>
               </section>
            ) : (
               <ul className="m-0 mt-6 grid list-none gap-3 p-0">
                  {comparison.skills.filter((skill) => skill.final_evaluation).map((row) => <ComparisonRow key={row.skill_label} row={row} evaluations={evaluationPair} />)}
               </ul>
            )}
         </div>
      </div>
   );
}

type AttemptMenuItem = Pick<AttemptListItem, "id" | "content_id" | "mode" | "target_seniority" | "status" | "updated_at" | "submitted_at" | "rubric_version">;

const SENIORITY_WORD: Record<string, string> = { junior: "Junior", mid: "Mid", senior: "Senior", staff: "Staff", principal: "Principal" };

function asListItem(attempt: AttemptComparisonOut["earlier_attempt"], targetSeniority: AttemptMenuItem["target_seniority"], rubricVersion: string): AttemptMenuItem {
   return {
      id: attempt.id,
      content_id: attempt.content_id,
      mode: attempt.mode,
      target_seniority: targetSeniority,
      status: attempt.status,
      updated_at: attempt.submitted_at ?? attempt.created_at,
      submitted_at: attempt.submitted_at,
      rubric_version: rubricVersion,
   };
}

function attemptMenuRows(comparison: AttemptComparisonOut, attempts: AttemptListItem[]): AttemptMenuItem[] {
   const rows: AttemptMenuItem[] = attempts.filter((item) => item.content_id === comparison.later_attempt.content_id && isFinishedAttempt(item));
   const seen = new Set(rows.map((item) => item.id));
   for (const attempt of [comparison.earlier_attempt, comparison.later_attempt]) {
      if (!seen.has(attempt.id)) rows.push(asListItem(attempt, comparison.target_seniority, comparison.rubric_version));
   }
   return rows;
}

function AttemptPairMenus({ comparison, attempts, onChoosePair }: { comparison: AttemptComparisonOut; attempts: AttemptListItem[]; onChoosePair: (earlier: string, later: string) => void }) {
   const rows = attemptMenuRows(comparison, attempts);
   const comparable = rows.filter((item) => item.target_seniority === comparison.target_seniority && item.rubric_version === comparison.rubric_version);
   const other = rows.filter((item) => !comparable.some((row) => row.id === item.id));
   const choose = (side: "earlier" | "later", value: string) => {
      const earlier = side === "earlier" ? value : comparison.earlier_attempt.id;
      const later = side === "later" ? value : comparison.later_attempt.id;
      onChoosePair(earlier, later);
   };
   return (
      <div className="mt-4 grid gap-3 md:grid-cols-2">
         {(["earlier", "later"] as const).map((side) => (
            <AttemptSelect
               key={side}
               side={side}
               currentId={side === "earlier" ? comparison.earlier_attempt.id : comparison.later_attempt.id}
               otherId={side === "earlier" ? comparison.later_attempt.id : comparison.earlier_attempt.id}
               targetSeniority={comparison.target_seniority}
               comparable={comparable}
               other={other}
               onChoose={(value) => choose(side, value)}
            />
         ))}
      </div>
   );
}

function AttemptSelect({ side, currentId, otherId, targetSeniority, comparable, other, onChoose }: { side: "earlier" | "later"; currentId: string; otherId: string; targetSeniority: string; comparable: AttemptMenuItem[]; other: AttemptMenuItem[]; onChoose: (value: string) => void }) {
   const option = (item: AttemptMenuItem) => {
      const level = item.target_seniority !== targetSeniority ? ` · ${SENIORITY_WORD[item.target_seniority] ?? item.target_seniority}` : "";
      return <option key={item.id} value={item.id} disabled={item.id === otherId}>{shortDate(item.submitted_at ?? item.updated_at)}{level}</option>;
   };
   const label = side === "earlier" ? "Earlier attempt" : "Later attempt";
   return (
      <label className="block text-sm font-medium">
         {label}
         <select aria-label={label} value={currentId} onChange={(event) => onChoose(event.target.value)} className="mt-1 min-h-11 w-full rounded-md border border-border bg-background px-3 text-sm font-normal">
            {comparable.length ? <optgroup label="Can be compared">{comparable.map(option)}</optgroup> : null}
            {other.length ? <optgroup label="Other level or rubric">{other.map(option)}</optgroup> : null}
         </select>
      </label>
   );
}

function OwnUnitGroup({ title, rows }: { title: string; rows: { key: string; skill: ComparisonSkillOut; unit: NonNullable<ComparisonSkillOut["self_review"]>["units"][number] }[] }) {
   if (!rows.length) return null;
   return (
      <section aria-labelledby={`compare-${title.replace(/\W+/g, "-").toLowerCase()}`} className="mt-8">
         <h2 id={`compare-${title.replace(/\W+/g, "-").toLowerCase()}`} className="m-0 text-lg font-semibold">{title}</h2>
         <ul className="m-0 mt-3 grid list-none gap-3 p-0">
            {rows.map((row) => (
               <li key={row.key} style={skillInlineStyle(row.skill.skill_label)} className="rounded-lg border border-border bg-card p-4">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                     <div className="flex items-center gap-3">
                        <span className="skill-text"><SkillMark label={row.skill.skill_label} /></span>
                        <div>
                           <p className="m-0 font-medium text-foreground">{row.unit.display_label}</p>
                           <p className="m-0 mt-1 text-xs text-muted-foreground">{skillVisual(row.skill.skill_label).label}</p>
                        </div>
                     </div>
                     <div className="grid gap-2 sm:grid-cols-2">
                        {[row.unit.earlier, row.unit.later].map((side, index) => (
                           <div key={index} className="min-w-32 rounded border border-border bg-background px-2 py-1.5 text-sm">
                              <p className="m-0 text-xs text-muted-foreground">{index === 0 ? "Earlier" : "Later"}</p>
                              <p className="m-0 mt-1 inline-flex items-center gap-1.5 text-foreground">
                                 {side.present ? <><OwnMark mark={side.mark} className="h-3.5 w-3.5" /> {side.mark ? markWords(side.mark) : "No mark yet"}</> : <span className="text-muted-foreground">No mark yet</span>}
                              </p>
                           </div>
                        ))}
                     </div>
                  </div>
               </li>
            ))}
         </ul>
      </section>
   );
}

function ComparisonRow({ row, evaluations }: { row: ComparisonSkillOut; evaluations: EvaluationPairLoad }) {
   const visual = skillVisual(row.skill_label);
   const pairs = evaluations.kind === "ready" ? feedbackPairs(evaluations.earlier, evaluations.later, row) : [];
   return (
      <li style={skillInlineStyle(row.skill_label)} className="rounded-lg border border-border bg-card p-4">
         <div className="flex flex-wrap items-center gap-3">
            <span className="skill-text"><SkillMark label={row.skill_label} /></span>
            <span className="font-medium text-foreground">{visual.label}</span>
         </div>
         {row.final_evaluation ? (
               <div className="mt-4 rounded-md border border-border bg-background p-3">
                  <h3 className="m-0 text-sm font-semibold text-primary">Written feedback, kept separate</h3>
                  {row.final_evaluation.reason === "evaluator_changed" ? <p className="m-0 mt-2 text-sm text-foreground">The way AI checks an attempt changed. Read each one on its own.</p> : null}
                  {evaluations.kind === "loading" ? <p role="status" className="m-0 mt-2 text-sm text-muted-foreground">Reading written feedback…</p> : null}
                  {evaluations.kind === "ready" ? (
                     <div className="mt-3 grid gap-3 md:grid-cols-2">
                        <FeedbackComments title="Earlier" side={evaluations.earlier} pick="earlier" pairs={pairs} />
                        <FeedbackComments title="Later" side={evaluations.later} pick="later" pairs={pairs} />
                     </div>
                  ) : null}
               </div>
            ) : null}
      </li>
   );
}

type FeedbackPair = {
   dimensionId: string;
   label: string;
   earlier: EvaluationDimensionOut | null;
   later: EvaluationDimensionOut | null;
};

function validDimensionLabel(dimension: EvaluationDimensionOut): string | null {
   const label = dimension.display_label?.trim();
   return label && label !== dimension.dimension_id ? label : null;
}

/* Written comments are independent immutable artifacts. Pair the two sides only by exact dimension_id. A row
   admits a part through a pinned comparison unit or the matching canonical vocabulary; when neither resolves,
   the part is omitted rather than inferred. */
function feedbackPairs(earlierSide: EvaluationSideLoad, laterSide: EvaluationSideLoad, skill: ComparisonSkillOut): FeedbackPair[] {
   const pairs: FeedbackPair[] = [];
   const byId = new Map<string, FeedbackPair>();
   const exactIds = new Set<string>([
      ...(skill.final_evaluation?.units ?? []).map((unit) => unit.dimension_id),
      ...(skill.self_review?.units ?? []).map((unit) => unit.dimension_id),
   ]);
   const add = (dimension: EvaluationDimensionOut, side: "earlier" | "later") => {
      // A transition unit's pinned dimension_id is stronger evidence than the evaluation's vocabulary label,
      // which may be absent or may belong to an older evaluator. The vocabulary label still admits matching parts
      // with no unit (for example a part the learner did not mark); if neither exists the part is omitted rather
      // than inferred.
      if (!exactIds.has(dimension.dimension_id) && dimension.dimension !== skill.skill_label) return;
      let pair = byId.get(dimension.dimension_id);
      if (!pair) {
         pair = { dimensionId: dimension.dimension_id, label: "", earlier: null, later: null };
         byId.set(dimension.dimension_id, pair);
         pairs.push(pair);
      }
      pair[side] = dimension;
      if (!pair.label) pair.label = validDimensionLabel(dimension) ?? "";
   };
   if (earlierSide.kind === "ready") for (const dimension of earlierSide.result.dimensions) add(dimension, "earlier");
   if (laterSide.kind === "ready") for (const dimension of laterSide.result.dimensions) add(dimension, "later");
   return pairs.filter((pair) => pair.label);
}

function FeedbackComments({ title, side, pick, pairs }: { title: string; side: EvaluationSideLoad; pick: "earlier" | "later"; pairs: FeedbackPair[] }) {
   if (side.kind === "none") return <section><h4 className="m-0 text-sm font-semibold">{title}</h4><p className="m-0 mt-2 text-sm text-muted-foreground">No written feedback for this attempt.</p></section>;
   if (side.kind === "unreadable") return <section><h4 className="m-0 text-sm font-semibold">{title}</h4><p className="m-0 mt-2 text-sm text-muted-foreground">Written feedback could not be read.</p></section>;
   const result = side.result;
   return (
      <section>
         <h4 className="m-0 text-sm font-semibold">{title} · Evaluation {result.generation}{result.completeness === "partial" ? " · partial" : ""}</h4>
         {result.superseded ? <p className="m-0 mt-1 text-xs text-muted-foreground">Superseded by a later evaluation.</p> : null}
         <ul className="m-0 mt-2 grid list-none gap-3 p-0">
            {pairs.map((pair) => {
               const dimension = pair[pick];
               return (
                  <li key={pair.dimensionId}>
                     <p className="m-0 text-sm font-medium">{pair.label} <span className="font-normal text-muted-foreground">· {dimension ? feedbackWords(dimension.status) : "Not in this evaluation"}</span></p>
                     {dimension?.comment ? <p className="m-0 mt-1 text-sm text-muted-foreground">{dimension.comment}</p> : null}
                  </li>
               );
            })}
         </ul>
      </section>
   );
}
