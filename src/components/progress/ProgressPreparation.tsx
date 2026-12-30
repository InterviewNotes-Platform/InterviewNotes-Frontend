"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { GoalProgress, NextProblems, PlanAction, PreparationGoalPatch, PreparationPlan, PreparationProfile, PrepProgress, PrepResourceRef, RecentResourceList } from "@/lib/preparation/types";
import { preparationResourceHref } from "@/lib/preparation/href";
import { usePreparationRead, useSignin, SignInState, SectionFailed } from "@/components/preparation/reads";
import { ACTION_TEXT, REASON_TEXT, EVIDENCE_STATE_TEXT } from "@/components/preparation/copy";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { FlashcardsDueEntry } from "@/components/prepare/flashcards/FlashcardEntry";
import { loadSearchIndex } from "@/lib/search/indexClient";

/**
 * The signed-in preparation content of `/progress` (design ruling 8104874391: "see where you stand in
 * Progress"). One page: today's plan and goals, then progress as evidence, next Problems, recently viewed.
 * Every section reads independently — one failed read never takes the rest down (integrator review
 * 8104847773 point 4); the section that failed says so with its own Try again. Signed out, the page shows
 * its existing sign-in state; the reads are never fired without a session.
 */

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

/** Same-page fragment navigation scrolls but does not reliably move keyboard focus; the heading is stable whether
    the recommendations are loading, empty, failed or ready. */
function focusNextProblemsHeading() {
   window.setTimeout(() => {
      document.getElementById("progress-next-heading")?.focus({ preventScroll: true });
   }, 0);
}

/** A title that links to its resource or explicit owning surface when one has a route, plain text when neither does. */
function ResourceTitle({ resource, title, className, href: explicitHref }: { resource: PrepResourceRef | null; title: string; className: string; href?: string | null }) {
   const href = explicitHref === undefined ? (resource ? preparationResourceHref(resource) : null) : explicitHref;
   if (!href) return <p className={className}>{title}</p>;
   return (
      <p className={className}>
         {/* The tap target is the link, not the text: 44 px tall, the negative margin keeping the visible spacing exactly as it was (design check 8106558494). */}
         <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center -my-3 text-foreground underline-offset-4 hover:underline">
            {title}
         </Link>
      </p>
   );
}

/** A resource reference rendered honestly: the owner's label when there is one, the identifier's readable tail else. */
function referenceLabel(id: string): string {
   const tail = id.includes(".") ? id.slice(id.indexOf(".") + 1) : id;
   return tail.replace(/[-_]/g, " ");
}

const CATEGORY_TEXT: Record<string, string> = {
   system_design: "System design",
   ml_system_design: "ML system design",
   low_level_design: "Low-level design",
   coding: "Coding",
   behavioral: "Behavioral",
};

const MISSING_INPUT_TEXT: Record<string, string> = {
   profile_target_role: "your target role",
   profile_interview_date: "your interview date",
   profile_available_minutes: "your daily minutes budget",
   technical_seniority_preference: "your seniority preference",
   behavioral_target_level_preference: "your target level",
};

/** A count phrase with honest singular agreement — never "1 practice attempts". */
function countPhrase(count: number, singular: string, plural?: string): string {
   return `${count} ${count === 1 ? singular : (plural ?? `${singular}s`)}`;
}

export function ProgressPreparation({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const signin = useSignin();

   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") {
      return (
         <p role="status" className="mt-6 text-sm text-muted-foreground">
            Checking your sign-in…
         </p>
      );
   }
   if (signin !== "signed-in") {
      // Signed out — or the check itself failed: nothing renders under the card (design review 8120812022/4 —
      // the card is the only sign-in on the page; the old duplicate block is gone).
      return null;
   }
   return <Sections repository={repository} />;
}

function Sections({ repository }: { repository: PreparationRepository }) {
   return (
      <>
         <div className="mt-8 flex flex-col gap-10">
            <nav aria-label="Progress sections">
               <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
                  <li>
                     <Link href="/progress/mistakes" prefetch={false} className="inline-flex min-h-11 items-center text-[15px] font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
                        Mistake notebook
                     </Link>
                  </li>
                  {/* The flashcards' due entry is one item of this same group (JR-1 §3.2): it never pushes
                      the page down — it arrives inside the nav, beside the mistakes. */}
                  <FlashcardsDueEntry repository={repository} />
               </ul>
            </nav>
            <TodaySection repository={repository} />
            <PlanSection repository={repository} />
            <EvidenceSection repository={repository} />
            <NextSection repository={repository} />
            <RecentSection repository={repository} />
         </div>
      </>
   );
}

function TodaySection({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readGoalProgress(), attempt, true);
   // Keep the last ready goal reads only while the write-triggered re-read is in flight; failure and
   // unauthenticated still replace them, so the editor is not unmounted merely by refreshing after a write.
   const profile = usePreparationRead(repository, (repo) => repo.readProfile(), attempt, true);
   const currentProfile = profile.kind === "ready" ? profile.value : null;
   return (
      <section aria-labelledby="progress-today-heading">
         <h2 id="progress-today-heading" className="m-0 text-lg font-semibold">
            Today
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your goals…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your goals" onRetry={retry} /> : null}
         {state.kind === "unauthenticated" ? <SignInState path="/progress" holds="Your goals are part of your preparation." /> : null}
         {state.kind === "ready" ? <GoalCards goals={state.value} profile={currentProfile} repository={repository} onRefresh={retry} /> : null}
         {state.kind === "ready" && profile.kind === "failed" ? (
            <div className="mt-4">
               <p className="m-0 text-sm text-muted-foreground">Goal settings could not be read right now.</p>
               <button type="button" onClick={retry} className="mt-2 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/60">
                  Try again
               </button>
            </div>
         ) : null}
      </section>
   );
}

function GoalCards({ goals, profile, repository, onRefresh }: { goals: GoalProgress; profile: PreparationProfile | null; repository: PreparationRepository; onRefresh: () => void }) {
   const { day, week } = goals;
   return (
      <>
         <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div className="rounded-2xl border border-border/60 bg-background p-6">
               <p className="m-0 text-supporting text-muted-foreground">Items completed today</p>
               <p className="m-0 mt-2 text-2xl font-semibold text-foreground">
                  {day.completed_items}
                  {day.goal_items !== null ? <span className="text-base font-normal text-muted-foreground"> of {day.goal_items}</span> : null}
               </p>
               {day.goal_items === null ? <p className="m-0 mt-1 text-supporting text-muted-foreground">No daily goal set.</p> : null}
            </div>
            <div className="rounded-2xl border border-border/60 bg-background p-6">
               <p className="m-0 text-supporting text-muted-foreground">Items completed this week</p>
               <p className="m-0 mt-2 text-2xl font-semibold text-foreground">
                  {week.completed_items}
                  {week.goal_items !== null ? <span className="text-base font-normal text-muted-foreground"> of {week.goal_items}</span> : null}
               </p>
            </div>
         </div>
         {profile ? <GoalEditor profile={profile} repository={repository} onRefresh={onRefresh} /> : null}
      </>
   );
}

function goalValue(raw: string, label: string, maximum: number): number | null {
   if (raw.trim() === "") return null;
   const value = Number(raw);
   if (!Number.isInteger(value) || value < 1 || value > maximum) throw new Error(`${label} must be a whole number from 1 to ${maximum}, or blank for no goal.`);
   return value;
}

function GoalEditor({ profile, repository, onRefresh }: { profile: PreparationProfile; repository: PreparationRepository; onRefresh: () => void }) {
   const [open, setOpen] = useState(false);
   const [daily, setDaily] = useState(profile.daily_goal_items?.toString() ?? "");
   const [weekly, setWeekly] = useState(profile.weekly_goal_items?.toString() ?? "");
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const triggerRef = useRef<HTMLButtonElement>(null);
   const dailyInputRef = useRef<HTMLInputElement>(null);
   const wasOpenRef = useRef(false);
   const openedGoalsRef = useRef<{ daily: number | null; weekly: number | null }>({ daily: profile.daily_goal_items, weekly: profile.weekly_goal_items });
   const conflictedRef = useRef(false);

   useEffect(() => {
      if (open) {
         dailyInputRef.current?.focus();
         wasOpenRef.current = true;
      } else if (wasOpenRef.current) {
         triggerRef.current?.focus();
         wasOpenRef.current = false;
      }
   }, [open]);

   function openForm() {
      openedGoalsRef.current = { daily: profile.daily_goal_items, weekly: profile.weekly_goal_items };
      conflictedRef.current = false;
      setDaily(profile.daily_goal_items?.toString() ?? "");
      setWeekly(profile.weekly_goal_items?.toString() ?? "");
      setError(null);
      setOpen(true);
   }

   function closeForm() {
      setDaily(profile.daily_goal_items?.toString() ?? "");
      setWeekly(profile.weekly_goal_items?.toString() ?? "");
      setError(null);
      setOpen(false);
   }

   async function save() {
      let patch: PreparationGoalPatch;
      try {
         const nextDaily = goalValue(daily, "The daily goal", 20);
         const nextWeekly = goalValue(weekly, "The weekly goal", 100);
         patch = { version: profile.version };
         // Before a conflict the CAS version proves these values are current. After one, omit an untouched
         // stale input so retrying the edited goal cannot overwrite the newer server value of the other goal.
         if (!conflictedRef.current || nextDaily !== openedGoalsRef.current.daily) patch.daily_goal_items = nextDaily;
         if (!conflictedRef.current || nextWeekly !== openedGoalsRef.current.weekly) patch.weekly_goal_items = nextWeekly;
      } catch (validation) {
         setError(validation instanceof Error ? validation.message : "Check the goal values.");
         return;
      }
      if (!("daily_goal_items" in patch) && !("weekly_goal_items" in patch)) {
         setError("There are no goal changes to save.");
         return;
      }
      setBusy(true);
      setError(null);
      try {
         await repository.updateProfile(patch);
         setOpen(false);
         onRefresh();
      } catch (write) {
         const conflict = write instanceof PreparationReadError && write.conflict;
         if (conflict) {
            conflictedRef.current = true;
            onRefresh();
         }
         setError(conflict ? "These goals changed somewhere else. Close this form, read the current goals, and try again." : "The goals could not be saved. Your entries are still here; try again.");
      } finally {
         setBusy(false);
      }
   }

   if (!open) {
      return (
         <button type="button" ref={triggerRef} onClick={openForm} className="mt-4 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/60">
            {profile.daily_goal_items === null && profile.weekly_goal_items === null ? "Set goals" : "Change goals"}
         </button>
      );
   }

   return (
      <form
         noValidate
         className="mt-4 rounded-2xl border border-border/60 bg-background p-5"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
      >
         <p className="m-0 text-sm font-medium text-foreground">Completion goals</p>
         <p className="m-0 mt-1 text-supporting text-muted-foreground">Goals count completed units, not reading time or streaks.</p>
         <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <label className="block text-sm text-foreground">
               Daily goal <span className="text-muted-foreground">(blank for no goal)</span>
               <input
                  ref={dailyInputRef}
                  type="text"
                  aria-label="Daily goal"
                  inputMode="numeric"
                  value={daily}
                  onChange={(event) => setDaily(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
               />
            </label>
            <label className="block text-sm text-foreground">
               Weekly goal <span className="text-muted-foreground">(blank for no goal)</span>
               <input
                  type="text"
                  aria-label="Weekly goal"
                  inputMode="numeric"
                  value={weekly}
                  onChange={(event) => setWeekly(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
               />
            </label>
         </div>
         {error ? (
            <p role="alert" className="m-0 mt-3 text-sm text-destructive">
               {error}
            </p>
         ) : null}
         <div className="mt-4 flex flex-wrap gap-3">
            <button type="submit" disabled={busy} className="inline-flex min-h-11 items-center rounded-full bg-primary px-4 text-sm font-medium text-primary-foreground disabled:opacity-60">
               {busy ? "Saving…" : "Save goals"}
            </button>
            <button type="button" disabled={busy} onClick={closeForm} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground disabled:opacity-60">
               Cancel
            </button>
         </div>
      </form>
   );
}

function PlanSection({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readPlan({ days: 1 }), attempt);
   return (
      <section aria-labelledby="progress-plan-heading">
         <h2 id="progress-plan-heading" className="m-0 text-lg font-semibold">
            Today&apos;s plan
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading today&apos;s plan…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Today's plan" onRetry={retry} /> : null}
         {/* One sign-in box for the page is enough (integrator review 8106291295): the reads share one token, so Today carries it for all. */}
         {state.kind === "ready" ? <PlanEntries plan={state.value} /> : null}
      </section>
   );
}

/** Where a plan entry opens. A catalog item keeps its own route; the preparation actions that have no catalog
    target open the existing surface that owns them. An action with no owning surface stays unlinked rather than
    pretending this page is its control. */
function planEntryHref(action: PlanAction, resource: PrepResourceRef | null): string | null {
   const resourceHref = resource ? preparationResourceHref(resource) : null;
   if (resourceHref) return resourceHref;
   switch (action) {
      case "revise_mistake":
         return "/progress/mistakes";
      case "practice_problem":
         return "/practice";
      case "complete_catalog_item":
         return "/tracks";
      case "external_coding":
         return "/practice/coding";
      case "mock_session":
         return "/practice/mocks";
      default:
         return null;
   }
}

function PlanEntries({ plan }: { plan: PreparationPlan }) {
   const today = plan.days_out[0];
   if (!today || today.entries.length === 0) {
      return <p className="mt-4 text-body text-muted-foreground">Nothing is planned for today. When there is evidence, the plan says why each item is here.</p>;
   }
   return (
      <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
         {today.entries.map((entry, index) => (
            <li key={index} className="rounded-2xl border border-border/60 bg-background p-5">
               <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <ResourceTitle resource={entry.resource} title={entry.title ?? ACTION_TEXT[entry.action]} href={planEntryHref(entry.action, entry.resource)} className="m-0 text-body font-medium text-foreground" />
                  <p className="m-0 text-supporting text-muted-foreground">
                     {index === 0 ? "Next activity · " : ""}
                     {entry.planned_minutes} min
                     {entry.continues ? " · continues tomorrow" : ""}
                  </p>
               </div>
               <p className="m-0 mt-1.5 text-supporting text-muted-foreground">
                  {ACTION_TEXT[entry.action]}
                  {entry.reasons.length > 0 ? ` — ${entry.reasons.map((reason) => REASON_TEXT[reason.code]).join("; ")}` : ""}
               </p>
            </li>
         ))}
      </ul>
   );
}

function EvidenceSection({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readProgress(), attempt);
   return (
      <section aria-labelledby="progress-evidence-heading" id="by-category" className="scroll-mt-20">
         <h2 id="progress-evidence-heading" className="m-0 text-lg font-semibold">
            Progress, as evidence
         </h2>
         <p className="mt-1 mb-0 text-supporting text-muted-foreground">What your last 90 days of work shows, counted plainly. Missing evidence means unknown — never that you are doing well or badly.</p>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your progress…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your progress" onRetry={retry} /> : null}
         {state.kind === "ready" ? <EvidenceBody progress={state.value} /> : null}
      </section>
   );
}

function EvidenceLine({ evidence }: { evidence: import("@/lib/preparation/types").EvidenceSummary }) {
   return (
      <span className="text-supporting text-muted-foreground">
         {EVIDENCE_STATE_TEXT[evidence.state]}
         {evidence.observation_count > 0 ? ` · ${countPhrase(evidence.observation_count, "observation")}` : ""}
         {evidence.inputs.some((input) => input.self_reported) ? " · includes self-reported" : ""}
      </span>
   );
}

function EvidenceBody({ progress }: { progress: PrepProgress }) {
   return (
      <>
         {progress.missing_inputs.length > 0 ? (
            <div className="mt-4 rounded-lg border border-border bg-card p-5">
               <h3 className="m-0 text-base font-semibold text-foreground">What would sharpen this picture</h3>
               <p className="mt-2 mb-0 text-sm text-muted-foreground">Progress reads do not yet know {progress.missing_inputs.map((input) => MISSING_INPUT_TEXT[input] ?? input).join(", ")}.</p>
            </div>
         ) : null}
         <ul className="mt-4 list-none p-0">
            {progress.categories.map((row) => (
               <li key={row.category} className="border-t border-border py-4 first:border-t-0 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                     <p className="m-0 text-body font-medium text-foreground">{CATEGORY_TEXT[row.category] ?? row.category}</p>
                     <EvidenceLine evidence={row.evidence} />
                  </div>
                  <p className="mt-1.5 mb-0 text-supporting text-muted-foreground">
                     {[
                        row.activity.catalog_item_completions > 0 ? countPhrase(row.activity.catalog_item_completions, "item completed", "items completed") : null,
                        row.activity.submitted_practice_attempts > 0 ? countPhrase(row.activity.submitted_practice_attempts, "practice attempt") : null,
                        row.activity.completed_behavioral_sessions > 0 ? countPhrase(row.activity.completed_behavioral_sessions, "behavioral session") : null,
                        row.activity.external_submissions > 0 ? countPhrase(row.activity.external_submissions, "external submission") : null,
                        row.mock_sessions.completed > 0 ? countPhrase(row.mock_sessions.completed, "mock interview completed", "mock interviews completed") : null,
                     ]
                        .filter(Boolean)
                        .join(" · ") || "No activity in this window yet"}
                  </p>
               </li>
            ))}
         </ul>
         {progress.skill_labels.length > 0 ? (
            <div className="mt-6">
               <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 text-base font-semibold text-foreground">By evaluation skill</h3>
                  <Link href="/progress/skills" prefetch={false} className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">Skills over time</Link>
               </div>
               <ul className="mt-3 list-none space-y-3 p-0">
                  {progress.skill_labels.map((row) => {
                     const label = row.label.replace(/_/g, " ");
                     return (
                        <li key={row.label}>
                           <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                              <span className="text-body text-foreground">{label}</span>
                              <EvidenceLine evidence={row} />
                           </div>
                           {row.state === "weak" ? (
                              <div className="mt-1 flex justify-end">
                                 <Link
                                    href="/progress#progress-next-heading"
                                    prefetch={false}
                                    aria-label={`See next Problems for ${label}`}
                                    onClick={(event) => {
                                       if (event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) focusNextProblemsHeading();
                                    }}
                                    className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline"
                                 >
                                    See next Problems
                                 </Link>
                              </div>
                           ) : null}
                        </li>
                     );
                  })}
               </ul>
            </div>
         ) : null}
         {progress.topic_keys.length > 0 ? (
            <div className="mt-6">
               <h3 className="m-0 text-base font-semibold text-foreground">By your own topic notes</h3>
               <p className="mt-1 mb-0 text-supporting text-muted-foreground">Topics you entered yourself — separate from evaluation skills, never merged.</p>
               <ul className="mt-3 list-none space-y-3 p-0">
                  {progress.topic_keys.map((row) => (
                     <li key={row.topic_key}>
                        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                           <span className="text-body text-foreground">{row.topic_key}</span>
                           <EvidenceLine evidence={row} />
                        </div>
                        {row.state === "weak" ? (
                           <div className="mt-1 flex justify-end">
                              <Link
                                 href="/progress/mistakes"
                                 prefetch={false}
                                 aria-label={`Open mistake notebook for ${row.topic_key}`}
                                 className="inline-flex min-h-11 items-center text-sm font-medium text-[var(--primary-text)] underline-offset-4 hover:underline"
                              >
                                 Open mistake notebook
                              </Link>
                           </div>
                        ) : null}
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
      </>
   );
}

function NextSection({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readNextProblems({ limit: 3 }), attempt);
   return (
      <section aria-labelledby="progress-next-heading">
         <h2 id="progress-next-heading" tabIndex={-1} className="m-0 scroll-mt-20 text-lg font-semibold">
            Next Problems
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your next Problems…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your next Problems" onRetry={retry} /> : null}
         {state.kind === "ready" ? <NextItems next={state.value} /> : null}
      </section>
   );
}

function NextItems({ next }: { next: NextProblems }) {
   if (next.items.length === 0) {
      return <p className="mt-4 text-body text-muted-foreground">No Problem to suggest yet. {next.evidence_state === "not_enough_evidence" ? "There is not enough evidence yet to say more." : ""}</p>;
   }
   return (
      <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
         {next.items.map((item) => (
            <li key={item.rank} className="rounded-2xl border border-border/60 bg-background p-5">
               <ResourceTitle resource={item.resource} title={item.title} className="m-0 text-body font-medium text-foreground" />
               <p className="m-0 mt-1.5 text-supporting text-muted-foreground">{item.reasons.map((reason) => REASON_TEXT[reason.code] + (reason.label ? ` (${reason.label})` : "")).join("; ")}</p>
            </li>
         ))}
      </ul>
   );
}

function RecentSection({ repository }: { repository: PreparationRepository }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readRecentResources(), attempt);
   return (
      <section aria-labelledby="progress-recent-heading">
         <h2 id="progress-recent-heading" className="m-0 text-lg font-semibold">
            Recently viewed
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your recently viewed…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your recently viewed" onRetry={retry} /> : null}
         {state.kind === "ready" ? <RecentItems recent={state.value} /> : null}
      </section>
   );
}

/** The second line of a recently viewed row: the item type from the id prefix, or no line at all for
    anything else — never the raw wire kind (design check 8106558494). */
export function recentKindLabel(id: string): string | null {
   if (id.startsWith("problem.")) return "Problem";
   if (id.startsWith("lesson.")) return "Lesson";
   if (id.startsWith("knowledge.")) return "Knowledge";
   return null;
}

function RecentItems({ recent }: { recent: RecentResourceList }) {
   // The catalog titles resolve in the browser from the public search index — the same read the flashcard
   // From lines make, one per tab at most. They are public metadata and the rows are already the browser's
   // own rendering, so nothing needs the server at all: a title published a minute ago names its row here
   // without a redeploy, exactly as fresh as the index itself is. An unreadable index leaves the rows to
   // their own labels — never a failure the reader must act on.
   const [indexTitles, setIndexTitles] = useState<Readonly<Record<string, string>> | null>(null);
   useEffect(() => {
      let cancelled = false;
      loadSearchIndex().then(
         (index) => {
            if (!cancelled) setIndexTitles(Object.fromEntries(index.items.map((row) => [row.content_id, row.title])));
         },
         () => {}
      );
      return () => {
         cancelled = true;
      };
   }, []);
   if (recent.items.length === 0) {
      return <p className="mt-4 text-body text-muted-foreground">Nothing viewed yet.</p>;
   }
   return (
      <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
         {recent.items.map((row, index) => (
            <li key={index} className="rounded-2xl border border-border/60 bg-background p-5">
               {/* The owner's label first; then the catalog's title for the item — Lessons and Problems carry
                   no display_label of their own, and the id-derived tail was never a name. The tail stays
                   only as the last resort. */}
               <ResourceTitle resource={row.resource} title={row.display_label ?? indexTitles?.[row.resource.id] ?? referenceLabel(row.resource.id)} className="m-0 text-body font-medium text-foreground" />
               {recentKindLabel(row.resource.id) ? <p className="m-0 mt-1.5 text-supporting text-muted-foreground">{recentKindLabel(row.resource.id)}</p> : null}
            </li>
         ))}
      </ul>
   );
}
