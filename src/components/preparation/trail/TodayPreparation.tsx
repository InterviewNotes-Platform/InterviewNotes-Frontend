"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { MistakeEditForm } from "@/components/preparation/MistakeNotebook";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { SectionFailed, SignInState, usePreparationRead, useSignin } from "@/components/preparation/reads";
import { preparationRepository } from "@/lib/preparation/client";
import { readAllMistakes } from "@/lib/preparation/mistakes";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { PrepMistake, RevisionScheduleEntry } from "@/lib/preparation/types";
import { GoalPanel } from "./GoalPanel";
import { topicPresentation } from "./presentation";
import { RevisionAnswers, type RevisionChangeReason } from "./RevisionAnswers";
import { revisitWhen } from "./revision";
import { TrailStop } from "./Trail";

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function GoalSection({ repository, refresh }: { repository: PreparationRepository; refresh: number }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(
      repository,
      async (repo) => {
         const [profile, goals] = await Promise.all([repo.readProfile(), repo.readGoalProgress()]);
         return { profile, goals };
      },
      attempt + refresh,
      true
   );
   return (
      <section aria-labelledby="today-goals-section" className="mt-6">
         <h2 id="today-goals-section" className="sr-only">
            Goal
         </h2>
         {state.kind === "loading" ? (
            <p role="status" className="mt-4 text-body text-muted-foreground">
               Reading your goal…
            </p>
         ) : null}
         {state.kind === "failed" ? <SectionFailed label="Your goal" onRetry={retry} /> : null}
         {state.kind === "unauthenticated" ? <SignInState path="/progress/today" holds="Your goal is part of your preparation." /> : null}
         {state.kind === "ready" ? <GoalPanel profile={state.value.profile} goals={state.value.goals} repository={repository} onRefresh={retry} /> : null}
      </section>
   );
}

function EmptyTodayStop() {
   const topic = topicPresentation(null);
   return (
      <ul className="m-0 mt-3 list-none p-0">
         <TrailStop index={0} count={1} topic={topic} title="Nothing for today" label="The next revisit will appear here when it is due" expanded={false} iconOverride={<Check size={25} strokeWidth={1.9} aria-hidden="true" />} />
      </ul>
   );
}

function TodayRevisionStop({
   entry,
   mistake,
   timezone,
   index,
   count,
   ahead,
   repository,
   expanded,
   onToggle,
   onChanged,
   onRevision,
   revisionReset,
}: {
   entry: RevisionScheduleEntry;
   mistake: PrepMistake | undefined;
   timezone: string | null;
   index: number;
   count: number;
   ahead: boolean;
   repository: PreparationRepository;
   expanded: boolean;
   onToggle: () => void;
   onChanged: () => void;
   onRevision: (mistakeId: string, reason?: RevisionChangeReason, message?: string) => void;
   revisionReset: number;
}) {
   const [editing, setEditing] = useState(false);
   const editButtonRef = useRef<HTMLButtonElement>(null);
   const restoreFocus = useRef(false);

   useEffect(() => {
      if (!editing && restoreFocus.current) {
         restoreFocus.current = false;
         editButtonRef.current?.focus();
      }
   }, [editing]);

   function closeEdit(saved: boolean, refresh = false) {
      restoreFocus.current = true;
      setEditing(false);
      if (saved || refresh) onChanged();
   }

   return (
      <TrailStop
         index={index}
         count={count}
         topic={topicPresentation(entry.topic_keys[0])}
         title={entry.title}
         label={revisitWhen(entry.due_at, timezone)}
         expanded={expanded}
         dotted={ahead}
         onToggle={onToggle}
      >
         {mistake ? (
            <div hidden={editing}>
               <RevisionAnswers key={revisionReset} entry={entry} detail={mistake.detail} timezone={timezone} repository={repository} onCompleted={(reason, message) => onRevision(entry.mistake_id, reason, message)} onEdit={() => setEditing(true)} editButtonRef={editButtonRef} />
            </div>
         ) : (
            <RevisionAnswers key={revisionReset} entry={entry} detail="" timezone={timezone} repository={repository} onCompleted={(reason, message) => onRevision(entry.mistake_id, reason, message)} editButtonRef={editButtonRef} />
         )}
         {editing && mistake ? <MistakeEditForm mistake={mistake} repository={repository} onCancel={(conflicted) => closeEdit(false, conflicted)} onDone={() => closeEdit(true)} /> : null}
      </TrailStop>
   );
}

function RevisionSection({ repository, refresh, onChanged }: { repository: PreparationRepository; refresh: number; onChanged: () => void }) {
   const [attempt, retry] = useRetry();
   const [notice, setNotice] = useState<string | null>(null);
   const [completionResets, setCompletionResets] = useState<Record<string, number>>({});
   const schedule = usePreparationRead(repository, (repo) => repo.readRevisionSchedule(), attempt + refresh, true);
   const mistakes = usePreparationRead(repository, (repo) => readAllMistakes(repo, "active"), attempt + refresh, true);
   const profile = usePreparationRead(repository, (repo) => repo.readProfile(), attempt + refresh, true);
   const [open, setOpen] = useState<string | null>(null);
   const comeBackHeading = useRef<HTMLHeadingElement>(null);
   const focusAfterRead = useRef(false);
   useEffect(() => {
      if (schedule.kind === "ready" && focusAfterRead.current) {
         focusAfterRead.current = false;
         comeBackHeading.current?.focus();
      }
   }, [schedule]);

   function revisionChanged(mistakeId: string, reason?: RevisionChangeReason, message?: string) {
      if (reason === "conflict") {
         setNotice(message ?? "Not saved — the mistake changed elsewhere. The schedule has been read again.");
      } else {
         setOpen(null);
         focusAfterRead.current = true;
         setNotice(message ?? null);
         setCompletionResets((current) => ({ ...current, [mistakeId]: (current[mistakeId] ?? 0) + 1 }));
      }
      onChanged();
   }
   if (schedule.kind === "loading") {
      return (
         <p role="status" className="mt-8 text-body text-muted-foreground">
            Reading your revisions…
         </p>
      );
   }
   if (schedule.kind === "failed") return <div className="mt-8"><SectionFailed label="Your revision schedule" onRetry={retry} /></div>;
   if (schedule.kind === "unauthenticated") return <SignInState path="/progress/today" holds="Your revision schedule is part of your preparation." />;

   const now = new Date();
   const byId = new Map((mistakes.kind === "ready" ? mistakes.value : []).map((mistake) => [mistake.id, mistake]));
   const entries = schedule.value.items;
   const due = entries.filter((entry) => Date.parse(entry.due_at) <= now.getTime());
   const later = entries.filter((entry) => Date.parse(entry.due_at) > now.getTime()).slice(0, 3);
   const timezone = profile.kind === "ready" ? profile.value.timezone : null;
   const stop = (entry: RevisionScheduleEntry, index: number, count: number, ahead: boolean) => {
      const expanded = open === entry.mistake_id;
      return (
         <TodayRevisionStop
            key={entry.mistake_id}
            entry={entry}
            mistake={byId.get(entry.mistake_id)}
            timezone={timezone}
            index={index}
            count={count}
            ahead={ahead}
            repository={repository}
            expanded={expanded}
            onToggle={() => setOpen(expanded ? null : entry.mistake_id)}
            onChanged={onChanged}
            onRevision={revisionChanged}
            revisionReset={completionResets[entry.mistake_id] ?? 0}
         />
      );
   };

   return (
      <div className="mt-4 grid gap-x-9 lg:grid-cols-[1.35fr_1fr]">
         <section aria-labelledby="come-back-heading">
            <h2 ref={comeBackHeading} tabIndex={-1} id="come-back-heading" className="m-0 mt-5 rounded-sm pl-[74px] focus:outline-2 focus:outline-ring font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold sm:pl-[86px]">
               Come back to
            </h2>
            {notice ? (
               <p role="status" className="m-0 mt-2 pl-[74px] text-supporting font-semibold text-[var(--primary-text)] sm:pl-[86px]">
                  {notice}
               </p>
            ) : null}
            {due.length ? <ul className="m-0 mt-2 list-none p-0">{due.map((entry, index) => stop(entry, index, due.length, false))}</ul> : <EmptyTodayStop />}
         </section>
         {later.length ? (
            <section aria-labelledby="further-on-heading">
               <h2 id="further-on-heading" className="m-0 mt-5 pl-[74px] font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold sm:pl-[86px]">
                  Further on
               </h2>
               <ul className="m-0 mt-2 list-none p-0">{later.map((entry, index) => stop(entry, index, later.length, true))}</ul>
            </section>
         ) : null}
         <div className="pl-[74px] sm:pl-[86px] lg:col-span-2">
            <Link href="/progress/mistakes" prefetch={false} className="inline-flex min-h-11 items-center text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
               All mistakes
            </Link>
         </div>
      </div>
   );
}

/** The approved A “trail” Today screen: goal stones, then due and future revision stops. */
export function TodayPreparation({ repository: injected }: { repository?: PreparationRepository }) {
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const [refresh, setRefresh] = useState(0);
   const refreshAll = () => setRefresh((value) => value + 1);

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
            <SignInState path="/progress/today" holds="Today holds your completion goal and the mistakes coming back for revision." />
         </Shell>
      );
   }

   return (
      <Shell>
         <GoalSection repository={repository} refresh={refresh} />
         <RevisionSection repository={repository} refresh={refresh} onChanged={refreshAll} />
      </Shell>
   );
}

function Shell({ children }: { children: React.ReactNode }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-8 md:py-12">
            <div className="mx-auto max-w-4xl">
               <header>
                  <h1 className="m-0 mt-2.5 font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-title text-balance">Today</h1>
                  <p className="mt-2 mb-0 text-body text-muted-foreground">Your completion goal and the mistakes coming back, placed on one line.</p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}
