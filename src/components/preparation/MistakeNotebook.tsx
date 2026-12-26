"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { preparationResourceHref } from "@/lib/preparation/href";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { MistakeList, PrepMistake, RevisionScheduleList } from "@/lib/preparation/types";

/**
 * The mistake notebook (specs#494 §8): the owner's own recorded mistakes with their deterministic revision
 * schedule. Read-only in this slice — recording and revision completions arrive with their own slices.
 * Nothing here is a judgment of the person: a mistake is a note to revisit, the schedule is spacing, and
 * resolving or deleting one cancels its future entries while the history stays exportable.
 */

type Reads = { active: MistakeList; resolved: MistakeList; schedule: RevisionScheduleList };
type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; reads: Reads };

const SOURCE_TEXT: Record<PrepMistake["source_kind"], string> = {
   manual: "Noted by you",
   quiz_attempt: "From a quiz attempt",
   practice_attempt: "From a practice attempt",
   external_coding_problem: "From external practice",
   mock_session: "From a mock interview",
   other: "Noted by you",
};

function dueText(iso: string | null): string {
   if (!iso) return "No revision scheduled";
   const date = iso.slice(0, 10);
   return `Next revision ${date}`;
}

function MistakeRow({ mistake }: { mistake: PrepMistake }) {
   const href = mistake.resource ? preparationResourceHref(mistake.resource) : null;
   return (
      <li className="border-t border-border py-4 first:border-t-0 first:pt-0">
         <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <p className="m-0 text-body font-medium text-foreground">{mistake.title}</p>
            <p className="m-0 text-supporting text-muted-foreground">{SOURCE_TEXT[mistake.source_kind]}</p>
         </div>
         {mistake.detail ? <p className="mt-1.5 mb-0 text-sm text-pretty text-muted-foreground line-clamp-2">{mistake.detail}</p> : null}
         <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-supporting text-muted-foreground">
            {mistake.status === "active" ? <span>{dueText(mistake.next_revision_due_at)}</span> : <span>Resolved</span>}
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

function MistakeSection({ title, list, emptyText }: { title: string; list: MistakeList; emptyText: string }) {
   return (
      <section aria-labelledby={`mistakes-${title.toLowerCase()}`} className="mt-10">
         <h2 id={`mistakes-${title.toLowerCase()}`} className="m-0 text-lg font-semibold text-foreground">
            {title} <span className="text-sm font-normal text-muted-foreground">({list.total})</span>
         </h2>
         {list.items.length === 0 ? (
            <p className="mt-3 text-body text-muted-foreground">{emptyText}</p>
         ) : (
            <ul className="mt-4 list-none p-0">
               {list.items.map((mistake) => (
                  <MistakeRow key={mistake.id} mistake={mistake} />
               ))}
            </ul>
         )}
      </section>
   );
}

export function MistakeNotebook({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (!repository) return;
      let current = true;
      Promise.all([repository.listMistakes({ status: "active" }), repository.listMistakes({ status: "resolved" }), repository.readRevisionSchedule()]).then(
         ([active, resolved, schedule]) => current && setState({ kind: "ready", reads: { active, resolved, schedule } }),
         () => current && setState({ kind: "failed" })
      );
      return () => {
         current = false;
      };
   }, [repository, attempt]);

   if (!repository) return <PreparationUnavailable />;

   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-8 md:mb-10">
                  <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">
                     <Link href="/prep" prefetch={false} className="underline-offset-4 hover:underline">
                        Preparation
                     </Link>
                  </p>
                  <h1 className="m-0 mt-2.5 text-title text-balance">Mistake notebook.</h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                     Mistakes you chose to record, with revisions spaced out over days. Revising is remembering, not a judgment.
                  </p>
               </header>
               {state.kind === "loading" ? (
                  <p role="status" className="text-body text-muted-foreground">
                     Reading your notebook…
                  </p>
               ) : null}
               {state.kind === "failed" ? (
                  <div role="status" className="text-body text-muted-foreground">
                     <p>Your notebook could not be read just now.</p>
                     <button type="button" onClick={() => {
                           setState({ kind: "loading" });
                           setAttempt((n) => n + 1);
                        }} className="mt-2 underline underline-offset-4 hover:text-foreground">
                        Try again
                     </button>
                  </div>
               ) : null}
               {state.kind === "ready" ? (
                  <>
                     {state.reads.schedule.items.length > 0 ? (
                        <section aria-labelledby="revision-schedule" className="rounded-lg border border-border bg-card p-5">
                           <h2 id="revision-schedule" className="m-0 text-lg font-semibold text-foreground">
                              Revision schedule
                           </h2>
                           <ul className="mt-3 list-none space-y-2 p-0">
                              {state.reads.schedule.items.map((entry) => (
                                 <li key={`${entry.mistake_id}-${entry.due_at}`} className="flex flex-wrap items-baseline justify-between gap-x-4 text-sm">
                                    <span className="text-foreground">{entry.title}</span>
                                    <span className="text-supporting text-muted-foreground">
                                       {entry.due_at.slice(0, 10) < new Date().toISOString().slice(0, 10) ? "Overdue · " : ""}due {entry.due_at.slice(0, 10)}
                                    </span>
                                 </li>
                              ))}
                           </ul>
                        </section>
                     ) : null}
                     <MistakeSection title="Active" list={state.reads.active} emptyText="No active mistakes. When you record one, its revision schedule appears here." />
                     <MistakeSection title="Resolved" list={state.reads.resolved} emptyText="Nothing resolved yet — resolved mistakes stay here as exportable history." />
                  </>
               ) : null}
            </div>
         </PageContainer>
      </div>
   );
}
