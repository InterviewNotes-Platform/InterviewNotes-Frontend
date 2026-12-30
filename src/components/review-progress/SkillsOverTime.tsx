"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { preparationRepository } from "@/lib/preparation/client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { SkillEvidenceAttempt, SkillEvidenceChangeReason, SkillEvidenceRead, SkillEvidenceSeries, SkillEvidenceSkill, SkillEvidenceSupport } from "@/lib/preparation/types";
import { usePreparationRead, useSignin, SectionFailed, SignInState } from "@/components/preparation/reads";
import { useSessionOwner } from "@/hooks/use-session-owner";
import { practiceEnabled } from "@/lib/practice-flag";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { FeedbackStatusMark, OwnMark, feedbackWords, markWords } from "./marks";
import { ProblemPicture, SkillMark, skillInlineStyle, skillVisual } from "./skillVisuals";

export function supportSentence(support: SkillEvidenceSupport | undefined): string | null {
   switch (support) {
      case "before_help": return "You had written this before your first hint.";
      case "after_help": return "This was written or changed after your first hint.";
      case "both": return "Part was there before your first hint. Part was written or changed after it.";
      case "no_help_used": return "No hint recorded for this.";
      default: return null;
   }
}

const SENIORITY_WORD: Record<string, string> = { junior: "Junior", mid: "Mid", senior: "Senior", staff: "Staff", principal: "Principal" };
const dateOf = (attempt: SkillEvidenceAttempt) => attempt.submitted_at ?? attempt.created_at;
const shortDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short" });
const fullDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
const problemTitle = (attempt: SkillEvidenceAttempt) => attempt.problem_title ?? "A Problem";

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function seriesFor(skill: SkillEvidenceSkill, seniority: string | null): SkillEvidenceSeries | null {
   return skill.series.find((series) => series.target_seniority === seniority) ?? null;
}

function orderedUniqueAttempts(rows: SkillEvidenceSkill[], seniority: string | null): SkillEvidenceAttempt[] {
   const byId = new Map<string, SkillEvidenceAttempt>();
   for (const skill of rows) {
      for (const attempt of seriesFor(skill, seniority)?.attempts ?? []) if (!byId.has(attempt.attempt_id)) byId.set(attempt.attempt_id, attempt);
   }
   return [...byId.values()].sort((a, b) => {
      const time = Date.parse(dateOf(b)) - Date.parse(dateOf(a));
      return time !== 0 ? time : a.attempt_id.localeCompare(b.attempt_id);
   });
}

export function SkillsOverTime({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const owner = useSessionOwner();

   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") return <p role="status" className="mt-6 text-sm text-muted-foreground">Checking your sign-in…</p>;
   if (signin !== "signed-in" || owner === null) return <SignInState path="/progress/skills" holds="Skill evidence is part of your private progress." />;
   if (owner === undefined) return <p role="status" className="mt-6 text-sm text-muted-foreground">Checking your sign-in…</p>;
   // The key is the session identity itself: another signed-in learner starts from nothing, never the prior learner's rows.
   return <SkillsRead key={owner} repository={repository} />;
}

function SkillsRead({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readSkillEvidence(), attempt);

   if (state.kind === "loading") return <p role="status" className="mt-6 text-sm text-muted-foreground">Reading skill evidence…</p>;
   if (state.kind === "unauthenticated") return <SignInState path="/progress/skills" holds="Skill evidence is part of your private progress." />;
   if (state.kind === "failed" && state.featureOff) {
      return (
         <div role="status" className="mt-6 rounded-lg border border-border bg-card p-5">
            <h2 className="m-0 text-lg font-semibold">Skill evidence is not available</h2>
            <p className="m-0 mt-2 text-body text-muted-foreground">This feature is currently off. This is not empty evidence.</p>
         </div>
      );
   }
   if (state.kind === "failed") return <SectionFailed label="Skill evidence" onRetry={retry} />;
   return <SkillsReady value={state.value} />;
}

function SkillsReady({ value }: { value: SkillEvidenceRead }) {
   const seniorities = useMemo(() => {
      const found = new Set<string>();
      for (const skill of value.skills) for (const series of skill.series) if (series.attempts.length) found.add(series.target_seniority);
      return [...found];
   }, [value]);
   const [chosenSeniority, setChosenSeniority] = useState<string | null>(null);
   const seniority = chosenSeniority && seniorities.includes(chosenSeniority) ? chosenSeniority : seniorities[0] ?? null;
   const evidenceRows = value.skills.filter((skill) => skill.state === "evidence" && (seriesFor(skill, seniority)?.attempts.length ?? 0) > 0);
   const noEvidenceRows = value.skills.filter((skill) => !evidenceRows.some((row) => row.skill_label === skill.skill_label));
   const allAttempts = orderedUniqueAttempts(evidenceRows, seniority);
   const columns = allAttempts.slice(0, 4);
   const [opened, setOpened] = useState<string | null | undefined>(undefined);
   const openSkill = opened === undefined ? evidenceRows[0]?.skill_label ?? null : opened;

   return (
      <div className="mt-6">
         <p className="m-0 max-w-3xl text-body text-muted-foreground">
            This is evidence over time. Your own review stays dark; written feedback stays blue. They are never combined, and nothing here is a readiness score.
         </p>
         {seniorities.length > 1 ? (
            <div className="mt-4 flex flex-wrap gap-2" role="group" aria-label="Aiming for">
               {seniorities.map((item) => (
                  <button key={item} type="button" aria-pressed={item === seniority} onClick={() => { setChosenSeniority(item); setOpened(undefined); }} className={`min-h-11 rounded-full border px-4 text-sm font-medium ${item === seniority ? "border-foreground bg-foreground text-background" : "border-border bg-background text-foreground"}`}>
                     {SENIORITY_WORD[item] ?? item}
                  </button>
               ))}
            </div>
         ) : null}

         {value.ai_evidence_state === "excluded" ? <p className="m-0 mt-2 text-body text-muted-foreground">AI feedback is hidden because AI practice is off or its terms need your OK.</p> : null}
         {evidenceRows.length === 0 ? (
            <section aria-labelledby="skill-evidence-empty" className="mt-8 grid justify-items-center rounded-lg border border-border bg-card px-6 py-8 text-center">
               <ProblemPicture className="h-16 w-16 text-muted-foreground" />
               <h2 id="skill-evidence-empty" className="m-0 mt-3 text-xl font-semibold">Your map starts here</h2>
               <p className="m-0 mt-2 max-w-md text-body text-muted-foreground">Finish one attempt and mark your own review.</p>
               <Link href="/practice" prefetch={false} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90">Start practice</Link>
               <p className="m-0 mt-4 max-w-md text-sm text-muted-foreground">Nothing here is zero ability, failure or readiness.</p>
            </section>
         ) : (
            <section aria-labelledby="skill-map-heading" className="mt-8">
               <h2 id="skill-map-heading" className="m-0 text-lg font-semibold">Skill map</h2>
               <div className="mt-4 pb-2">
                  <div>
                     <div className="grid grid-cols-1 gap-x-1 border-b border-border pb-2 text-xs text-muted-foreground md:grid-cols-[220px_1fr] md:gap-x-2">
                        <span className="hidden md:block">Skill</span>
                        <span className="grid gap-x-1 md:gap-x-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
                           {columns.map((attempt) => (
                              <span key={attempt.attempt_id} className="flex min-w-0 items-center gap-1 truncate text-muted-foreground" title={problemTitle(attempt)}>
                                 <ProblemPicture className="h-5 w-5 shrink-0 md:h-7 md:w-7" />
                                 <span className="truncate">{shortDate(dateOf(attempt))} · {problemTitle(attempt)}</span>
                              </span>
                           ))}
                        </span>
                     </div>
                     {allAttempts.length > 4 ? <p className="mt-2 text-xs text-muted-foreground">Showing the newest four attempts</p> : null}
                     <ul className="m-0 list-none p-0">
                        {evidenceRows.map((skill) => (
                           <SkillRow key={skill.skill_label} skill={skill} series={seriesFor(skill, seniority)} columns={columns} open={openSkill === skill.skill_label} onToggle={() => setOpened(openSkill === skill.skill_label ? null : skill.skill_label)} />
                        ))}
                     </ul>
                     <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-2"><span aria-hidden="true" className="h-px w-8 bg-border" /> Joined: same Problem</span>
                        <span className="inline-flex items-center gap-1.5"><OwnMark mark="partly" className="h-3 w-3" /> Your own review</span>
                        <span className="inline-flex items-center gap-1.5"><FeedbackStatusMark status="assessed" className="h-3 w-3 text-primary" /> AI feedback</span>
                     </div>
                  </div>
               </div>
            </section>
         )}

         {evidenceRows.length > 0 && noEvidenceRows.length ? (
            <details className="mt-6 rounded-lg border border-border bg-card px-4 py-3">
               <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-foreground">{noEvidenceRows.length} skills with nothing recorded yet</summary>
               <ul className="m-0 mt-2 flex list-none flex-wrap gap-2 p-0 pb-2">
                  {noEvidenceRows.map((skill) => {
                     const visual = skillVisual(skill.skill_label);
                     return (
                        <li key={skill.skill_label} style={skillInlineStyle(skill.skill_label)} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border px-3 text-sm text-muted-foreground">
                           <span className="skill-text"><SkillMark label={skill.skill_label} className="h-4 w-4" /></span>
                           <span>{visual.label}</span>
                        </li>
                     );
                  })}
               </ul>
            </details>
         ) : null}
      </div>
   );
}

function newestOwnMarks(series: SkillEvidenceSeries | null): { mark: "met" | "partly" | "not_yet" | null; key: string }[] {
   const newestWithOwnReview = [...(series?.attempts ?? [])]
      .sort((a, b) => Date.parse(dateOf(b)) - Date.parse(dateOf(a)) || a.attempt_id.localeCompare(b.attempt_id))
      .find((attempt) => (attempt.evidence.self_review?.units.some((unit) => unit.present) ?? false));
   const units = newestWithOwnReview?.evidence.self_review?.units.filter((unit) => unit.present) ?? [];
   return units.length ? units.map((unit) => ({ mark: unit.mark, key: unit.dimension_id })) : [{ mark: null, key: "missing" }];
}

function SkillRow({ skill, series, columns, open, onToggle }: { skill: SkillEvidenceSkill; series: SkillEvidenceSeries | null; columns: SkillEvidenceAttempt[]; open: boolean; onToggle: () => void }) {
   const detailRef = useRef<HTMLDivElement>(null);
   const wasOpen = useRef(open);
   useEffect(() => {
      if (open && !wasOpen.current) {
         const reduce = typeof window !== "undefined" && typeof window.matchMedia === "function" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
         detailRef.current?.scrollIntoView({ block: "start", behavior: reduce ? "auto" : "smooth" });
      }
      wasOpen.current = open;
   }, [open]);
   const visual = skillVisual(skill.skill_label);
   const byId = new Map((series?.attempts ?? []).map((attempt) => [attempt.attempt_id, attempt]));
   const ownNewest = newestOwnMarks(series);
   return (
      <li style={skillInlineStyle(skill.skill_label)} className="border-b border-border/70">
         <button type="button" aria-expanded={open} onClick={onToggle} className="skill-row-hover grid min-h-14 w-full grid-cols-1 items-center gap-x-1 rounded-sm px-1 py-2 text-left md:grid-cols-[220px_1fr] md:gap-x-2 md:py-0">
            <span className="flex min-w-0 items-center gap-2 pr-2">
               <span className="skill-text shrink-0"><SkillMark label={skill.skill_label} /></span>
               <span className="min-w-0">
                  <span className="block truncate text-sm font-medium text-foreground">{visual.label}</span>
                  <span className="mt-0.5 flex items-center gap-1 text-xs font-normal text-muted-foreground">
                     {ownNewest.map((unit) => <OwnMark key={unit.key} mark={unit.mark} className="h-3 w-3 shrink-0" />)}
                     <span data-own-newest="">{ownNewest.map((unit) => unit.mark ? markWords(unit.mark) : "No own review").join(" · ")}</span>
                  </span>
               </span>
            </span>
            <span className="relative mt-2 grid gap-x-1 md:mt-0 md:gap-x-2" style={{ gridTemplateColumns: `repeat(${columns.length}, minmax(0, 1fr))` }}>
               {columns.map((column) => {
                  const attempt = byId.get(column.attempt_id);
                  return (
                     <span key={column.attempt_id} className="relative flex h-16 items-start justify-center">
                        {attempt ? <AttemptNode attempt={attempt} /> : null}
                     </span>
                  );
               })}
               <span aria-hidden="true" className="pointer-events-none absolute left-0 right-0 top-5">
                  {columns.flatMap((column, columnIndex) => {
                     const attempt = byId.get(column.attempt_id);
                     if (!attempt) return [];
                     const nextIndex = columns.findIndex((candidate, index) => {
                        if (index <= columnIndex) return false;
                        const next = byId.get(candidate.attempt_id);
                        return Boolean(next);
                     });
                     const next = nextIndex >= 0 ? byId.get(columns[nextIndex].attempt_id) : undefined;
                     if (!next || attempt.content_id !== next.content_id || attempt.rubric_version === null || attempt.rubric_version !== next.rubric_version) return [];
                     const width = columns.length ? (nextIndex - columnIndex) * (100 / columns.length) : 0;
                     const left = columns.length ? (columnIndex + 0.5) * (100 / columns.length) : 0;
                     return [<span key={`${column.attempt_id}-join`} className="absolute h-px bg-border/70" style={{ left: `${left}%`, width: `${width}%` }} />];
                  })}
               </span>
            </span>
         </button>
         <div ref={detailRef}>{open && series ? <SkillDetail skill={skill} series={series} /> : null}</div>
      </li>
   );
}

function AttemptNode({ attempt }: { attempt: SkillEvidenceAttempt }) {
   const selfUnits = attempt.evidence.self_review?.units.filter((unit) => unit.present) ?? [];
   const finalUnits = attempt.evidence.ai_final_evaluation?.units ?? [];
   const ownMarks = selfUnits.slice(0, 2).map((unit) => <OwnMark key={unit.dimension_id} mark={unit.mark} className="h-3.5 w-3.5 text-foreground" />);
   const feedbackMarks = finalUnits.slice(0, 2).map((unit) => <FeedbackStatusMark key={unit.dimension_id} status={unit.status} className="h-3.5 w-3.5 text-primary" />);
   const ownWords = selfUnits.length ? selfUnits.map((unit) => markWords(unit.mark)).join(" · ") : "No own review";
   const feedbackWordsText = finalUnits.length ? finalUnits.map((unit) => feedbackWords(unit.status)).join(" · ") : null;
   const selfText = selfUnits.length ? `Your own review: ${ownWords}` : "No own review shown";
   const feedbackText = finalUnits.length ? `Written feedback: ${feedbackWordsText}` : "No written feedback";
   return (
      <span className="b1-node relative z-10 flex max-w-full flex-col items-center gap-0.5">
         <span className="sr-only">{selfText}. {feedbackText}. They stay separate.</span>
         <span aria-hidden="true" className="skill-node flex items-center gap-1 rounded-md border px-1.5 py-1">
            {ownMarks.length ? <span className="flex items-center gap-0.5">{ownMarks}</span> : <OwnMark mark={null} className="h-3.5 w-3.5 text-foreground" />}
            {feedbackMarks.length ? <span className="h-4 w-px bg-border" /> : null}
            {feedbackMarks.length ? <span className="flex items-center gap-0.5">{feedbackMarks}</span> : null}
         </span>
         <span aria-hidden="true" className="flex max-w-full flex-col items-center text-[10px] font-medium leading-tight">
            <span className="max-w-full truncate text-foreground">{ownWords}</span>
            {feedbackWordsText ? <span className="b1-feedback-node-text max-w-full truncate">{feedbackWordsText}</span> : null}
         </span>
      </span>
   );
}

function helpCountText(help: NonNullable<SkillEvidenceAttempt["evidence"]["ai_final_evaluation"]>["units"][number]["help_used"]): string | null {
   if (!help) return null;
   const rows = [
      [help.authored_hints, "authored hint", "authored hints"],
      [help.model_nudges, "model nudge", "model nudges"],
      [help.interviewer_replies, "interviewer reply", "interviewer replies"],
      [help.stage_checks, "stage check", "stage checks"],
      [help.clarification_reveals, "clarification reveal", "clarification reveals"],
      [help.adaptive_followups, "follow-up", "follow-ups"],
   ].filter(([count]) => typeof count === "number" && count > 0) as [number, string, string][];
   return rows.length ? rows.map(([count, one, many]) => `${count} ${count === 1 ? one : many}`).join(", ") : "No assistance recorded";
}

function comparisonBreak(reason: SkillEvidenceChangeReason, previous: SkillEvidenceAttempt | null): { heading: string; sentence: string } | null {
   if (!previous || reason === "different_problem") return null;
   const date = fullDate(dateOf(previous));
   if (reason === "rubric_changed") return { heading: `Can't be compared with ${date}`, sentence: `Different rubric version on ${date}, so not compared.` };
   if (reason === "rubric_version_missing") return { heading: `Can't be compared with ${date}`, sentence: "A rubric version is not recorded for one of these attempts, so not compared." };
   return { heading: `Can't be compared with ${date}`, sentence: "The way AI checks an attempt changed, so not compared." };
}

function familyComparisonBreak(units: { change_reason?: SkillEvidenceChangeReason | null }[], previous: SkillEvidenceAttempt | null): { heading: string; sentence: string } | null {
   for (const unit of units) {
      if (!unit.change_reason) continue;
      const notice = comparisonBreak(unit.change_reason, previous);
      if (notice) return notice;
   }
   return null;
}

function BreakNotice({ notice }: { notice: { heading: string; sentence: string } | null }) {
   if (!notice) return null;
   return (
      <div className="m-0 mt-2 rounded-md border border-border bg-background p-2 text-sm text-muted-foreground">
         <p className="m-0 font-medium text-foreground">{notice.heading}</p>
         <p className="m-0 mt-1">{notice.sentence}</p>
      </div>
   );
}

function SkillDetail({ skill, series }: { skill: SkillEvidenceSkill; series: SkillEvidenceSeries }) {
   const attempts = series.attempts.slice(0, 3);
   return (
      <div className="grid gap-3 px-1 pb-4 pt-1" data-skill-detail={skill.skill_label}>
         {attempts.map((attempt, index) => {
            const finalUnits = attempt.evidence.ai_final_evaluation?.units ?? [];
            const ownUnits = attempt.evidence.self_review?.units ?? [];
            const feedbackHref = attempt.written_feedback_id ? `/practice/attempts/${attempt.attempt_id}` : null;
            return (
               <article key={attempt.attempt_id} className="rounded-md border border-border bg-card p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                     <div>
                        <h3 className="m-0 text-base font-semibold">{fullDate(dateOf(attempt))}</h3>
                        <p className="m-0 mt-1 text-sm text-muted-foreground">{problemTitle(attempt)}</p>
                        {!attempt.problem_title ? <p className="m-0 mt-1 text-sm text-muted-foreground">The Problem title is not available.</p> : null}
                     </div>
                     <div className="flex flex-wrap gap-2 text-sm">
                        {practiceEnabled() ? (
                           <>
                              <Link href={`/practice/attempts/${attempt.attempt_id}/compare`} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">Compare</Link>
                              {feedbackHref ? <Link href={feedbackHref} prefetch={false} className="inline-flex min-h-11 items-center text-primary underline-offset-4 hover:underline">Written feedback is ready</Link> : <span className="inline-flex min-h-11 items-center text-muted-foreground">Written feedback unavailable</span>}
                           </>
                        ) : <span className="inline-flex min-h-11 items-center text-muted-foreground">Practice review is not available.</span>}
                     </div>
                  </div>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                     <section aria-label="Your own review">
                        <h4 className="m-0 text-sm font-semibold">Your own review</h4>
                        <BreakNotice notice={familyComparisonBreak(ownUnits, attempts[index + 1] ?? null)} />
                        {ownUnits.length ? (
                           <ul className="m-0 mt-2 grid list-none gap-2 p-0">
                              {ownUnits.map((unit) => (
                                 <li key={unit.dimension_id} className="text-sm">
                                    <span className="inline-flex items-center gap-2"><OwnMark mark={unit.mark} className="h-3.5 w-3.5" /> <strong>{unit.display_label}</strong> — {markWords(unit.mark)}</span>
                                    {unit.help_used ? <span className="mt-0.5 block text-muted-foreground">{helpCountText(unit.help_used)}</span> : null}
                                 </li>
                              ))}
                           </ul>
                        ) : <p className="m-0 mt-2 text-sm text-muted-foreground">No own review for this skill.</p>}
                     </section>
                     <section aria-label="Written feedback">
                        <h4 className="m-0 text-sm font-semibold text-primary">Written feedback</h4>
                        <BreakNotice notice={familyComparisonBreak(finalUnits, attempts[index + 1] ?? null)} />
                        {finalUnits.length ? (
                           <ul className="m-0 mt-2 grid list-none gap-2 p-0">
                              {finalUnits.map((unit) => {
                                 const support = supportSentence(unit.support);
                                 return (
                                    <li key={unit.dimension_id} className="text-sm">
                                       <span className="inline-flex items-center gap-2"><FeedbackStatusMark status={unit.status} className="h-3.5 w-3.5 text-primary" /> <strong>{unit.display_label}</strong> — {feedbackWords(unit.status)}</span>
                                       {support ? <span className="mt-0.5 block text-muted-foreground">{support}</span> : null}
                                       {unit.help_used ? <span className="mt-0.5 block text-muted-foreground">{helpCountText(unit.help_used)}</span> : null}
                                    </li>
                                 );
                              })}
                           </ul>
                        ) : <p className="m-0 mt-2 text-sm text-muted-foreground">No written feedback for this skill.</p>}
                     </section>
                  </div>
               </article>
            );
         })}
      </div>
   );
}
