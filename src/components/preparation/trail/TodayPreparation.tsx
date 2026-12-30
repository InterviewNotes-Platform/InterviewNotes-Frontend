"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { Check } from "lucide-react";
import { PageContainer } from "@/components/layout/PageContainer";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { SectionFailed, SignInState, usePreparationRead, useSignin } from "@/components/preparation/reads";
import { preparationRepository } from "@/lib/preparation/client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { PrepMistake, RevisionScheduleEntry } from "@/lib/preparation/types";
import { GoalPanel } from "./GoalPanel";
import { topicPresentation } from "./presentation";
import { RevisionAnswers } from "./RevisionAnswers";
import { revisitWhen } from "./revision";
import { TrailStop } from "./Trail";

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

async function readActiveMistakes(repository: PreparationRepository): Promise<PrepMistake[]> {
   const items: PrepMistake[] = [];
   let offset = 0;
   for (;;) {
      const page = await repository.listMistakes({ status: "active", limit: 100, offset });
      items.push(...page.items);
      offset += page.items.length;
      if (offset >= page.total || page.items.length === 0) return items;
   }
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

function RevisionSection({ repository, refresh, onChanged }: { repository: PreparationRepository; refresh: number; onChanged: () => void }) {
   const [attempt, retry] = useRetry();
   const [notice, setNotice] = useState<string | null>(null);
   const [completionResets, setCompletionResets] = useState<Record<string, number>>({});
   const schedule = usePreparationRead(repository, (repo) => repo.readRevisionSchedule(), attempt + refresh, true);
   const mistakes = usePreparationRead(repository, readActiveMistakes, attempt + refresh, true);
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

   function revisionChanged(mistakeId: string, reason?: "success" | "conflict", message?: string) {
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
   const detail = new Map((mistakes.kind === "ready" ? mistakes.value : []).map((mistake) => [mistake.id, mistake.detail]));
   const entries = schedule.value.items;
   const due = entries.filter((entry) => Date.parse(entry.due_at) <= now.getTime());
   const later = entries.filter((entry) => Date.parse(entry.due_at) > now.getTime()).slice(0, 3);
   const timezone = profile.kind === "ready" ? profile.value.timezone : null;
   const stop = (entry: RevisionScheduleEntry, index: number, count: number, ahead: boolean) => {
      const topic = topicPresentation(entry.topic_keys[0]);
      const expanded = open === entry.mistake_id;
      return (
         <TrailStop
            key={entry.mistake_id}
            index={index}
            count={count}
            topic={topic}
            title={entry.title}
            label={revisitWhen(entry.due_at, timezone, now)}
            expanded={expanded}
            dotted={ahead}
            onToggle={() => setOpen(expanded ? null : entry.mistake_id)}
         >
            <RevisionAnswers key={`${entry.mistake_id}:${completionResets[entry.mistake_id] ?? 0}`} entry={entry} detail={detail.get(entry.mistake_id) ?? ""} timezone={timezone} repository={repository} onCompleted={(reason, message) => revisionChanged(entry.mistake_id, reason, message)} />
         </TrailStop>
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
