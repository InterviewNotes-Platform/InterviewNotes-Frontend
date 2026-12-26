"use client";

import Link from "next/link";
import { useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { preparationResourceHref } from "@/lib/preparation/href";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { PrepMistake, RevisionScheduleList } from "@/lib/preparation/types";
import { dateInTimezone, todayInTimezone } from "@/lib/preparation/dates";
import { usePaginatedRead, usePreparationRead, useSignin, ListFooter, SectionFailed, SignInState } from "./reads";

/**
 * The mistake notebook at `/progress/mistakes` (design ruling 8104874391): the owner's own recorded mistakes
 * with their deterministic revision schedule. Read-only in this slice — recording and revision completions
 * arrive with their own slices, so the empty states say what is, never an action this screen does not have.
 * Nothing here is a judgment of the person: a mistake is a note to revisit, the schedule is spacing, and
 * resolving or deleting one cancels its future entries while the history stays exportable.
 */

const SOURCE_TEXT: Record<PrepMistake["source_kind"], string> = {
   manual: "Noted by you",
   quiz_attempt: "From a quiz attempt",
   practice_attempt: "From a practice attempt",
   external_coding_problem: "From external practice",
   mock_session: "From a mock interview",
   other: "Noted by you",
};

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function dueText(iso: string | null, timezone: string | null): string {
   if (!iso) return "No revision scheduled";
   // The shown date is the due instant in the learner's own calendar, never the UTC date of it (integrator review 8106291295).
   return `Next revision ${dateInTimezone(iso, timezone)}`;
}

function MistakeRow({ mistake, timezone }: { mistake: PrepMistake; timezone: string | null }) {
   const href = mistake.resource ? preparationResourceHref(mistake.resource) : null;
   return (
      <li className="border-t border-border py-4 first:border-t-0 first:pt-0">
         <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="m-0 text-body font-medium text-foreground">{mistake.title}</p>
            <p className="m-0 text-supporting text-muted-foreground">{SOURCE_TEXT[mistake.source_kind]}</p>
         </div>
         {mistake.detail ? <p className="mt-1.5 mb-0 text-sm text-pretty text-muted-foreground line-clamp-2">{mistake.detail}</p> : null}
         <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted-foreground">
            {mistake.status === "active" ? <span>{dueText(mistake.next_revision_due_at, timezone)}</span> : <span>Resolved</span>}
            {mistake.topic_keys.length > 0 ? <span>Topics: {mistake.topic_keys.join(", ")}</span> : null}
            {href ? (
               <Link href={href} prefetch={false} className="underline-offset-4 hover:underline">
                  Related item
               </Link>
            ) : null}
         </div>
      </li>
   );
}

function MistakeSection({
   title,
   status,
   emptyText,
   repository,
   timezone,
}: {
   title: string;
   status: "active" | "resolved";
   emptyText: string;
   repository: PreparationRepository;
   timezone: string | null;
}) {
   const [attempt, retry] = useRetry();
   const [state, showMore] = usePaginatedRead(repository, (repo, offset) => repo.listMistakes({ status, offset }), attempt);
   return (
      <section aria-labelledby={`mistakes-${status}`} className="mt-10">
         <h2 id={`mistakes-${status}`} className="m-0 text-lg font-semibold text-foreground">
            {title}
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-3 text-body text-muted-foreground">
               Reading…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label={title} onRetry={retry} /> : null}
         {state.kind === "unauthenticated" ? <SignInState path="/progress/mistakes" holds="Your mistake notebook is part of your preparation." /> : null}
         {state.kind === "ready" ? (
            <>
               {state.items.length === 0 ? (
                  <p className="mt-3 text-body text-muted-foreground">{emptyText}</p>
               ) : (
                  <ul className="mt-4 list-none p-0">
                     {state.items.map((mistake) => (
                        <MistakeRow key={mistake.id} mistake={mistake} timezone={timezone} />
                     ))}
                  </ul>
               )}
               <ListFooter shown={state.items.length} total={state.total} more={state.more} onShowMore={showMore} />
            </>
         ) : null}
      </section>
   );
}

function ScheduleSection({ repository, timezone }: { repository: PreparationRepository; timezone: string | null }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readRevisionSchedule(), attempt);
   if (state.kind === "failed") return <SectionFailed label="Your revision schedule" onRetry={retry} />;
   if (state.kind !== "ready" || state.value.items.length === 0) return null;
   return <ScheduleList schedule={state.value} timezone={timezone} />;
}

function ScheduleList({ schedule, timezone }: { schedule: RevisionScheduleList; timezone: string | null }) {
   // Lateness compares in the profile's timezone where the answer carries one (integrator review 8104847773);
   // without one the UTC comparison is the honest fallback.
   const today = todayInTimezone(timezone);
   return (
      <section aria-labelledby="revision-schedule" className="rounded-lg border border-border bg-card p-5">
         <h2 id="revision-schedule" className="m-0 text-lg font-semibold text-foreground">
            Revision schedule
         </h2>
         <ul className="mt-3 list-none space-y-2 p-0">
            {schedule.items.map((entry) => (
               <li key={`${entry.mistake_id}-${entry.due_at}`} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                  <span className="text-foreground">{entry.title}</span>
                  <span className="text-supporting text-muted-foreground">
                     {dateInTimezone(entry.due_at, timezone) < today ? "Overdue · " : ""}due {dateInTimezone(entry.due_at, timezone)}
                  </span>
               </li>
            ))}
         </ul>
      </section>
   );
}

export function MistakeNotebook({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   // The profile read exists here only for the timezone the lateness comparison needs; it is supplementary,
   // so its failure simply falls back to UTC rather than taking anything down.
   const [profileAttempt] = useRetry();
   const profile = usePreparationRead(signin === "signed-in" ? (repository ?? null) : null, (repo) => repo.readProfile(), profileAttempt);
   const timezone = profile.kind === "ready" ? profile.value.timezone : null;

   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") {
      return (
         <Shell>
            <p role="status" className="text-sm text-muted-foreground">
               Checking your sign-in…
            </p>
         </Shell>
      );
   }
   if (signin !== "signed-in") {
      return (
         <Shell>
            <SignInState path="/progress/mistakes" holds="Your mistake notebook holds the mistakes you chose to record, with revisions spaced out over days." />
         </Shell>
      );
   }

   return (
      <Shell>
         <ScheduleSection repository={repository} timezone={timezone} />
         {/* Until the write slice exists there is no way to record one here: the empty state says what is (integrator review 8104847773 point 7). */}
         <MistakeSection title="Active" status="active" emptyText="No mistakes recorded." repository={repository} timezone={timezone} />
         <MistakeSection title="Resolved" status="resolved" emptyText="Nothing resolved yet — resolved mistakes stay here as exportable history." repository={repository} timezone={timezone} />
      </Shell>
   );
}

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/progress" prefetch={false} className="inline-flex min-h-11 items-center -my-3 underline-offset-4 hover:underline">
                        Progress
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Mistake notebook.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Mistakes you chose to record, with revisions spaced out over days. Revising is remembering, not a judgment.
                  </p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}
