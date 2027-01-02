"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useOwnerId, useSignin } from "@/components/preparation/reads";
import { dsaRepository } from "@/lib/preparation/dsa";
import type { DsaRepository } from "@/lib/preparation/dsa-repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { newSolutionDraftPayload, SOLUTION_DRAFT_SCHEMA, solutionDraftFingerprint, solutionDraftKey, solutionDraftPayload } from "@/lib/preparation/solution-drafts";
import type { DsaMode, DsaQuestionRead } from "@/lib/preparation/dsa-types";

/*
 * The one-question page — the approved side-by-side layout (design-proposals/dsa-screens, owner pick
 * B): what-to-do on top, the learner's work left, help right, phone two tabs. Every gate is the
 * contract's: hints serve in ladder order one at a time and only once opened, the solution is
 * offered after the last hint with one question first or after the learner's own Solved, the pattern
 * is free on learning reads and behind the guidance confirm in interview mode, and help stays open
 * across attempts of the same run. What the page never claims: that the help counted for or against
 * anything — that judgment lives in the learner's revision schedule, not in these words.
 */

type LoadState = "loading" | "ready" | "unavailable" | "signed-out" | "not-found";

const LANGUAGES = ["python", "java", "javascript", "typescript", "go", "cpp", "csharp"];

const MODE_KEY = "in-dsa-mode";

function readStored(key: string): string | null {
   try {
      return localStorage.getItem(key);
   } catch {
      return null;
   }
}

function removeStored(key: string): void {
   try {
      localStorage.removeItem(key);
   } catch {
      // storage unavailable: nothing to clean
   }
}

/* The device copies the pre-server-draft composer wrote. They are migrated up once — never left behind. */
const legacyDraftKey = (ownerId: string, questionId: string) => `in-dsa-draft:${ownerId}:${questionId}`;
const legacyLanguageKey = (ownerId: string, questionId: string) => `in-dsa-language:${ownerId}:${questionId}`;

export function DsaQuestionPage({
   questionId,
   repository: injected,
   ownerId: injectedOwner,
   preparation: injectedPreparation,
}: {
   questionId: string;
   repository?: DsaRepository;
   ownerId?: string;
   preparation?: PreparationRepository | null;
}) {
   const sessionOwner = useOwnerId();
   const ownerId = injectedOwner ?? sessionOwner;
   // The live owner as of the latest committed render: an unmounting composer compares the owner it
   // mounted with against this before its flush, so one account's unsaved words can never land under
   // another account (the shared client authenticates each request with whatever session is current).
   const liveOwnerRef = useRef<string | null>(ownerId);
   liveOwnerRef.current = ownerId; // eslint-disable-line react-hooks/refs -- commit-order accuracy matters more than purity here: the ref must already hold the new owner when the old composer's unmount cleanup runs in the same commit
   const signin = useSignin();
   const [load, setLoad] = useState<LoadState>("loading");
   const [read, setRead] = useState<DsaQuestionRead | null>(null);
   const readRef = useRef<DsaQuestionRead | null>(null);
   useEffect(() => {
      readRef.current = read;
   }, [read]);
   const [mode, setMode] = useState<DsaMode>("learning");
   const [helpHidden, setHelpHidden] = useState(false);
   const [choiceRequired, setChoiceRequired] = useState<{ row_id: string; url: string; title: string | null; status: string; created_at: string }[] | null>(null);
   const [error, setError] = useState<string | null>(null);
   const [mobileTab, setMobileTab] = useState<"work" | "help">("work");

   const repository = useCallback(() => injected ?? dsaRepository(), [injected]);

   useEffect(() => {
      const stored = readStored(MODE_KEY);
      if (stored === "interview" || stored === "learning") setMode(stored); // eslint-disable-line react-hooks/set-state-in-effect -- one-shot adoption of the stored choice after hydration
   }, []);

   const refresh = useCallback(() => {
      const repo = repository();
      if (!repo || signin !== "signed-in") {
         // `checking` settles asynchronously into one of the real states; it is never a failure.
         if (signin === "checking") return;
         setLoad(signin === "signed-out" ? "signed-out" : "unavailable");
         return;
      }
      // A write re-reads through this same path: the current read stays on screen while the new
      // one lands, so an open hint never drops the timer, the attempt or the scroll (integrator
      // review 8262597162 point 1). Only the first read blanks into loading.
      if (!readRef.current) setLoad("loading");
      repo.readQuestion(questionId, mode).then(
         (answer) => {
            setRead(answer);
            setChoiceRequired(null);
            setLoad("ready");
         },
         (failure: { status?: number | null }) => {
            setLoad(failure?.status === 404 ? "not-found" : "unavailable");
         }
      );
   }, [repository, questionId, mode, signin]);

   // eslint-disable-next-line react-hooks/set-state-in-effect -- the loading state is the read's own lifecycle, exactly the preparation read hook's shape
   useEffect(refresh, [refresh]);

   /* Curriculum amendment rule 3: opening a canonical question records a resource view of kind
      external_coding_problem against the tracker row — the row is what the learner returns to — with the
      question's title as the display label. Once per row per open; a refresh never doubles it, and a
      failed record never reaches the page — the rejection is swallowed here by design. */
   const preparation = injectedPreparation !== undefined ? injectedPreparation : preparationRepository();
   const recordedViews = useRef(new Set<string>());
   useEffect(() => {
      const row = read?.row;
      if (!preparation || !row || recordedViews.current.has(row.id)) return;
      recordedViews.current.add(row.id);
      preparation
         .recordResourceView({
            resource: { kind: "external_coding_problem", id: row.id, schema_version: "in.prep-resource/1" },
            surface: "dsa-question",
            display_label: read?.question.title ?? null,
         })
         .catch(() => {});
   }, [preparation, read]);

   if (signin === "signed-out" || load === "signed-out") {
      return (
         <div className="mx-auto max-w-2xl">
            <h1 className="text-2xl font-semibold">DSA practice</h1>
            <p className="mt-4 text-muted-foreground">
               Your practice is private to you.{" "}
               <Link href={`/login?redirect=${encodeURIComponent(`/prepare/dsa/questions/${questionId}`)}`} className="underline underline-offset-4">
                  Sign in
               </Link>{" "}
               to see it.
            </p>
         </div>
      );
   }

   if (load === "loading") {
      return <p className="text-muted-foreground">Loading the question…</p>;
   }

   if (load === "unavailable") {
      return (
         <div className="mx-auto max-w-2xl">
            <p className="text-muted-foreground">The question is not available right now. Nothing is lost — try again in a moment.</p>
            <button type="button" onClick={refresh} className="mt-4 min-h-11 rounded-md border border-border px-4">
               Try again
            </button>
         </div>
      );
   }

   if (load === "not-found" || !read) {
      return (
         <div className="mx-auto max-w-2xl">
            <p className="text-muted-foreground">This question is not part of the practice bank. It may belong to a newer curriculum than this build carries.</p>
            <Link href="/prepare/dsa" className="mt-4 inline-block underline underline-offset-4">
               Back to practice home
            </Link>
         </div>
      );
   }

   const start = (decision?: "fresh" | "link", rowId?: string) => {
      const repo = repository();
      if (!repo) return;
      setError(null);
      repo.startQuestion(questionId, decision ? { decision, rowId } : undefined).then(
         (answer) => {
            if (answer.outcome === "choice_required") {
               setChoiceRequired(answer.candidates);
               return;
            }
            refresh();
         },
         () => setError("The start did not save. Nothing changed — try again.")
      );
   };

   if (!read.row) {
      return (
         <div className="mx-auto max-w-2xl">
            <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
               <Link href="/prepare/dsa" className="underline-offset-4 hover:underline">
                  DSA practice
               </Link>
            </nav>
            <h1 className="mt-2 text-2xl font-semibold">{read.question.title}</h1>
            <p className="mt-1 text-sm text-muted-foreground">{read.question.difficulty}</p>
            {choiceRequired ? (
               <section aria-label="Existing rows" className="mt-6 rounded-lg border border-border p-5">
                  <h2 className="text-lg font-semibold">You have rows at this question&apos;s address</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                     One of them may already be this question under its own notes. Link it, or start fresh — linking cannot be undone.
                  </p>
                  <ul className="mt-3 divide-y divide-border">
                     {choiceRequired.map((candidate) => (
                        <li key={candidate.row_id} className="flex min-h-11 items-center justify-between gap-3">
                           <span className="text-sm">{candidate.title ?? candidate.url}</span>
                           <button type="button" onClick={() => start("link", candidate.row_id)} className="min-h-11 rounded-md border border-border px-3">
                              Link this row
                           </button>
                        </li>
                     ))}
                  </ul>
                  <button type="button" onClick={() => start("fresh")} className="mt-4 min-h-11 rounded-md border border-border px-4">
                     Start fresh instead
                  </button>
               </section>
            ) : (
               <section aria-label="Start" className="mt-6 rounded-lg border border-border p-5">
                  <h2 className="text-lg font-semibold">Start this question</h2>
                  <p className="mt-2 text-sm text-muted-foreground">
                     Starting opens your practice row: your own reports, your saved code and the help ladder, in that order. Nothing is graded; states are
                     your own reports.
                  </p>
                  <button
                     type="button"
                     onClick={() => start()}
                     className="mt-4 inline-flex min-h-11 items-center rounded-md bg-[var(--primary-text)] px-4 font-medium text-white"
                  >
                     Start question
                  </button>
                  {error ? <p role="alert" className="mt-2 text-sm text-destructive">{error}</p> : null}
               </section>
            )}
         </div>
      );
   }

   return (
      <StartedQuestion
         read={read}
         mode={mode}
         repository={repository()}
         preparation={preparation}
         ownerId={ownerId}
         liveOwnerRef={liveOwnerRef}
         helpHidden={helpHidden}
         onHelpHidden={setHelpHidden}
         mobileTab={mobileTab}
         onMobileTab={setMobileTab}
         onChanged={refresh}
      />
   );
}

function StartedQuestion({
   read,
   mode,
   repository,
   preparation,
   ownerId,
   liveOwnerRef,
   helpHidden,
   onHelpHidden,
   mobileTab,
   onMobileTab,
   onChanged,
}: {
   read: DsaQuestionRead;
   mode: DsaMode;
   repository: DsaRepository | null;
   preparation: PreparationRepository | null;
   ownerId: string | null;
   liveOwnerRef: { current: string | null };
   helpHidden: boolean;
   onHelpHidden: (hidden: boolean) => void;
   mobileTab: "work" | "help";
   onMobileTab: (tab: "work" | "help") => void;
   onChanged: () => void;
}) {
   const { question, content } = read;
   const strip = mode === "interview" ? content?.interview_practice_line : content?.task_facts;

   return (
      <div data-dsa-question="">
         <nav aria-label="Breadcrumb" className="text-sm text-muted-foreground">
            <Link href="/prepare/dsa" className="underline-offset-4 hover:underline">
               DSA practice
            </Link>
         </nav>
         <div className="mt-2 flex flex-wrap items-baseline gap-3">
            <h1 className="text-2xl font-semibold">{question.title}</h1>
            <span className="text-sm text-muted-foreground">{question.difficulty}</span>
            <a
               href={question.external_url}
               target="_blank"
               rel="noreferrer noopener"
               className="ml-auto inline-flex min-h-11 items-center rounded-md border border-border px-4 text-sm underline-offset-4 hover:bg-accent/60"
            >
               Solve on the practice site (opens in a new tab)
            </a>
         </div>
         {strip ? (
            <section aria-label="What to do now" className="mt-4 rounded-lg border border-border bg-accent/40 p-4">
               <p className="text-sm">{strip}</p>
            </section>
         ) : null}

         <ReportAndTime read={read} repository={repository} onChanged={onChanged} />

         <div className="mt-4 flex gap-2 md:hidden" role="tablist" aria-label="Work or help">
            {(["work", "help"] as const).map((tab) => (
               <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={mobileTab === tab}
                  onClick={() => onMobileTab(tab)}
                  className={`min-h-11 flex-1 rounded-md border border-border capitalize ${mobileTab === tab ? "bg-foreground text-background" : ""}`}
               >
                  {tab === "work" ? "Your work" : "Help"}
               </button>
            ))}
         </div>

         <div className="mt-6 grid gap-8 md:grid-cols-2">
            <div className={mobileTab === "help" ? "hidden md:block" : ""}>
               <YourWork key={ownerId ?? "signed-out"} read={read} repository={repository} preparation={preparation} ownerId={ownerId} liveOwnerRef={liveOwnerRef} onChanged={onChanged} />
            </div>
            <div className={mobileTab === "work" ? "hidden md:block" : ""}>
               {helpHidden ? (
                  <button type="button" onClick={() => onHelpHidden(false)} className="min-h-11 rounded-md border border-border px-4">
                     Show help
                  </button>
               ) : (
                  <HelpPanel read={read} mode={mode} repository={repository} onChanged={onChanged} onHide={() => onHelpHidden(true)} />
               )}
            </div>
         </div>
         <p className="mt-8 text-sm text-muted-foreground">States are your own reports. We do not run your code.</p>
      </div>
   );
}

function ReportAndTime({ read, repository, onChanged }: { read: DsaQuestionRead; repository: DsaRepository | null; onChanged: () => void }) {
   const row = read.row!;
   const [confirming, setConfirming] = useState<null | "solved" | "needs_revision">(null);
   const [editingDue, setEditingDue] = useState(false);
   const [dueChoice, setDueChoice] = useState("");
   const [dueBounds, setDueBounds] = useState<{ min: string; max: string } | null>(null);
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [manualMinutes, setManualMinutes] = useState("");
   const timerRef = useRef<number | null>(null);
   const startedRef = useRef<number | null>(null);
   const [timerRunning, setTimerRunning] = useState(false);
   const [elapsed, setElapsed] = useState(0);

   const solved = row.status === "solved";
   const due = row.next_revision_due_at ? new Date(row.next_revision_due_at) : null;

   const patch = (body: Record<string, unknown>, done?: () => void) => {
      if (!repository) return;
      setBusy(true);
      setError(null);
      repository.patchRow(row.id, { ...body, version: row.version } as never).then(
         () => {
            setBusy(false);
            setConfirming(null);
            onChanged();
            done?.();
         },
         (failure: { conflict?: boolean }) => {
            setBusy(false);
            if (failure?.conflict) {
               setError("This page was behind — the row changed elsewhere. The newest state is loaded; try again.");
               onChanged();
            } else {
               setError("The report did not save. Nothing changed — try again.");
            }
         }
      );
   };

   const currentSeconds = row.practice_seconds_total ?? 0;

   const logTime = (seconds: number, done?: () => void) => {
      if (seconds <= 0) return;
      patch({ practice_seconds_total: currentSeconds + Math.round(seconds) }, done);
   };

   useEffect(() => {
      return () => {
         if (timerRef.current) window.clearInterval(timerRef.current);
      };
   }, []);

   return (
      <section aria-label="Your report" className="mt-4 rounded-lg border border-border p-4">
         <div className="flex flex-wrap items-center gap-2">
            <h2 className="sr-only">Your report</h2>
            <ReportButton
               active={solved}
               label="Solved"
               busy={busy}
               confirming={confirming === "solved"}
               confirmText="Mark it solved? This starts the revision schedule from what help you used."
               onClick={() => (confirming === "solved" ? patch({ status: "solved" }) : setConfirming("solved"))}
               onCancel={() => setConfirming(null)}
            />
            <ReportButton
               active={false}
               label="Needs revision"
               busy={busy}
               confirming={confirming === "needs_revision"}
               confirmText="Reset this question to practice again tomorrow? Your solve state stays."
               onClick={() => (confirming === "needs_revision" ? patch({ needs_revision: true }) : setConfirming("needs_revision"))}
               onCancel={() => setConfirming(null)}
            />
            {solved ? (
               <ReportButton active={false} label="Back to practicing" busy={busy} confirming={false} confirmText="" onClick={() => patch({ status: "active" })} onCancel={() => undefined} />
            ) : null}
            {due && !editingDue ? (
               <span className="ml-auto text-sm text-muted-foreground">
                  Revision due {due.toLocaleDateString("en-GB", { day: "numeric", month: "short" })}
                  {row.revision_step != null ? ` · step ${row.revision_step}` : ""}
                  {" · "}
                  <button
                     type="button"
                     disabled={busy || !repository}
                     className="min-h-11 underline underline-offset-4 disabled:opacity-50"
                     onClick={() => {
                        // The preselect is the local day the line shows — never the UTC day, which can be
                        // the day before or after it and would move the date on an unchanged save.
                        setDueChoice(`${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`);
                        // The input bounds are local days like the preselect, and stay inside the contract's
                        // window: the last selectable day's write is never later than now + 366 days.
                        const localDay = (day: Date) => `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, "0")}-${String(day.getDate()).padStart(2, "0")}`;
                        setDueBounds({ min: localDay(new Date()), max: localDay(new Date(Date.now() + 365 * 86_400_000)) });
                        setEditingDue(true);
                     }}
                  >
                     Change
                  </button>
               </span>
            ) : null}
            {editingDue ? (
               <span className="ml-auto inline-flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <label htmlFor="due-override">Revision due</label>
                  <input
                     id="due-override"
                     type="date"
                     value={dueChoice}
                     min={dueBounds?.min}
                     max={dueBounds?.max}
                     onChange={(event) => setDueChoice(event.target.value)}
                     className="min-h-11 rounded-md border border-border bg-background px-2 text-foreground"
                  />
                  <button
                     type="button"
                     disabled={busy || !dueChoice}
                     className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
                     onClick={() => {
                        // Local noon of the chosen day, so the line shows the chosen day in the learner's own
                        // timezone, west or east. Where that instant would fall before the server's today
                        // (the far east, where local noon of today is still yesterday in UTC), the write
                        // clamps forward to the UTC day start — still the same local day there.
                        let instant = new Date(`${dueChoice}T12:00:00`).getTime();
                        const utcTodayStart = new Date();
                        utcTodayStart.setUTCHours(0, 0, 0, 0);
                        if (instant < utcTodayStart.getTime()) instant = utcTodayStart.getTime();
                        // The step is never the override's business.
                        patch({ next_revision_due_at: new Date(instant).toISOString() }, () => setEditingDue(false));
                     }}
                  >
                     Set the date
                  </button>
                  <button type="button" disabled={busy} className="min-h-11 px-2 underline underline-offset-4 disabled:opacity-50" onClick={() => setEditingDue(false)}>
                     Cancel
                  </button>
               </span>
            ) : null}
         </div>
         {error ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
               {error}
            </p>
         ) : null}
         <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-border pt-3 text-sm">
            {!timerRunning ? (
               <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
                  onClick={() => {
                     startedRef.current = Date.now();
                     setTimerRunning(true);
                     timerRef.current = window.setInterval(() => setElapsed((Date.now() - (startedRef.current ?? Date.now())) / 1000), 1000);
                  }}
               >
                  Start timer
               </button>
            ) : (
               <>
                  <span aria-live="polite" className="tabular-nums">
                     {Math.floor(elapsed / 60)}:{String(Math.floor(elapsed % 60)).padStart(2, "0")}
                  </span>
                  <button
                     type="button"
                     disabled={busy}
                     className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
                     onClick={() => {
                        // The timer keeps running until the save lands: a failed write loses no time,
                        // and stopping again logs the whole elapsed span since nothing was written.
                        const seconds = (Date.now() - (startedRef.current ?? Date.now())) / 1000;
                        logTime(seconds, () => {
                           if (timerRef.current) window.clearInterval(timerRef.current);
                           startedRef.current = null;
                           setTimerRunning(false);
                           setElapsed(0);
                        });
                     }}
                  >
                     Stop and log time
                  </button>
               </>
            )}
            <label className="flex items-center gap-2">
               <input
                  type="number"
                  min={1}
                  value={manualMinutes}
                  onChange={(event) => setManualMinutes(event.target.value)}
                  placeholder="Minutes"
                  className="min-h-11 w-24 rounded-md border border-border bg-background px-2"
                  aria-label="Minutes practiced"
               />
               <button
                  type="button"
                  disabled={busy}
                  className="min-h-11 rounded-md border border-border px-3 disabled:opacity-50"
                  onClick={() => {
                     const minutes = Number.parseInt(manualMinutes, 10);
                     // The input clears only once the save lands: a failed write keeps the minutes.
                     if (minutes > 0) logTime(minutes * 60, () => setManualMinutes(""));
                  }}
               >
                  Log minutes
               </button>
            </label>
            {currentSeconds > 0 ? <span className="text-muted-foreground">{Math.round(currentSeconds / 60)} min logged</span> : null}
         </div>
      </section>
   );
}

function ReportButton({
   active,
   label,
   busy,
   confirming,
   confirmText,
   onClick,
   onCancel,
}: {
   active: boolean;
   label: string;
   busy: boolean;
   confirming: boolean;
   confirmText: string;
   onClick: () => void;
   onCancel: () => void;
}) {
   return (
      <span className="inline-flex flex-wrap items-center gap-2">
         <button
            type="button"
            disabled={busy}
            aria-pressed={active}
            onClick={onClick}
            className={`min-h-11 rounded-md px-4 text-sm ${active ? "bg-foreground text-background" : "border border-border"}`}
         >
            {confirming ? "Confirm" : label}
         </button>
         {confirming ? (
            <>
               <span className="text-sm text-muted-foreground">{confirmText}</span>
               <button type="button" onClick={onCancel} className="min-h-11 rounded-md px-2 text-sm underline underline-offset-4">
                  Cancel
               </button>
            </>
         ) : null}
      </span>
   );
}

/*
 * The unsubmitted solution text is a server draft — `external-solution:{row_id}` in the preparation
 * draft table, the one coding-log composer state with no authoritative record of its own — never
 * device storage: the draft survives a refresh, a new device and a browser wipe alike, and keeping
 * the attempt consumes it in the same transaction as the submission (the contract's graduation).
 * Sync is best-effort and never blocks the composer: a failed write leaves the text in the box and
 * the next edit retries. The two-open-tabs rule is converge-on-conflict — a rejected write re-reads
 * the server's version and writes this composer's text over it, because the keystrokes in flight are
 * always the newest work; simultaneous typing in two tabs converges on whoever types last.
 *
 * The overwrite rule underneath all of it (integrator review 8300448461): this composer writes over
 * or deletes a server draft only when its own box descends from having seen that draft — restored
 * from it, or created by this composer's own writes. Text typed before the first read landed is
 * blind keystrokes, not an edit of a draft the learner never saw, so when the read then lands on an
 * existing draft the composer holds: the draft is never overwritten or deleted, a notice says why
 * nothing was restored, and the typed words stay in the box for the attempt itself. A draft the
 * server holds but this composer never read — a failed first read, a payload that does not parse as
 * the shape this build wrote — is equally untouchable: opening or leaving the page must never
 * destroy it, and a failed read retries on the next edit until the learner's words can sync
 * informed. The empty-box delete fires only for a draft this composer itself knows, so a page open
 * can never erase text nobody here ever had.
 */
function YourWork({
   read,
   repository,
   preparation,
   ownerId,
   liveOwnerRef,
   onChanged,
}: {
   read: DsaQuestionRead;
   repository: DsaRepository | null;
   preparation: PreparationRepository | null;
   ownerId: string | null;
   liveOwnerRef: { current: string | null };
   onChanged: () => void;
}) {
   const row = read.row!;
   const draftKey = solutionDraftKey(row.id);
   // A device copy written before the server-draft sync existed is adopted as the box's initial
   // content exactly as if typed — dirty included, so the sync carries it up — and its keys are
   // removed only after that sync has landed: until the server holds the text the device copy is the
   // only one there is. A server draft (always the newer work) is never overwritten by it — the
   // typed-words hold covers that case as it does any other.
   const [code, setCode] = useState(() => (ownerId ? (readStored(legacyDraftKey(ownerId, read.question.id)) ?? "") : ""));
   const [language, setLanguage] = useState(() => (ownerId ? (readStored(legacyLanguageKey(ownerId, read.question.id)) ?? "python") : "python"));
   const [result, setResult] = useState<"unrun" | "passed" | "failed" | "partial">("unrun");
   const [note, setNote] = useState("");
   const [busy, setBusy] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [saved, setSaved] = useState(false);
   const [confirmingEmpty, setConfirmingEmpty] = useState(false);
   const [draftNotice, setDraftNotice] = useState<string | null>(null);
   // Whether the held draft can be loaded back — the payload parsed. State, not the ref, because the
   // render reads it; the ref keeps the payload itself for the click handler and the post-unmount paths.
   const [draftLoadable, setDraftLoadable] = useState(false);

   type DraftState = "loading" | "ready" | "saving" | "failed" | "unsupported" | "held";
   const [draftState, setDraftState] = useState<DraftState>(preparation ? "loading" : "unsupported");
   const draftVersionRef = useRef(0); // 0 — the server holds no draft of this row as far as this composer knows
   // Seen means this composer completed a read of the server state with a parseable outcome — a
   // well-formed draft, or the certain knowledge that none exists. Nothing unseen is ever written
   // over or deleted; the ref updates even after unmount so the flush's write is as informed as the
   // read that lands behind it.
   const draftSeenRef = useRef(false);
   const draftReadingRef = useRef(false);
   const [readRetry, setReadRetry] = useState(0);
   // Dirty is the learner's own input this sitting — keystrokes, a language pick, or an adopted
   // device copy — never a restore: a composer the learner never touched flushes nothing at all, so
   // opening the page and leaving can neither write nor delete, whatever the read lands behind it.
   const dirtyRef = useRef(Boolean(ownerId && readStored(legacyDraftKey(ownerId, read.question.id))));
   // Shown means the server draft's content is or was genuinely this composer's own knowledge: the
   // draft restored into the box while the learner was here, or this composer's own write landed.
   // The empty-box delete requires it — nothing is ever erased that the learner only emptied by
   // accident of timing, having never been shown what was there.
   const draftShownRef = useRef(false);
   // The parsed payload of the draft as last read, so a held composer can offer to load it; null
   // when the payload would not parse, in which case loading is impossible and only replacing is.
   const draftPayloadRef = useRef<{ language?: string; solution_text?: string } | null>(null);
   const legacyKeysRef = useRef<string[] | null>(
      ownerId && readStored(legacyDraftKey(ownerId, read.question.id)) ? [legacyDraftKey(ownerId, read.question.id), legacyLanguageKey(ownerId, read.question.id)] : null
   );
   // Two fingerprints: the attempted one throttles the autosave (a failed write retries on the next
   // edit, never in a loop), the synced one records only what the server is known to hold — the
   // unmount flush writes whenever they would diverge, so a failed autosave cannot strand text.
   const draftFingerprintRef = useRef(solutionDraftFingerprint({}));
   const syncedFingerprintRef = useRef(solutionDraftFingerprint({}));
   const draftStateRef = useRef<DraftState>(draftState);
   const draftReadyRef = useRef<Promise<void>>(Promise.resolve());
   const draftSavingRef = useRef(false);
   const draftIdleRef = useRef<Promise<void>>(Promise.resolve());
   const formRef = useRef({ code: "", language: "python" });
   const writeDraftRef = useRef<(values: { code: string; language: string }, force?: boolean) => Promise<number | null>>(async () => null);

   useEffect(() => {
      formRef.current = { code, language };
   }, [code, language]);

   useEffect(() => {
      draftStateRef.current = draftState;
   }, [draftState]);

   // The restore read — once per mount, and again per retry after a failure. The knowledge it lands
   // (seen, version, fingerprints, held) goes into refs even when the component has already
   // unmounted, so the flush's write behind it is always as informed as the read; only the rendered
   // state is gated on the component still being alive. A draft in a box that already has typed
   // words is held, not overwritten and not overwritten-by: the learner never saw it, so nothing
   // here may destroy it.
   useEffect(() => {
      if (!preparation) return;
      let live = true;
      draftReadingRef.current = true;
      const settle = (state: DraftState) => {
         draftStateRef.current = state;
         draftReadingRef.current = false;
         if (live) setDraftState(state);
      };
      const load = (async () => {
         try {
            const row0 = await preparation.readDraft(draftKey);
            const payload = solutionDraftPayload(row0);
            if (payload) {
               draftSeenRef.current = true;
               draftVersionRef.current = row0.version;
               draftPayloadRef.current = payload;
               draftFingerprintRef.current = solutionDraftFingerprint(payload);
               syncedFingerprintRef.current = solutionDraftFingerprint(payload);
               const typed = formRef.current.code !== "";
               if (typed) {
                  if (live) {
                     setDraftNotice("A saved draft was not restored over the words already typed here.");
                     setDraftLoadable(true);
                  }
                  settle("held");
               } else {
                  if (live) {
                     if (payload.solution_text) setCode(payload.solution_text);
                     if (payload.language) setLanguage(payload.language);
                     // The learner is here and the box now shows the draft: emptying it later is an
                     // informed act. An adoption behind an unmount never earns this — nobody saw it.
                     draftShownRef.current = true;
                  }
                  formRef.current = {
                     code: payload.solution_text ?? "",
                     language: payload.language ?? "python",
                  };
                  settle("ready");
               }
            } else {
               // Unreadable content: the version is still the truth of what is there, so a learner
               // who chooses to replace it writes with the correct compare-and-set. Loading is
               // impossible — the payload never parses — and nothing else may touch it.
               draftSeenRef.current = true;
               draftVersionRef.current = row0.version;
               draftPayloadRef.current = null;
               if (live) setDraftNotice("A saved draft could not be read, so it was not restored.");
               settle("held");
            }
         } catch (failure) {
            if (failure instanceof PreparationReadError && failure.status === 404) {
               draftSeenRef.current = true;
               settle("ready");
            } else {
               settle("failed");
            }
         }
      })();
      draftReadyRef.current = load;
      return () => {
         live = false;
      };
   }, [preparation, draftKey, readRetry]);

   const writeDraft = useCallback(
      async (values: { code: string; language: string }, force = false): Promise<number | null> => {
         if (!preparation) return null;
         await draftReadyRef.current;
         // Never write blind: nothing overwrites or deletes a server draft this composer has not
         // seen, and a held composer — blind keystrokes ahead of an existing draft, or a draft that
         // would not parse — writes nothing at all. The learner's words wait in the box; they are
         // never the reason somebody else's or an unreadable draft dies.
         if (!draftSeenRef.current) return null;
         if ((draftSavingRef.current && !force) || draftStateRef.current === "unsupported" || draftStateRef.current === "held") return null;
         if (force) await draftIdleRef.current;
         if (draftSavingRef.current) return null;
         draftSavingRef.current = true;
         const fingerprint = solutionDraftFingerprint({ language: values.language, solution_text: values.code });
         draftFingerprintRef.current = fingerprint;
         // Already exactly synced: no write, no version churn — the keep's flush relies on this to
         // name the version of the unchanged draft rather than rewriting it for nothing.
         if (syncedFingerprintRef.current === fingerprint) {
            draftSavingRef.current = false;
            return draftVersionRef.current;
         }
         let release = () => {};
         draftIdleRef.current = new Promise<void>((resolve) => {
            release = resolve;
         });
         setDraftState("saving");
         // The device copy's keys go only once nothing anywhere needs them: a successful write, an
         // accounted erasure — or the learner's own choice, handled at the choice itself.
         const clearLegacyKeys = () => {
            if (legacyKeysRef.current) {
               for (const key of legacyKeysRef.current) removeStored(key);
               legacyKeysRef.current = null;
            }
         };
         // The one success tail for every write that lands, normal or conflict-retried alike: the
         // version is the truth, the content is this composer's own knowledge now, and the device
         // copy has everywhere it needs to be.
         const succeeded = (version: number): number => {
            draftVersionRef.current = version;
            syncedFingerprintRef.current = fingerprint;
            draftShownRef.current = true;
            clearLegacyKeys();
            setDraftState("ready");
            return version;
         };
         try {
            // An emptied box deletes the draft rather than storing an empty one: nothing is kept that
            // the learner erased — but only when the learner emptied text this composer itself
            // showed or wrote. An empty box that never had the draft's words is no instruction about
            // the draft at all: the write simply does not happen. Either way the erasure itself is
            // real — a device copy among the erased words goes with them, or it would return on the
            // next open.
            if (!values.code.trim()) {
               if (!draftShownRef.current) {
                  clearLegacyKeys();
                  return null;
               }
               if (draftVersionRef.current !== 0) {
                  try {
                     await preparation.deleteDraft(draftKey, draftVersionRef.current);
                  } catch {
                     // already gone or rewritten elsewhere: either way there is nothing empty left to keep
                  }
                  draftVersionRef.current = 0;
               }
               syncedFingerprintRef.current = fingerprint;
               clearLegacyKeys();
               setDraftState("ready");
               return 0;
            }
            const input = {
               schema_version: SOLUTION_DRAFT_SCHEMA,
               payload: newSolutionDraftPayload({ language: values.language, solution_text: values.code }) as Record<string, unknown>,
               version: draftVersionRef.current,
            };
            let row0;
            try {
               row0 = await preparation.putDraft(draftKey, input);
            } catch (write) {
               if (!(write instanceof PreparationReadError && write.status === 404 && draftVersionRef.current !== 0)) throw write;
               row0 = await preparation.putDraft(draftKey, { ...input, version: 0 });
            }
            return succeeded(row0.version);
         } catch (write) {
            if (write instanceof PreparationReadError && write.conflict) {
               // The two-tabs rule: adopt the server's current version and write this composer's text
               // over it — the keystrokes in flight here are the newest work. A second failure is a
               // genuine race or outage and simply retries on the next edit.
               try {
                  const latest = await preparation.readDraft(draftKey);
                  draftVersionRef.current = latest.version;
                  const retry = await preparation.putDraft(draftKey, {
                     schema_version: SOLUTION_DRAFT_SCHEMA,
                     payload: newSolutionDraftPayload({ language: values.language, solution_text: values.code }) as Record<string, unknown>,
                     version: latest.version,
                  });
                  return succeeded(retry.version);
               } catch {
                  setDraftState("failed");
                  return null;
               }
            }
            if (write instanceof PreparationReadError && (write.status === 400 || write.code === "validation_error")) setDraftState("unsupported");
            else setDraftState("failed");
            // A failed flush names no version: the draft still holds whatever it held, and consuming
            // it with the submission would destroy unsubmitted work the keep never contained.
            return null;
         } finally {
            draftSavingRef.current = false;
            release();
         }
      },
      [preparation, draftKey]
   );

   useEffect(() => {
      writeDraftRef.current = writeDraft;
   }, [writeDraft]);

   const fingerprint = solutionDraftFingerprint({ language, solution_text: code });
   useEffect(() => {
      if (!preparation || draftState === "loading" || draftState === "unsupported" || draftState === "held") return;
      // A composer that never saw the server state cannot write — editing retries the read instead,
      // so a transient failure costs nothing but time: the read lands, and the sync follows it.
      if (draftState === "failed" && !draftSeenRef.current) {
         if (!draftReadingRef.current) setReadRetry((retry) => retry + 1);
         return;
      }
      if (draftFingerprintRef.current === fingerprint) return;
      const timer = window.setTimeout(() => void writeDraft(formRef.current), 700);
      return () => window.clearTimeout(timer);
   }, [preparation, fingerprint, draftState, writeDraft]);

   // The one flush for every way out — client navigation, a full reload, a closed tab. There is no
   // fingerprint pre-check here on purpose: a write still in flight is about to store older text,
   // so skipping on a match with the last acknowledged draft would strand the undone state — the
   // write inside awaits what is in flight first and compares only then.
   const flushDraft = useCallback(() => {
      if (!preparation) return;
      // A composer the learner never typed in flushes nothing at all — no write, no delete —
      // whatever state the read behind it lands in. The fingerprints cannot say this: a blank
      // box never matches the initial synced fingerprint, yet nothing happened worth keeping.
      if (!dirtyRef.current) return;
      // An account switch remounts this composer: the flush must not run, because the shared
      // client authenticates per request and the write would land under the new session — one
      // account's unsaved words never cross into another. A sign-out (live owner gone) is safe to
      // flush through: the write still authenticates as this composer's own account or not at all.
      if (ownerId && liveOwnerRef.current && liveOwnerRef.current !== ownerId) return;
      if (draftStateRef.current === "unsupported" || draftStateRef.current === "held") return;
      if (!draftSeenRef.current && !draftReadingRef.current) return;
      void writeDraftRef.current(formRef.current, true);
   }, [preparation, ownerId, liveOwnerRef]);

   useEffect(() => {
      return () => flushDraft();
   }, [flushDraft]);

   // A reload or a closed tab runs no unmount effect: pagehide carries the flush instead, and while
   // anything is genuinely unsynced the browser's own leave warning says so — the never-lose rule
   // does not depend on how the learner leaves.
   useEffect(() => {
      const onPageHide = () => flushDraft();
      const onBeforeUnload = (event: BeforeUnloadEvent) => {
         if (!dirtyRef.current) return;
         const current = solutionDraftFingerprint({ language: formRef.current.language, solution_text: formRef.current.code });
         if (draftSavingRef.current || syncedFingerprintRef.current !== current) event.preventDefault();
      };
      window.addEventListener("pagehide", onPageHide);
      window.addEventListener("beforeunload", onBeforeUnload);
      return () => {
         window.removeEventListener("pagehide", onPageHide);
         window.removeEventListener("beforeunload", onBeforeUnload);
      };
   }, [flushDraft]);

   // The held composer's choice, the integrator's re-review rule: the learner decides what happens
   // next, and the hold lifts because they have chosen. Loading adopts the saved draft — the typed
   // keystrokes go with it, which is exactly what the button says — and replacing writes the box
   // over the draft with the correct compare-and-set, after which sync runs normally either way.
   const loadSavedDraft = () => {
      const payload = draftPayloadRef.current;
      if (!payload) return;
      const adopted = { code: payload.solution_text ?? "", language: payload.language ?? "python" };
      setCode(adopted.code);
      setLanguage(adopted.language);
      formRef.current = { ...adopted };
      draftShownRef.current = true;
      draftStateRef.current = "ready";
      setDraftState("ready");
      setDraftNotice(null);
      setDraftLoadable(false);
      // The typed words are discarded by the learner's own choice — a device copy among them is
      // discarded with them, since nothing anywhere holds it after this.
      if (legacyKeysRef.current) {
         for (const key of legacyKeysRef.current) removeStored(key);
         legacyKeysRef.current = null;
      }
   };
   const replaceSavedDraft = () => {
      // The overwrite is informed now: the learner was told a draft exists and chose this. Shown is
      // earned because the box's content becomes the draft's content the moment the write lands.
      draftShownRef.current = true;
      draftStateRef.current = "ready";
      setDraftState("ready");
      setDraftNotice(null);
      setDraftLoadable(false);
      void writeDraftRef.current(formRef.current, true);
   };

   const submit = () => {
      if (!repository) return;
      if (!code.trim() && !confirmingEmpty) {
         setConfirmingEmpty(true);
         return;
      }
      setBusy(true);
      setError(null);
      setSaved(false);
      const submittedCode = code;
      // The draft write flushes ahead of the keep so the submission can name the draft's exact version:
      // the server then consumes it in the same transaction, and a kept attempt never leaves its own
      // unsubmitted copy behind. A flush that fails does not block the keep — the attempt matters more
      // than the bookkeeping — and any leftover draft is removed best-effort below.
      void (async () => {
         let sourceDraftVersion: number | undefined;
         if (preparation) {
            const flushed = await writeDraft({ code: submittedCode, language }, true);
            if (flushed) sourceDraftVersion = flushed;
         }
         repository.createSubmission(row.id, { language, solution_text: submittedCode, execution_result: result, note: note || undefined, source_draft_version: sourceDraftVersion }).then(
            () => {
               setBusy(false);
               setSaved(true);
               setConfirmingEmpty(false);
               // The server consumed the draft when the version matched; when the keep went without
               // one, the leftover is removed only while it still holds exactly what was kept — edits
               // typed since, here or in another tab, are newer work and stay (the #309 rule, carried).
               if (sourceDraftVersion) {
                  // Consumption is exact-match: the draft is gone only if nothing moved it past the
                  // flushed version. An edit that landed a newer write in flight means the server kept
                  // the draft — truthfully, since that newer text is still unsubmitted — and the ref
                  // stays at the version this composer actually wrote.
                  if (draftVersionRef.current === sourceDraftVersion) {
                     draftVersionRef.current = 0;
                     // The kept text is safe in the immutable log now, so it counts as synced even
                     // though no draft exists: navigating away without editing writes nothing, and
                     // only genuinely new unsubmitted edits ever start a fresh draft.
                     syncedFingerprintRef.current = solutionDraftFingerprint({ language, solution_text: submittedCode });
                  }
               } else if (preparation && draftVersionRef.current !== 0) {
                  void preparation
                     .readDraft(draftKey)
                     .then(async (leftover) => {
                        const payload = solutionDraftPayload(leftover);
                        if (payload?.solution_text === submittedCode) {
                           await preparation.deleteDraft(draftKey, leftover.version).catch(() => {});
                           draftVersionRef.current = 0;
                        }
                     })
                     .catch(() => {});
               }
               setNote("");
               setResult("unrun");
               // The text stays in the box — the learner iterates on it for the next attempt — and no
               // new draft is written: what is kept is safe in the log, so nothing unsubmitted exists
               // until the next edit, and the flush already left the fingerprint at exactly the kept
               // text — any edit since diverges from it and syncs itself.
               onChanged();
            },
            () => {
               setBusy(false);
               setError("The save did not complete. Your text is still here — try again.");
            }
         );
      })();
   };

   return (
      <section aria-label="Your work" className="rounded-lg border border-border p-4">
         <h2 className="text-lg font-semibold">Your work</h2>
         <div className="mt-3 flex items-center gap-3">
            <label className="flex items-center gap-2 text-sm">
               Language
               <select
                  value={language}
                  onChange={(event) => {
                     dirtyRef.current = true;
                     setLanguage(event.target.value);
                  }}
                  className="min-h-11 rounded-md border border-border bg-background px-2"
               >
                  {LANGUAGES.map((candidate) => (
                     <option key={candidate} value={candidate}>
                        {candidate}
                     </option>
                  ))}
               </select>
            </label>
         </div>
         <label className="mt-3 block text-sm">
            <span className="sr-only">Your code</span>
            <textarea
               value={code}
               onChange={(event) => {
                  dirtyRef.current = true;
                  setCode(event.target.value);
                  setConfirmingEmpty(false);
               }}
               rows={14}
               placeholder="Paste your code here when you are ready to keep it."
               className="w-full rounded-md border border-border bg-background p-3 font-mono text-sm"
            />
         </label>
         <p className="mt-1 text-xs text-muted-foreground">Your text is kept as a private draft as you type; it joins your log when you keep it with a report below.</p>
         {draftState === "held" ? (
            <p className="mt-1 text-xs text-muted-foreground">
               {draftNotice} Your new text is not being saved as a draft.
               {draftLoadable ? (
                  <button type="button" onClick={loadSavedDraft} className="ml-1 underline underline-offset-2">
                     Load the saved draft instead
                  </button>
               ) : null}
               <button type="button" onClick={replaceSavedDraft} className="ml-2 underline underline-offset-2">
                  Replace the saved draft with what is here
               </button>
            </p>
         ) : draftNotice ? (
            <p className="mt-1 text-xs text-muted-foreground">{draftNotice}</p>
         ) : null}
         <div className="mt-3 flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
               Result of this attempt
               <select value={result} onChange={(event) => setResult(event.target.value as never)} className="min-h-11 rounded-md border border-border bg-background px-2">
                  <option value="unrun">not run — no result to claim</option>
                  <option value="passed">passed the practice site&apos;s tests</option>
                  <option value="failed">failed some tests</option>
                  <option value="partial">partly working</option>
               </select>
            </label>
         </div>
         <label className="mt-3 block text-sm">
            <span className="sr-only">A note on this attempt</span>
            <input
               type="text"
               value={note}
               onChange={(event) => setNote(event.target.value)}
               placeholder="A note on this attempt (optional)"
               className="min-h-11 w-full rounded-md border border-border bg-background px-3"
            />
         </label>
         {confirmingEmpty ? <p className="mt-2 text-sm text-muted-foreground">The text is empty. Confirm to keep an empty attempt, or paste your code first.</p> : null}
         <div className="mt-3 flex items-center gap-3">
            <button type="button" disabled={busy} onClick={submit} className="min-h-11 rounded-md bg-[var(--primary-text)] px-4 font-medium text-white disabled:opacity-50">
               {confirmingEmpty ? "Confirm empty attempt" : "Keep this attempt"}
            </button>
            {saved ? (
               <span role="status" className="text-sm text-muted-foreground">
                  Kept.
               </span>
            ) : null}
         </div>
         {error ? (
            <p role="alert" className="mt-2 text-sm text-destructive">
               {error}
            </p>
         ) : null}
         {read.submissions.length > 0 ? (
            <div className="mt-4">
               <h3 className="text-sm font-medium text-muted-foreground">Kept attempts</h3>
               <ul className="mt-2 space-y-2">
                  {read.submissions.map((submission) => (
                     <li key={submission.id} className="rounded-md border border-border p-3 text-sm">
                        <div className="flex flex-wrap items-center gap-2 text-muted-foreground">
                           <span>{new Date(submission.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}</span>
                           <span>{submission.language}</span>
                           <span>{submission.execution_result}</span>
                           {submission.note ? <span>· {submission.note}</span> : null}
                        </div>
                        <pre className="mt-2 max-h-40 overflow-auto rounded bg-accent/40 p-2 font-mono text-xs">{submission.solution_text}</pre>
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}
      </section>
   );
}

function HelpPanel({
   read,
   mode,
   repository,
   onChanged,
   onHide,
}: {
   read: DsaQuestionRead;
   mode: DsaMode;
   repository: DsaRepository | null;
   onChanged: () => void;
   onHide: () => void;
}) {
   const row = read.row!;
   const questionId = read.question.id;
   const content = read.content;
   const [confirming, setConfirming] = useState<null | "reveal" | "guidance">(null);
   const [error, setError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);

   const hintDepth = useMemo(() => content?.hints.length ?? 0, [content]);
   const hintCount = content?.hint_count ?? 0;
   const revealed = content?.solution != null;
   const guidanceOpen = content?.invariant != null || read.question.state?.guidance_open === true;
   const followups = content?.followups ?? null;

   const act = (action: () => Promise<unknown>) => {
      setBusy(true);
      setError(null);
      action().then(
         () => {
            setBusy(false);
            setConfirming(null);
            onChanged();
         },
         () => {
            setBusy(false);
            setError("That did not save. Nothing changed — try again.");
         }
      );
   };

   if (!content || content.state === "being_written") {
      return (
         <section aria-label="Help" className="rounded-lg border border-border p-4">
            <div className="flex items-center justify-between">
               <h2 className="text-lg font-semibold">Help</h2>
               <button type="button" onClick={onHide} className="min-h-11 rounded-md px-2 text-sm underline underline-offset-4">
                  Hide help
               </button>
            </div>
            <p className="mt-3 text-sm text-muted-foreground">
               The written help for this question is still being written. The question itself is ready; only the hints and the pattern write-up are missing.
            </p>
         </section>
      );
   }

   return (
      <section aria-label="Help" className="rounded-lg border border-border p-4">
         <div className="flex items-center justify-between">
            <h2 className="text-lg font-semibold">Help</h2>
            <button type="button" onClick={onHide} className="min-h-11 rounded-md px-2 text-sm underline underline-offset-4">
               Hide help
            </button>
         </div>

         {mode === "interview" && !guidanceOpen ? (
            <p className="mt-3 text-sm text-muted-foreground">Pattern hidden in interview mode. You can open the guidance below when you choose.</p>
         ) : null}

         {mode === "learning" && content.pattern_explanation ? (
            <div className="mt-3">
               <h3 className="text-sm font-medium text-muted-foreground">Pattern</h3>
               <p className="mt-1 text-sm">{content.pattern_explanation}</p>
            </div>
         ) : null}

         {!guidanceOpen ? (
            <div className="mt-3">
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => (confirming === "guidance" ? act(() => repository!.openGuidance(questionId)) : setConfirming("guidance"))}
                  className="min-h-11 rounded-md border border-border px-4 text-sm"
               >
                  {confirming === "guidance" ? "Yes, open the guidance" : "Open the guidance"}
               </button>
               {confirming === "guidance" ? (
                  <>
                     <p className="mt-2 text-sm text-muted-foreground">The pattern, invariant and reasoning open. This is recorded as help used in this attempt.</p>
                     <button type="button" onClick={() => setConfirming(null)} className="mt-1 min-h-11 rounded-md px-2 text-sm underline underline-offset-4">
                        Cancel
                     </button>
                  </>
               ) : null}
            </div>
         ) : null}

         {guidanceOpen && mode === "interview" && content.pattern_explanation ? (
            <div className="mt-3">
               <h3 className="text-sm font-medium text-muted-foreground">Pattern</h3>
               <p className="mt-1 text-sm">{content.pattern_explanation}</p>
            </div>
         ) : null}

         {content.invariant ? (
            <div className="mt-4 space-y-3">
               {content.invariant ? (
                  <div>
                     <h3 className="text-sm font-medium text-muted-foreground">What stays true</h3>
                     <p className="mt-1 text-sm">{content.invariant}</p>
                  </div>
               ) : null}
               {content.common_alternative ? (
                  <div>
                     <h3 className="text-sm font-medium text-muted-foreground">A common alternative</h3>
                     <p className="mt-1 text-sm">{content.common_alternative}</p>
                  </div>
               ) : null}
               {content.complexity_reasoning ? (
                  <div>
                     <h3 className="text-sm font-medium text-muted-foreground">The cost reasoning</h3>
                     <p className="mt-1 text-sm">{content.complexity_reasoning}</p>
                  </div>
               ) : null}
               {content.failure_cases?.length ? (
                  <div>
                     <h3 className="text-sm font-medium text-muted-foreground">Common mistakes</h3>
                     <ul className="mt-1 space-y-2">
                        {content.failure_cases.map((failureCase, index) => (
                           <li key={index} className="text-sm">
                              <span className="font-medium">{String((failureCase as { title?: string }).title ?? "Mistake")}</span>
                              {typeof (failureCase as { correction?: string }).correction === "string" ? (
                                 <span className="text-muted-foreground"> — {(failureCase as { correction: string }).correction}</span>
                              ) : null}
                           </li>
                        ))}
                     </ul>
                  </div>
               ) : null}
            </div>
         ) : null}

         <div className="mt-4 border-t border-border pt-4">
            <h3 className="text-sm font-medium text-muted-foreground">Hints</h3>
            {hintCount === 0 ? <p className="mt-1 text-sm text-muted-foreground">This question carries no hint ladder.</p> : null}
            <ol className="mt-2 space-y-2">
               {content.hints.map((hint) => (
                  <li key={hint.level} className="rounded-md border border-border p-3 text-sm">
                     <span className="text-xs uppercase tracking-wide text-muted-foreground">Hint {hint.level} · {hint.purpose}</span>
                     <p className="mt-1">{hint.text}</p>
                  </li>
               ))}
            </ol>
            {hintDepth < hintCount ? (
               <button
                  type="button"
                  disabled={busy}
                  onClick={() => act(() => repository!.openHint(questionId, hintDepth + 1))}
                  className="mt-3 min-h-11 rounded-md border border-border px-4 text-sm"
               >
                  Open hint {hintDepth + 1} of {hintCount}
               </button>
            ) : null}
            {hintCount > 0 && hintDepth === 0 ? <p className="mt-2 text-sm text-muted-foreground">Hints open one at a time, in order. Opening one is recorded as help used in this attempt.</p> : null}
         </div>

         {!revealed && (hintDepth >= hintCount || row.status === "solved") ? (
            <div className="mt-4 border-t border-border pt-4">
               {confirming === "reveal" ? (
                  <>
                     <button type="button" disabled={busy} onClick={() => act(() => repository!.revealSolution(questionId))} className="min-h-11 rounded-md border border-border px-4 text-sm">
                        Yes, reveal the solution
                     </button>
                     <p className="mt-2 text-sm text-muted-foreground">The worked solution opens. This is recorded as help used in this attempt.</p>
                     <button type="button" onClick={() => setConfirming(null)} className="mt-1 min-h-11 rounded-md px-2 text-sm underline underline-offset-4">
                        Cancel
                     </button>
                  </>
               ) : (
                  <button type="button" disabled={busy} onClick={() => setConfirming("reveal")} className="min-h-11 rounded-md border border-border px-4 text-sm">
                     Reveal the solution
                  </button>
               )}
            </div>
         ) : null}

         {revealed && content.solution ? (
            <div className="mt-4 border-t border-border pt-4">
               <h3 className="text-sm font-medium text-muted-foreground">Solution</h3>
               {((content.solution as { languages?: { language: string; code: string; limits?: string; test_evidence?: string }[] }).languages ?? []).map((entry) => (
                  <div key={entry.language} className="mt-2">
                     <p className="text-xs uppercase tracking-wide text-muted-foreground">{entry.language}</p>
                     <pre className="mt-1 max-h-80 overflow-auto rounded bg-accent/40 p-3 font-mono text-xs">{entry.code}</pre>
                     {entry.limits ? <p className="mt-1 text-sm text-muted-foreground">{entry.limits}</p> : null}
                  </div>
               ))}
            </div>
         ) : null}

         {followups ? (
            <div className="mt-4 border-t border-border pt-4">
               <h3 className="text-sm font-medium text-muted-foreground">Follow-ups an interviewer might ask</h3>
               <ul className="mt-2 space-y-3">
                  {followups.map((followup, index) => (
                     <li key={index}>
                        <p className="text-sm font-medium">{String((followup as { prompt?: string }).prompt ?? "")}</p>
                        <p className="mt-1 text-sm text-muted-foreground">{String((followup as { guidance?: string }).guidance ?? "")}</p>
                     </li>
                  ))}
               </ul>
            </div>
         ) : null}

         {error ? (
            <p role="alert" className="mt-3 text-sm text-destructive">
               {error}
            </p>
         ) : null}
      </section>
   );
}
