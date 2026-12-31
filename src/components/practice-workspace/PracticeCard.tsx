"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { SessionOwner } from "@/hooks/use-session-owner";
import { practiceEnabled } from "@/lib/practice-flag";
import { PRACTICE_AI_NOTICE, PRACTICE_AI_TERMS_HREF, PRACTICE_DATA_NOTICE, PRACTICE_TERMS_HREF } from "@/lib/practice-terms";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useProblemEntryState } from "@/components/practice-workspace/ProblemEntryState";
import { useBoundPractice, useKeyedSession } from "./practiceSession";
import { useStartPractice } from "./useStartPractice";
import { SENIORITY_NAME } from "./HistoryRoute";

export interface PracticeCardProps {
   /** The Problem's `problem.<slug>` content ID. */
   contentId: string;
   apiUrl: string | null;
   /** The seniorities the Problem targets, from the reader's released sections; none means Practice is not offered here. */
   seniorities: readonly string[];
   /** The catalog access of the item, known on render: a premium item is never offered practice in v1, exactly as the cards rule. */
   access?: string;
   getAccessToken?: () => Promise<string | null>;
   fetch?: typeof fetch;
   owner?: SessionOwner;
   /**
    * The outline's one batched active-attempt read, when the page carries it, as plain data threaded by the caller:
    * its answer for this Problem (or null when it found none), and whether the read is still pending or failed.
    * Given it, the card never reads its own. Kept out of the provider's hook so this module imports nothing of the
    * reader's world — the boundary the practice workspace keeps.
    */
   sharedActive?: { pending: boolean; failed: boolean; attempt: { attemptId: string; stagesDone: number; stagesTotal: number } | null; retry?: () => void };
}

/** The interview lengths the card offers, inside the server's 5–240 minute bound; 60 is the realistic default. */
const INTERVIEW_LENGTHS = [30, 45, 60, 90] as const;

const KNOWN: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];

type Availability =
   | { kind: "checking" }
   | { kind: "ready" }
   | { kind: "not-ready" }
   | { kind: "service-unavailable" }
   | { kind: "check-failed" }
   | { kind: "signed-out" };

/** The open-attempt read: until it answers the card does not know whether Resume belongs at the top, and a failure must say so in words — never quietly show Start as if nothing were open. */
type ActiveRead = { kind: "checking" } | { kind: "failed" } | { kind: "ready"; resume: { id: string; stage: number | null } | null };

function readerHref(contentId: string): string {
   return /^problem\.[a-z0-9][a-z0-9._-]*$/.test(contentId) ? `/problems/${contentId.slice("problem.".length)}` : "/practice";
}

function CardShell({ children, labelledBy = "practice-card-heading" }: { children: ReactNode; labelledBy?: string }) {
   return (
      <section aria-labelledby={labelledBy} data-practice-card="" className="rounded-lg border border-border bg-surface p-4 md:p-5 scroll-mt-48">
         <h2 id="practice-card-heading" className="m-0 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
            Practice this Problem
         </h2>
         {children}
      </section>
   );
}

function CardNote({ children, role }: { children: ReactNode; role?: "status" }) {
   return (
      <p role={role} className="mt-3 mb-0 text-supporting text-pretty text-muted-foreground">
         {children}
      </p>
   );
}

/**
 * The practice card (N4): the Problem's practice entry as a card of its own — the level choice and the start control
 * in the card itself instead of a dialog, in the server HTML from the first paint, so a reader never waits on the
 * availability check to see that practice exists here. The practice-data acknowledgement still must be accepted before
 * a first attempt: when the server says it is needed the notice shows in the card and nothing is created without the
 * acceptance. An open attempt leads the card as "Resume at stage n"; one being reviewed or with feedback keeps the rows
 * the reader entry has always shown. The Guided/Interview choice and the time limit sit under the start
 * controls, in the same pattern as the level choice.
 */
export function PracticeCard({ owner: given, ...props }: PracticeCardProps) {
   const { generation, owner } = useKeyedSession(given);
   if (!practiceEnabled()) {
      return (
         <CardShell>
            <CardNote>Practice isn&apos;t available here yet. You can study the worked design now.</CardNote>
         </CardShell>
      );
   }
   // What is known on render never waits for a request and never collapses afterwards: a Problem without the
   // practice-ready tag (no targeted seniorities in the released sections) and a premium item both show their final
   // note at once, exactly as the cards send no capability request for them.
   const targeted = props.seniorities.filter((value) => (KNOWN as readonly string[]).includes(value));
   if (targeted.length === 0) {
      return (
         <CardShell>
            <CardNote>Practice opens when this Problem is released.</CardNote>
         </CardShell>
      );
   }
   if (props.access && props.access !== "free") {
      return (
         <CardShell>
            <CardNote>Practice isn&apos;t available here yet. You can study the worked design now.</CardNote>
         </CardShell>
      );
   }
   // The card exists before the session answer: the shell and the level choice are the server HTML, and the controls
   // wake up as the check answers. Signing out keys the card so one user's state never shows for the next.
   if (owner == null) {
      return (
         <CardShell>
            <LevelList seniorities={props.seniorities} chosen={null} onChoose={() => {}} disabled />
            {owner === null ? (
               <Button asChild variant="outline" className="mt-4 min-h-11 w-full">
                  <Link href={`/login?redirect=${encodeURIComponent(readerHref(props.contentId))}`} prefetch={false}>
                     Sign in to practice
                  </Link>
               </Button>
            ) : (
               <CardNote role="status">Checking whether you can practice this Problem…</CardNote>
            )}
         </CardShell>
      );
   }
   return <CardSession key={generation} owner={owner} {...props} />;
}

function LevelList({ seniorities, chosen, onChoose, disabled }: { seniorities: readonly string[]; chosen: Seniority | null; onChoose: (seniority: Seniority) => void; disabled?: boolean }) {
   const targeted = seniorities.filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));
   if (targeted.length === 0) return null;
   return (
      <fieldset disabled={disabled} className="m-0 mt-3 grid gap-2 border-0 p-0">
         <legend className="mb-1 p-0 text-supporting font-semibold text-foreground">Practice against the bar for</legend>
         {targeted.map((seniority) => (
            <label key={seniority} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-body has-[:checked]:border-primary has-[:checked]:bg-muted">
               <input type="radio" name="practice-card-seniority" value={seniority} checked={chosen === seniority} onChange={() => onChoose(seniority)} className="size-4 accent-[var(--primary)]" />
               {SENIORITY_NAME[seniority]}
            </label>
         ))}
      </fieldset>
   );
}

function CardSession({ contentId, apiUrl, seniorities, getAccessToken, fetch: fetchImpl, owner, sharedActive }: Omit<PracticeCardProps, "owner"> & { owner: string }) {
   const session = useBoundPractice({ apiUrl, getAccessToken, fetch: fetchImpl, owner });
   const [availability, setAvailability] = useState<Availability>({ kind: "checking" });
   const [checks, setChecks] = useState(0);
   const [ownRead, setOwnRead] = useState<ActiveRead>({ kind: "checking" });
   const [underReview, setUnderReview] = useState<string | null>(null);
   const [seeAttempt, setSeeAttempt] = useState<string | null>(null);
   const [feedback, setFeedback] = useState<string | null>(null);
   const [offered, setOffered] = useState<Seniority[] | null>(null);
   const [aiAvailable, setAiAvailable] = useState(false);
   const [chosen, setChosen] = useState<Seniority | null>(null);
   const [mode, setMode] = useState<"self" | "ai">("self");
   const [format, setFormat] = useState<"guided" | "interview">("guided");
   const [timeLimit, setTimeLimit] = useState<number>(60);
   const targeted = seniorities.filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));
   const start = useStartPractice({ contentId, client: session?.client ?? null, signal: session?.signal ?? null });
   const startButton = useRef<HTMLButtonElement | null>(null);
   const noticeHeading = useRef<HTMLHeadingElement | null>(null);

   const entryState = useProblemEntryState();
   const publish = entryState?.publish;
   useEffect(() => {
      if (!session || targeted.length === 0) return;
      let current = true;
      (async () => {
         const capability = await session.client.capability(contentId, { signal: session.signal });
         if (!current) return;
         if (capability.status === "unauthenticated") {
            setAvailability({ kind: "signed-out" });
            publish?.({ availability: "signed-out" });
            return;
         }
         if (capability.status !== "ok") {
            const unavailable = capability.status === "disabled" || capability.status === "notFound";
            setAvailability(unavailable ? { kind: "service-unavailable" } : { kind: "check-failed" });
            publish?.({ availability: unavailable ? "service-unavailable" : "check-failed" });
            return;
         }
         if (!capability.data.practice_available) {
            setAvailability({ kind: "service-unavailable" });
            publish?.({ availability: "service-unavailable" });
            return;
         }
         if (!capability.data.practice_ready) {
            setAvailability({ kind: "not-ready" });
            publish?.({ availability: "not-ready" });
            return;
         }
         const fromServer = (Array.isArray(capability.data.seniorities) ? capability.data.seniorities : []).filter((value): value is Seniority => (KNOWN as readonly string[]).includes(value));
         setOffered(fromServer.length > 0 ? fromServer : null);
         setAiAvailable(capability.data.ai_available);
         setAvailability({ kind: "ready" });
         publish?.({ availability: "ready" });
         // Finished attempts are a second read, accepted as such: being reviewed, see the attempt, see feedback.
         const list = await session.client.listAttempts({ contentId, limit: 10 }, { signal: session.signal });
         if (!current || list.status !== "ok") return;
         const recent = [...list.data.items].sort((a, b) => b.updated_at.localeCompare(a.updated_at));
         const newest = list.data.items[0];
         if (newest?.status === "evaluating") setUnderReview(newest.id);
         if (newest?.status === "submitted" || newest?.status === "evaluation_failed") setSeeAttempt(newest.id);
         const evaluated = recent.find((item) => item.status === "evaluated");
         if (evaluated) setFeedback(evaluated.id);
         // The summary place opens on exactly this answer (RD-1 §6): any attempt past the working stage.
         publish?.({ terminalAttempt: list.data.items.some((item) => item.status !== "active" && item.status !== "abandoned") });
      })();
      return () => {
         current = false;
      };
   }, [session, contentId, targeted.length, checks, publish]);

   // The open-attempt state derives straight from the outline's one batched active read where the page carries it;
   // only without a provider does this card read by itself — and never the 10 newest of any status, which could miss
   // an older open attempt.
   const sharedRead: ActiveRead | null = sharedActive
      ? sharedActive.pending
         ? { kind: "checking" }
         : sharedActive.failed
           ? { kind: "failed" }
           : {
                kind: "ready",
                resume: sharedActive.attempt
                   ? { id: sharedActive.attempt.attemptId, stage: sharedActive.attempt.stagesTotal > 0 ? Math.min(sharedActive.attempt.stagesDone + 1, sharedActive.attempt.stagesTotal) : null }
                   : null,
             }
      : null;

   useEffect(() => {
      if (!session || availability.kind !== "ready" || sharedActive) return;
      // No synchronous reset here: the initial state is already checking, and the retry control sets checking itself
      // before bumping the read, so this effect only ever writes asynchronously.
      let current = true;
      void (async () => {
         const result = await session.client.listAttempts({ contentId, status: "active", limit: 1 }, { signal: session.signal });
         if (!current) return;
         if (result.status !== "ok") {
            setOwnRead({ kind: "failed" });
            return;
         }
         const attempt = result.data.items[0];
         setOwnRead({
            kind: "ready",
            resume: attempt ? { id: attempt.id, stage: attempt.stages_total > 0 ? Math.min(attempt.stages_done + 1, attempt.stages_total) : null } : null,
         });
      })();
      return () => {
         current = false;
      };
   }, [session, availability.kind, contentId, sharedActive, checks]);

   // Preselect the learner's default seniority once the server's list is known, exactly as the dialog does.
   const levels = offered ?? targeted;
   useEffect(() => {
      if (!session || availability.kind !== "ready") return;
      let current = true;
      void start.readPreference(levels).then((saved) => {
         if (current && saved) setChosen((already) => already ?? saved);
      });
      return () => {
         current = false;
      };
      // readPreference reads the hook's own stable inputs; levels joins the choice once, when the check answers.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [session, availability.kind]);

   // Focus follows the operation: the notice replaces the start controls, so focus moves to its heading; declining
   // puts focus back on the start control, exactly where the keyboard user was before.
   const acknowledge = start.step.kind === "acknowledge" ? start.step : null;
   // Focus moves to the notice when it appears (or its document changes) — not when busy or note updates replace
   // the object, or pressing Accept would throw focus back to the heading mid-save.
   const acknowledgeDocument = acknowledge?.document ?? null;
   useEffect(() => {
      if (acknowledgeDocument) noticeHeading.current?.focus();
   }, [acknowledgeDocument]);

   const activeRead = sharedRead ?? ownRead;
   const resume = activeRead.kind === "ready" ? activeRead.resume : null;
   // The summary line takes the open-attempt answer from exactly the read this card uses — the outline's batched one
   // where the page carries it, the card's own where it does not (a standalone Problem has no outline read).
   useEffect(() => {
      if (activeRead.kind === "ready") publish?.({ activeResolved: true, activeAttemptId: activeRead.resume?.id ?? null });
      // The resume answer is one id or none; publishing it is idempotent, so the kind alone keys the run.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [activeRead.kind, activeRead.kind === "ready" ? activeRead.resume?.id : null, publish]);

   if (!session) return null;

   const failed = start.step.kind === "failed" ? start.step : null;
   const starting = start.step.kind === "checking" || start.step.kind === "starting";
   const chosenLevel = chosen ?? (levels.length === 1 ? levels[0] : null);

   // The retry follows the read's owner: the shared outline read is retried through the provider, this card's own
   // by running its effect again. Either way the checking state shows until the new answer arrives.
   const retryActiveRead = () => {
      if (sharedActive?.retry) {
         sharedActive.retry();
         return;
      }
      setOwnRead({ kind: "checking" });
      setChecks((count) => count + 1);
   };

   const startControls = (
      <>
         {aiAvailable ? (
            <div className="mt-3 grid gap-2">
               <p className="m-0 text-supporting font-semibold text-foreground">Practice style</p>
               <div className="grid gap-2" role="group" aria-label="Choose self-guided or AI-guided practice">
                  {(
                     [
                        ["self", "Self-guided", "Work by yourself with the stage guide."],
                        ["ai", "AI-guided", "An interviewer asks follow-up questions and checks your work."],
                     ] as const
                  ).map(([value, label, help]) => (
                     <button
                        key={value}
                        type="button"
                        aria-pressed={mode === value}
                        disabled={starting}
                        onClick={() => setMode(value)}
                        className="min-h-11 rounded-md border border-border px-3 py-2 text-left text-body transition-micro hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
                     >
                        <span className="block font-semibold">{label}</span>
                        <span className="mt-1 block text-supporting text-muted-foreground">{help}</span>
                     </button>
                  ))}
               </div>
            </div>
         ) : null}
         <div className="mt-3 grid gap-2">
            <p className="m-0 text-supporting font-semibold text-foreground">Format</p>
            <div className="grid gap-2" role="group" aria-label="Choose guided or interview format">
               {(
                  [
                     ["guided", "Guided", "Practice at your pace, with hints and the clarification answers when you want them."],
                     ["interview", "Interview", "Timed like a real interview: the clock runs and the hints stay closed."],
                  ] as const
               ).map(([value, label, help]) => (
                  <button
                     key={value}
                     type="button"
                     aria-pressed={format === value}
                     disabled={starting}
                     onClick={() => setFormat(value)}
                     className="min-h-11 rounded-md border border-border px-3 py-2 text-left text-body transition-micro hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
                  >
                     <span className="block font-semibold">{label}</span>
                     <span className="mt-1 block text-supporting text-muted-foreground">{help}</span>
                  </button>
               ))}
            </div>
            {format === "interview" ? (
               <fieldset disabled={starting} className="m-0 grid gap-2 border-0 p-0">
                  <legend className="mb-1 p-0 text-supporting font-semibold text-foreground">Interview length</legend>
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Choose the interview length in minutes">
                     {INTERVIEW_LENGTHS.map((minutes) => (
                        <button
                           key={minutes}
                           type="button"
                           aria-pressed={timeLimit === minutes}
                           onClick={() => setTimeLimit(minutes)}
                           className="min-h-11 min-w-11 rounded-md border border-border px-3 text-body transition-micro hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted aria-pressed:font-semibold"
                        >
                           {minutes} min
                        </button>
                     ))}
                  </div>
               </fieldset>
            ) : null}
         </div>
         <LevelList seniorities={levels} chosen={chosenLevel} onChoose={setChosen} disabled={starting} />
         <Button
            type="button"
            ref={startButton}
            variant={resume ? "outline" : "default"}
            className="mt-4 min-h-11 w-full"
            aria-disabled={starting || chosenLevel === null || activeRead.kind !== "ready" || undefined}
            onClick={() => {
               if (starting || chosenLevel === null || activeRead.kind !== "ready") return;
               void start.begin(chosenLevel, mode, format, format === "interview" ? timeLimit : null);
            }}
         >
            {starting ? (start.step.kind === "checking" ? "Checking…" : "Starting your attempt…") : resume ? "Start another attempt" : "Start practice"}
         </Button>
         {starting ? (
            <p role="status" className="sr-only">
               {start.step.kind === "checking" ? "Checking the practice notice…" : "Starting your attempt…"}
            </p>
         ) : null}
      </>
   );

   if (availability.kind === "checking") {
      return (
         <CardShell>
            <LevelList seniorities={targeted} chosen={null} onChoose={() => {}} disabled />
            <CardNote role="status">Checking whether you can practice this Problem…</CardNote>
         </CardShell>
      );
   }
   if (availability.kind === "signed-out") {
      return (
         <CardShell>
            <LevelList seniorities={targeted} chosen={null} onChoose={() => {}} disabled />
            <Button asChild variant="outline" className="mt-4 min-h-11 w-full">
               <Link href={`/login?redirect=${encodeURIComponent(readerHref(contentId))}`} prefetch={false}>
                  Sign in to practice
               </Link>
            </Button>
         </CardShell>
      );
   }
   if (availability.kind === "not-ready") {
      return (
         <CardShell>
            <CardNote>Practice opens when this Problem is released.</CardNote>
         </CardShell>
      );
   }
   if (availability.kind === "service-unavailable") {
      return (
         <CardShell>
            <CardNote>Practice isn&apos;t available here yet. You can study the worked design now.</CardNote>
         </CardShell>
      );
   }
   if (availability.kind === "check-failed") {
      return (
         <CardShell>
            <CardNote>We couldn&apos;t check practice right now.</CardNote>
            <Button
               type="button"
               variant="outline"
               className="mt-3 min-h-11"
               onClick={() => {
                  setAvailability({ kind: "checking" });
                  setOwnRead({ kind: "checking" });
                  setUnderReview(null);
                  setSeeAttempt(null);
                  setFeedback(null);
                  setChecks((count) => count + 1);
               }}
            >
               Retry
            </Button>
         </CardShell>
      );
   }

   if (acknowledge) {
      const notice = acknowledge.document === "practice-ai" ? PRACTICE_AI_NOTICE : PRACTICE_DATA_NOTICE;
      return (
         <CardShell>
            <h3 ref={noticeHeading} tabIndex={-1} className="m-0 mt-3 text-body font-semibold text-foreground outline-none">
               {notice.title}
            </h3>
            <p className="m-0 mt-2 text-supporting text-muted-foreground">{notice.intro}</p>
            <ul className="m-0 mt-2 list-disc space-y-2 pl-5 text-supporting text-foreground">
               {notice.points.map((point) => (
                  <li key={point}>{point}</li>
               ))}
            </ul>
            <p className="m-0 mt-2 text-supporting text-muted-foreground">
               {acknowledge.document === "practice-ai" ? notice.declineNote : `${PRACTICE_DATA_NOTICE.readingNote} ${notice.declineNote}`}
            </p>
            <a href={acknowledge.document === "practice-ai" ? PRACTICE_AI_TERMS_HREF : PRACTICE_TERMS_HREF} target="_blank" rel="noopener noreferrer" className="mt-2 inline-flex min-h-11 items-center text-supporting text-foreground underline underline-offset-4">
               {notice.termsLinkLabel + ` (version ${acknowledge.version}), opens in a new tab`}
            </a>
            {acknowledge.busy ? <CardNote role="status">Saving your choice…</CardNote> : null}
            {acknowledge.note ? (
               <p role="alert" className="m-0 mt-2 text-supporting text-foreground">
                  {acknowledge.note}
               </p>
            ) : null}
            <div className="mt-3 flex flex-wrap gap-3">
               <Button
                  type="button"
                  variant="outline"
                  className="min-h-11"
                  aria-disabled={acknowledge.busy || undefined}
                  onClick={() => {
                     if (acknowledge.busy) return;
                     start.reset();
                     // Focus returns to the control that opened the notice, as a dialog would return it.
                     requestAnimationFrame(() => startButton.current?.focus());
                  }}
               >
                  Decline
               </Button>
               <Button type="button" className="min-h-11" aria-disabled={acknowledge.busy || undefined} onClick={() => void start.accept()}>
                  Accept and start
               </Button>
            </div>
         </CardShell>
      );
   }

   // The open-attempt read's failure or slowness is said in words wherever the card stands — a review in progress
   // changes what the newest attempt means, never hides what became of Resume.
   const activeReadNote = (
      <>
         {activeRead.kind === "failed" ? (
            <div className="mt-3">
               <p role="alert" className="m-0 text-supporting text-foreground">
                  We could not check your open attempts.
               </p>
               <Button type="button" variant="outline" className="mt-2 min-h-11" onClick={retryActiveRead}>
                  Retry
               </Button>
            </div>
         ) : null}
         {activeRead.kind === "checking" ? <CardNote role="status">Checking your open attempts…</CardNote> : null}
      </>
   );

   if (underReview) {
      return (
         <CardShell>
            <CardNote>Your attempt is being reviewed.</CardNote>
            {activeReadNote}
            <div className="mt-3 grid gap-2">
               <Button asChild variant="outline" className="min-h-11">
                  <Link href={`/practice/attempts/${encodeURIComponent(underReview)}`} prefetch={false}>
                     See your attempt
                  </Link>
               </Button>
               {resume ? (
                  <Button asChild variant="outline" className="min-h-11">
                     <Link href={`/practice/attempts/${encodeURIComponent(resume.id)}`} prefetch={false}>
                        {resume.stage !== null ? `Resume at stage ${resume.stage}` : "Resume your attempt"}
                     </Link>
                  </Button>
               ) : null}
            </div>
         </CardShell>
      );
   }

   return (
      <CardShell>
         {activeReadNote}
         {resume ? (
            <Button asChild className="mt-3 min-h-11 w-full">
               <Link href={`/practice/attempts/${encodeURIComponent(resume.id)}`} prefetch={false}>
                  {resume.stage !== null ? `Resume at stage ${resume.stage}` : "Resume your attempt"}
               </Link>
            </Button>
         ) : null}
         {failed ? (
            <div role="alert" className="mt-3 grid gap-2">
               <p className="m-0 text-supporting text-foreground">{failed.message}</p>
               {failed.historyLink ? (
                  <Link href="/practice/history" prefetch={false} className="inline-flex min-h-11 items-center text-supporting underline underline-offset-4">
                     Your attempts
                  </Link>
               ) : null}
            </div>
         ) : null}
         {startControls}
         {seeAttempt || feedback ? (
            <div className="mt-3 flex flex-wrap gap-2">
               {seeAttempt ? (
                  <Button asChild variant="outline" className="min-h-11">
                     <Link href={`/practice/attempts/${encodeURIComponent(seeAttempt)}`} prefetch={false}>
                        See your attempt
                     </Link>
                  </Button>
               ) : null}
               {feedback ? (
                  <Button asChild variant="outline" className="min-h-11">
                     <Link href={`/practice/attempts/${encodeURIComponent(feedback)}`} prefetch={false}>
                        See feedback
                     </Link>
                  </Button>
               ) : null}
            </div>
         ) : null}
      </CardShell>
   );
}
