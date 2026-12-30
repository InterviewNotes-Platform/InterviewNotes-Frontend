"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { preparationResourceHref } from "@/lib/preparation/href";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { newPreparationWriteKey, PreparationReadError } from "@/lib/preparation/real-client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { PrepMistake, RevisionOutcome, RevisionScheduleEntry, RevisionScheduleList } from "@/lib/preparation/types";
import { dateInTimezone, todayInTimezone } from "@/lib/preparation/dates";
import { usePaginatedRead, usePreparationRead, useSignin, ListFooter, SectionFailed, SignInState } from "./reads";

/**
 * The mistake notebook at `/progress/mistakes` (design ruling 8104874391): the owner's own recorded mistakes
 * with their deterministic revision schedule. The writes stay inside the approved v1 contract: manual mistakes,
 * active/resolved state, and revision outcomes with optional 1–5 confidence. Nothing here is a judgment of
 * the person: a mistake is a note to revisit, the schedule is spacing, and resolving one cancels its future
 * entries while the history stays exportable.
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

function writeError(error: unknown, noun: string): string {
   if (error instanceof PreparationReadError && error.conflict) return `This ${noun} changed somewhere else. Read it again before trying once more.`;
   return `The ${noun} could not be saved. Your entries are still here; try again.`;
}

function MistakeRow({ mistake, timezone, repository, onChanged }: { mistake: PrepMistake; timezone: string | null; repository: PreparationRepository; onChanged: () => void }) {
   const href = mistake.resource ? preparationResourceHref(mistake.resource) : null;
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const nextStatus = mistake.status === "active" ? "resolved" : "active";

   async function changeStatus() {
      setBusy(true);
      setError(null);
      try {
         await repository.patchMistake(mistake.id, { status: nextStatus, version: mistake.version });
         onChanged();
      } catch (write) {
         if (write instanceof PreparationReadError && write.conflict) onChanged();
         setError(writeError(write, "mistake"));
      } finally {
         setBusy(false);
      }
   }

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
         <div className="mt-3">
            <button
               type="button"
               disabled={busy}
               onClick={() => void changeStatus()}
               className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/60 disabled:opacity-60"
            >
               {busy ? "Saving…" : nextStatus === "resolved" ? "Mark resolved" : "Make active again"}
            </button>
         </div>
         {error ? (
            <p role="alert" className="m-0 mt-2 text-sm text-destructive">
               {error}
            </p>
         ) : null}
      </li>
   );
}

function MistakeSection({
   title,
   status,
   emptyText,
   repository,
   timezone,
   refresh,
   onChanged,
}: {
   title: string;
   status: "active" | "resolved";
   emptyText: string;
   repository: PreparationRepository;
   timezone: string | null;
   refresh: number;
   onChanged: () => void;
}) {
   const [attempt, retry] = useRetry();
   const [state, showMore] = usePaginatedRead(repository, (repo, offset) => repo.listMistakes({ status, offset }), attempt + refresh);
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
                        <MistakeRow key={mistake.id} mistake={mistake} timezone={timezone} repository={repository} onChanged={onChanged} />
                     ))}
                  </ul>
               )}
               <ListFooter shown={state.items.length} total={state.total} more={state.more} onShowMore={showMore} />
            </>
         ) : null}
      </section>
   );
}

function RecordMistake({ repository, onRefresh }: { repository: PreparationRepository; onRefresh: () => void }) {
   const [open, setOpen] = useState(false);
   const [title, setTitle] = useState("");
   const [detail, setDetail] = useState("");
   const [topics, setTopics] = useState("");
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const keyRef = useRef<string | null>(null);
   const triggerRef = useRef<HTMLButtonElement>(null);
   const titleInputRef = useRef<HTMLInputElement>(null);
   const wasOpenRef = useRef(false);

   useEffect(() => {
      if (open) {
         titleInputRef.current?.focus();
         wasOpenRef.current = true;
      } else if (wasOpenRef.current) {
         triggerRef.current?.focus();
         wasOpenRef.current = false;
      }
   }, [open]);

   function openForm() {
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("mc");
      setError(null);
      setOpen(true);
   }

   async function save() {
      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
         setError("Give the mistake a short title.");
         return;
      }
      const topicKeys = [...new Set(topics.split(",").map((topic) => topic.trim().toLowerCase()).filter(Boolean))];
      if (topicKeys.length > 20) {
         setError("Use at most 20 topics.");
         return;
      }
      if (topicKeys.some((topic) => topic.length > 60)) {
         setError("Each topic must be at most 60 characters.");
         return;
      }
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("mc");
      setBusy(true);
      setError(null);
      try {
         await repository.createMistake(
            { title: trimmedTitle, detail: detail.trim(), topic_keys: topicKeys, source_kind: "manual", status: "active" },
            { idempotencyKey: keyRef.current }
         );
         keyRef.current = null;
         setTitle("");
         setDetail("");
         setTopics("");
         setOpen(false);
         onRefresh();
      } catch (write) {
         if (write instanceof PreparationReadError && write.conflict) {
            onRefresh();
            keyRef.current = null;
            setError(write.code === "idempotency_conflict" ? "The earlier mistake may already be saved. The page has been read again; check it before trying once more." : writeError(write, "mistake"));
         } else {
            setError(writeError(write, "mistake"));
         }
      } finally {
         setBusy(false);
      }
   }

   if (!open) {
      return (
         <button type="button" ref={triggerRef} onClick={openForm} className="mt-6 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground transition-colors hover:bg-accent/60">
            Record a mistake
         </button>
      );
   }

   return (
      <form
         className="mt-6 rounded-2xl border border-border/60 bg-background p-5"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
      >
         <p className="m-0 text-sm font-medium text-foreground">Record a mistake</p>
         <p className="m-0 mt-1 text-supporting text-muted-foreground">A mistake is a note to revisit, not a judgment of you.</p>
         <div className="mt-4 space-y-4">
            <label className="block text-sm text-foreground">
               Title
               <input
                  ref={titleInputRef}
                  value={title}
                  maxLength={200}
                  onChange={(event) => setTitle(event.target.value)}
                  className="mt-1.5 h-11 w-full rounded-md border border-input bg-transparent px-3 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
               />
            </label>
            <label className="block text-sm text-foreground">
               Detail <span className="text-muted-foreground">(optional)</span>
               <textarea
                  value={detail}
                  maxLength={20000}
                  rows={3}
                  onChange={(event) => setDetail(event.target.value)}
                  className="mt-1.5 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
               />
            </label>
            <label className="block text-sm text-foreground">
               Topics <span className="text-muted-foreground">(optional, separated by commas)</span>
               <input
                  value={topics}
                  onChange={(event) => setTopics(event.target.value)}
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
               {busy ? "Saving…" : "Save mistake"}
            </button>
            <button type="button" disabled={busy} onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-medium text-foreground disabled:opacity-60">
               Cancel
            </button>
         </div>
      </form>
   );
}

function ScheduleSection({ repository, timezone, refresh, onCompleted }: { repository: PreparationRepository; timezone: string | null; refresh: number; onCompleted: () => void }) {
   const [attempt, retry] = useRetry();
   const state = usePreparationRead(repository, (repo) => repo.readRevisionSchedule(), attempt + refresh, true);
   if (state.kind === "failed") return <SectionFailed label="Your revision schedule" onRetry={retry} />;
   if (state.kind !== "ready" || state.value.items.length === 0) return null;
   return <ScheduleList schedule={state.value} timezone={timezone} repository={repository} onCompleted={onCompleted} />;
}

function RevisionActions({ entry, repository, onCompleted }: { entry: RevisionScheduleEntry; repository: PreparationRepository; onCompleted: () => void }) {
   const [confidence, setConfidence] = useState("");
   const [busy, setBusy] = useState<RevisionOutcome | null>(null);
   const [completed, setCompleted] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const keyRef = useRef<string | null>(null);

   async function complete(outcome: RevisionOutcome) {
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("rc");
      setBusy(outcome);
      setError(null);
      try {
         await repository.completeRevision(
            entry.mistake_id,
            { outcome, ...(confidence === "" ? {} : { confidence: Number(confidence) }) },
            { idempotencyKey: keyRef.current }
         );
         keyRef.current = null;
         setCompleted(true);
         onCompleted();
      } catch (write) {
         if (write instanceof PreparationReadError && write.conflict) {
            onCompleted();
            keyRef.current = null;
            setError(write.code === "idempotency_conflict" ? "The earlier revision may already be saved. The schedule has been read again; check it before trying once more." : writeError(write, "revision"));
         } else {
            setError("The revision could not be confirmed. Trying again repeats the same write key, so it will not become a second completion.");
         }
      } finally {
         setBusy(null);
      }
   }

   return (
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
         <label className="inline-flex min-h-11 items-center gap-2 text-supporting text-muted-foreground">
            Confidence (1–5, optional)
            <select
               value={confidence}
               disabled={busy !== null || completed}
               onChange={(event) => setConfidence(event.target.value)}
               className="h-11 rounded-md border border-input bg-transparent px-2 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:opacity-60"
            >
               <option value="">Not recorded</option>
               <option value="1">1</option>
               <option value="2">2</option>
               <option value="3">3</option>
               <option value="4">4</option>
               <option value="5">5</option>
            </select>
         </label>
         <button
            type="button"
            disabled={busy !== null || completed}
            aria-label={`Mark ${entry.title} revision as remembered`}
            onClick={() => void complete("successful")}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent/60 disabled:opacity-60"
         >
            {busy === "successful" ? "Saving…" : "I remembered it"}
         </button>
         <button
            type="button"
            disabled={busy !== null || completed}
            aria-label={`Mark ${entry.title} revision as still difficult`}
            onClick={() => void complete("unsuccessful")}
            className="inline-flex min-h-11 items-center rounded-full border border-border px-3 text-sm font-medium text-foreground transition-colors hover:bg-accent/60 disabled:opacity-60"
         >
            {busy === "unsuccessful" ? "Saving…" : "Still difficult"}
         </button>
         {error ? (
            <p role="alert" className="m-0 w-full text-sm text-destructive">
               {error}
            </p>
         ) : null}
      </div>
   );
}

function ScheduleList({ schedule, timezone, repository, onCompleted }: { schedule: RevisionScheduleList; timezone: string | null; repository: PreparationRepository; onCompleted: () => void }) {
   // Lateness compares in the profile's timezone where the answer carries one (integrator review 8104847773);
   // without one the UTC comparison is the honest fallback.
   const today = todayInTimezone(timezone);
   return (
      <section aria-labelledby="revision-schedule" className="rounded-lg border border-border bg-card p-5">
         <h2 id="revision-schedule" className="m-0 text-lg font-semibold text-foreground">
            Revision schedule
         </h2>
         <ul className="mt-3 list-none space-y-4 p-0">
            {schedule.items.map((entry) => (
               <li key={entry.mistake_id} className="text-sm">
                  <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                     <span className="text-foreground">{entry.title}</span>
                     <span className="text-supporting text-muted-foreground">
                        {dateInTimezone(entry.due_at, timezone) < today ? "Overdue · " : ""}due {dateInTimezone(entry.due_at, timezone)}
                     </span>
                  </div>
                  <RevisionActions key={`${entry.mistake_id}:${entry.version}:${entry.due_at}`} entry={entry} repository={repository} onCompleted={onCompleted} />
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
   const [refresh, setRefresh] = useState(0);
   const refreshAll = () => setRefresh((value) => value + 1);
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
         <ScheduleSection repository={repository} timezone={timezone} refresh={refresh} onCompleted={refreshAll} />
         <RecordMistake repository={repository} onRefresh={refreshAll} />
         <MistakeSection title="Active" status="active" emptyText="No mistakes recorded." repository={repository} timezone={timezone} refresh={refresh} onChanged={refreshAll} />
         <MistakeSection title="Resolved" status="resolved" emptyText="Nothing resolved yet — resolved mistakes stay here as exportable history." repository={repository} timezone={timezone} refresh={refresh} onChanged={refreshAll} />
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
