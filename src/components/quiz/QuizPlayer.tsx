"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createQuizClient, quizIdempotencyKey, type QuizClient } from "@/lib/quiz/client";
import Link from "next/link";
import type { QuizAttemptDetailOut, QuizPublicQuestionOut, QuizShellOut } from "@/lib/quiz/types";
import { preparationRepository } from "@/lib/preparation/client";
import { preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import "./quiz-margin.css";

/**
 * The Lesson quiz player (owner-approved FE-3L interaction design; transport `lesson-quiz-api/0`;
 * behavior `lesson-quiz-backend-architecture-v0.md` §9.0). One question at a time, explicit
 * Check answer, textual correctness, Try again / Show the answer on incorrect, completion when
 * every final question is resolved, then a review mode separating the learner's own answers from
 * the correct ones. Correctness is never evaluated here: the server answers every submission.
 * Signed-in learners play attempt-backed; signed-out visitors play statelessly with tab-memory
 * progress that never survives a reload and never becomes account progress.
 */

export interface QuizPlayerProps {
   slug: string;
   apiUrl: string;
   /** The signed-in user's access token, or null signed out. Resolved once by the caller's gate. */
   getAccessToken: () => Promise<string | null>;
}

type Feedback = {
   correct: boolean;
   chosenIds: string[];
   feedbackByAnswer: Record<string, string>;
   explanation: string | null;
   revealed: string[] | null;
};

type Play =
   | { kind: "loading" }
   | { kind: "unavailable"; message: string }
   | { kind: "error"; message: string }
   | {
         kind: "ready";
         shell: QuizShellOut;
         detail: QuizAttemptDetailOut | null;
         index: number;
         selection: string[];
         feedback: Feedback | null;
         submitting: boolean;
         phase: "intro" | "playing" | "summary" | "review";
         /** Where review was entered from, so Back returns there rather than dropping the summary a signed-out
             learner came from. Undefined on the playing phases. */
         reviewFrom?: "intro" | "summary";
         /** Signed-out tab-memory only: question_id → outcome. Never storage, never account progress, gone on reload. */
         local: Record<string, { correct: boolean; choiceIds: string[]; explanation: string | null; feedbackByAnswer: Record<string, string>; revealedIds: string[] | null; wrongIds: string[]; settled: "first" | "again" | "shown" | null }>;
         /** A check or reveal whose write failed is said aloud — never a silent button that simply does
             nothing. The line claims only what is known: a lost answer can mean a landed write, and a
             signed-out write saves nothing either way. Cleared by a fresh write's start, the write that
             answers it, a fresh choice or moving on. */
         writeFailed: boolean;
         /** The lesson-completed flag the submit and reveal responses carry fresh: the shell read at page load
             only knows completions that already were, never the one this quiz just caused. */
         lessonCompletedNow: boolean;
      };

const SERIF = "font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif]";

/** The quiz's named landmark. It lives inside the player — never around it — so a Lesson without a quiz
    (the player renders nothing) exposes no empty landmark to screen-reader navigation. */
function QuizFrame({ children }: { children: React.ReactNode }) {
   return (
      <section aria-label="Lesson quiz" data-quiz-section="" className="mt-10 rounded-xl border border-border bg-card p-4 sm:p-6">
         {children}
      </section>
   );
}

function questionAt(shell: QuizShellOut, detail: QuizAttemptDetailOut | null, index: number): QuizPublicQuestionOut | null {
   const questions = detail?.questions ?? shell.questions;
   return questions.filter((q) => q.placement.kind === "final")[index] ?? null;
}

function finalQuestions(shell: QuizShellOut, detail: QuizAttemptDetailOut | null): QuizPublicQuestionOut[] {
   return (detail?.questions ?? shell.questions).filter((q) => q.placement.kind === "final");
}

/*
 * The end view (design record 04b): one row a question, its word in the margin — Right, After another
 * try, Answer shown — opening to the learner's own choices, the answer and the why. The words name the
 * outcome in plain language; colour only supports them. The score stays exactly as the owner ruled
 * (30 Dec): "3 of 4 correct", the words beside it.
 */
function EndView({ play, signedIn, lessonCompleted, headingRef, onRetake }: {
   play: Extract<Play, { kind: "ready" }>;
   signedIn: boolean;
   lessonCompleted: boolean;
   headingRef: React.RefObject<HTMLHeadingElement | null>;
   onRetake: () => void;
}) {
   // The cards action joins only when the Lesson really has cards for this learner: the deck read decides,
   // and a failed or empty read leaves the action out entirely, exactly as the design rules it.
   const [deckCount, setDeckCount] = useState<number | null>(null);
   useEffect(() => {
      const repository = signedIn && preparationFlashcardsEnabled() ? preparationRepository() : null;
      if (!repository) return;
      let cancelled = false;
      repository.readFlashcardDeck(play.shell.lesson_id).then(
         (deck) => {
            if (!cancelled && deck.items.length > 0) setDeckCount(deck.items.length);
         },
         () => {}
      );
      return () => {
         cancelled = true;
      };
   }, [signedIn, play.shell.lesson_id]);
   const rows = finalQuestions(play.shell, play.detail).map((question) => {
      let word: string;
      let wrongIds: string[] = [];
      let correctIds: string[] = [];
      let explanation: string | null = null;
      if (signedIn && play.detail) {
         const state = play.detail.question_states.find((entry) => entry.question_id === question.question_id);
         const review = [...(play.detail.reviews ?? []), ...(play.detail.reveals ?? [])].find((entry) => entry.question_id === question.question_id);
         const questionAnswers = play.detail.answers.filter((entry) => entry.question_id === question.question_id);
         const correctAnswer = questionAnswers.find((entry) => entry.correct);
         word = state?.answer_revealed === true ? "Answer shown" : state?.first_submission_correct === true ? "Right" : "After another try";
         wrongIds = questionAnswers.filter((entry) => !entry.correct).flatMap((entry) => entry.choice_ids);
         correctIds = correctAnswer?.choice_ids ?? review?.correct_choice_ids ?? [];
         explanation = correctAnswer?.explanation ?? review?.explanation ?? questionAnswers[questionAnswers.length - 1]?.explanation ?? null;
      } else {
         const local = play.local[question.question_id];
         word = local?.settled === "shown" ? "Answer shown" : local?.settled === "first" ? "Right" : "After another try";
         wrongIds = local?.wrongIds ?? [];
         correctIds = local?.correct ? local.choiceIds : (local?.revealedIds ?? []);
         explanation = local?.explanation ?? null;
      }
      const wrongTexts = [...new Set(wrongIds)].map((id) => question.candidate_answers.find((candidate) => candidate.id === id)?.text ?? "A choice no longer in the question");
      const correctTexts = correctIds.map((id) => question.candidate_answers.find((candidate) => candidate.id === id)?.text ?? "");
      const hue = word === "Right" ? "teal" : "coral";
      return { question, word, wrongTexts, correctTexts, explanation, hue };
   });
   const correctCount = signedIn && play.detail ? play.detail.attempt.correct_final_question_count : rows.filter((row) => row.word !== "Answer shown").length;

   return (
      <div className="grid gap-3">
         <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-title outline-none`} style={{ fontWeight: 500 }}>
            Quiz finished
         </h3>
         <p className="m-0 text-body text-muted-foreground">
            {correctCount} of {rows.length} correct.{lessonCompleted ? " This completes the Lesson." : ""}
         </p>
         {signedIn ? null : <p className="m-0 text-supporting text-muted-foreground">Signed-out attempts stay in this tab and never become account progress.</p>}
         <div className="mt-2">
            {rows.map((row) => (
               <div key={row.question.question_id} className="qz-row qz-hue" data-hue={row.hue} data-quiz-end-row="">
                  <div className="qz-margin">{row.word}</div>
                  <div className="qz-body">
                     <details className="group">
                        <summary className="m-0 flex min-h-11 cursor-pointer list-none items-center gap-2 text-body outline-none focus-visible:ring-2 focus-visible:ring-ring">
                           {row.question.stem}
                        </summary>
                        <div className="grid gap-3 pb-4 pt-2 text-supporting text-muted-foreground">
                           {row.wrongTexts.length > 0 ? (
                              <div>
                                 <b className="text-muted-foreground">You chose</b>
                                 {row.wrongTexts.map((text, index) => (
                                    <p key={index} className="m-0">{text}</p>
                                 ))}
                              </div>
                           ) : null}
                           <div>
                              <b className="text-muted-foreground">Answer</b>
                              <p className="m-0">{row.correctTexts.join("; ")}</p>
                           </div>
                           {row.explanation ? (
                              <div>
                                 <b className="text-muted-foreground">Why</b>
                                 <p className="m-0">{row.explanation}</p>
                              </div>
                           ) : null}
                        </div>
                     </details>
                  </div>
               </div>
            ))}
         </div>
         <div className="mt-4 flex flex-wrap gap-3 border-t border-border pt-5">
            {deckCount !== null ? (
               <Link href={`/progress/flashcards?item=${encodeURIComponent(play.shell.lesson_id)}`} prefetch={false} className="flex min-h-11 items-center rounded-lg border border-border px-6 text-body font-semibold" data-quiz-end-cards="">
                  Review {deckCount} {deckCount === 1 ? "card" : "cards"}
               </Link>
            ) : null}
            <button type="button" onClick={onRetake} className="flex min-h-11 items-center rounded-lg border border-border px-6 text-body font-semibold">
               Take it again
            </button>
         </div>
      </div>
   );
}

export function QuizPlayer({ slug, apiUrl, getAccessToken }: QuizPlayerProps) {
   const client = useMemo<QuizClient>(() => createQuizClient({ baseUrl: apiUrl, getAccessToken }), [apiUrl, getAccessToken]);
   const [play, setPlay] = useState<Play>({ kind: "loading" });
   const [signedIn, setSignedIn] = useState<boolean | null>(null);
   const headingRef = useRef<HTMLHeadingElement>(null);
   const feedbackRef = useRef<HTMLDivElement>(null);
   const loads = useRef(0);
   /* True once a load has resolved to anything. The first load renders nothing while in flight:
      most Lessons have no quiz, and a framed loading card that flashes and vanishes shifts the
      reader's layout. After resolution the loading card still covers user-initiated retries. */
   const [resolvedOnce, setResolvedOnce] = useState(false);

   const load = useCallback(async () => {
      setPlay({ kind: "loading" });
      const token = await getAccessToken();
      const authed = token !== null;
      setSignedIn(authed);
      const shell = await client.shell(slug);
      if (shell.status === "notFound") {
         setResolvedOnce(true);
         setPlay({ kind: "unavailable", message: "This Lesson has no quiz yet." });
         return;
      }
      if (shell.status === "unauthenticated") {
         setResolvedOnce(true);
         setPlay({ kind: "unavailable", message: "Sign in to take this quiz." });
         return;
      }
      if (shell.status !== "ok") {
         /* Design re-review: the error card belongs only to a Lesson KNOWN to have a quiz. Until the
            catalogue carries a has-quiz signal (open D1/D2 contract item), a failed shell load is
            indistinguishable from absence — and absence is not an error state — so nothing renders. */
         setResolvedOnce(true);
         setPlay({ kind: "unavailable", message: "" });
         return;
      }
      let detail: QuizAttemptDetailOut | null = null;
      if (authed && shell.data.progress?.active_attempt) {
         const existing = await client.detail(slug, shell.data.progress.active_attempt.attempt_id);
         if (existing.status === "ok") detail = existing.data;
      }
      // A resumed attempt opens at its first unresolved question — reopening question one would show
      // an answered question without its feedback and block Continue behind a needless resubmission.
      const resumeIndex = detail && detail.attempt.state === "in_progress" ? firstUnresolved(detail) : 0;
      setResolvedOnce(true);
      setPlay({ kind: "ready", shell: shell.data, detail, index: resumeIndex, selection: [], feedback: null, submitting: false, phase: detail && detail.attempt.state === "in_progress" ? "playing" : "intro", local: {}, writeFailed: false, lessonCompletedNow: false });
   }, [client, slug, getAccessToken]);

   useEffect(() => {
      loads.current += 1;
      const mine = loads.current;
      void (async () => {
         await load();
         void mine;
      })();
   }, [load]);

   const update = useCallback((patch: Partial<Extract<Play, { kind: "ready" }>>) => {
      setPlay((current) => (current.kind === "ready" ? { ...current, ...patch } : current));
   }, []);

   const start = useCallback(async () => {
      if (play.kind !== "ready") return;
      if (signedIn) {
         const started = await client.startAttempt(slug);
         if (started.status === "ok") {
            const detail = await client.detail(slug, started.data.attempt.attempt_id);
            if (detail.status === "ok") {
               update({ detail: detail.data, phase: "playing", index: firstUnresolved(detail.data), feedback: null, selection: [], writeFailed: false });
               requestAnimationFrame(() => headingRef.current?.focus());
               return;
            }
         }
         update({});
         setPlay((current) => (current.kind === "ready" ? { kind: "error", message: "We could not start the quiz. You can try again." } : current));
      } else {
         // A fresh signed-out attempt starts empty: carrying the previous attempt's answers or reveals
         // forward would show the learner answers they never gave this time.
         update({ phase: "playing", index: 0, feedback: null, selection: [], local: {}, writeFailed: false });
         requestAnimationFrame(() => headingRef.current?.focus());
      }
   }, [play, signedIn, client, slug, update]);

   const submit = useCallback(async () => {
      if (play.kind !== "ready" || play.submitting) return;
      const question = questionAt(play.shell, play.detail, play.index);
      if (!question || play.selection.length === 0) return;
      // A fresh write attempt clears the last failure's line: the line described that write, and this is
      // a new one — should it fail too, the line returns for it.
      update({ submitting: true, writeFailed: false });
      if (signedIn && play.detail) {
         const answered = await client.submitAnswer(slug, play.detail.attempt.attempt_id, question.question_id, play.selection, quizIdempotencyKey());
         if (answered.status !== "ok") {
            update({ submitting: false, writeFailed: true });
            return;
         }
         const evaluation = answered.data.evaluation;
         const detail = await client.detail(slug, play.detail.attempt.attempt_id);
         update({
            submitting: false,
            writeFailed: false,
            lessonCompletedNow: play.lessonCompletedNow || answered.data.lesson_completed === true,
            detail: detail.status === "ok" ? detail.data : play.detail,
            feedback: { correct: evaluation.correct, chosenIds: evaluation.choice_ids, feedbackByAnswer: evaluation.feedback_by_answer, explanation: evaluation.explanation, revealed: null },
         });
      } else {
         const answered = await client.evaluateStateless(slug, question.question_id, play.selection);
         if (answered.status !== "ok") {
            update({ submitting: false, writeFailed: true });
            return;
         }
         const evaluation = answered.data.evaluation;
         update({
            submitting: false,
            writeFailed: false,
            feedback: { correct: evaluation.correct, chosenIds: evaluation.choice_ids, feedbackByAnswer: evaluation.feedback_by_answer, explanation: evaluation.explanation, revealed: null },
            local: {
               ...play.local,
               [question.question_id]: {
                  correct: evaluation.correct,
                  choiceIds: evaluation.choice_ids,
                  explanation: evaluation.explanation,
                  feedbackByAnswer: evaluation.feedback_by_answer,
                  revealedIds: play.local[question.question_id]?.revealedIds ?? null,
                  // Every wrong pick is kept in order, so the end view's word — Right, After another try —
                  // is as true stateless as attempt-backed, and the review can name the learner's own choices.
                  wrongIds: evaluation.correct ? (play.local[question.question_id]?.wrongIds ?? []) : [...(play.local[question.question_id]?.wrongIds ?? []), ...evaluation.choice_ids],
                  settled: evaluation.correct ? ((play.local[question.question_id]?.wrongIds ?? []).length > 0 ? "again" : "first") : (play.local[question.question_id]?.settled ?? null),
               },
            },
         });
      }
   }, [play, signedIn, client, slug, update]);

   const showAnswer = useCallback(async () => {
      if (play.kind !== "ready") return;
      const question = questionAt(play.shell, play.detail, play.index);
      if (!question || !play.feedback) return;
      update({ writeFailed: false });
      if (signedIn && play.detail) {
         const revealed = await client.revealAnswer(slug, play.detail.attempt.attempt_id, question.question_id);
         if (revealed.status !== "ok") {
            update({ writeFailed: true });
            return;
         }
         const detail = await client.detail(slug, play.detail.attempt.attempt_id);
         update({ writeFailed: false, lessonCompletedNow: play.lessonCompletedNow || revealed.data.lesson_completed === true, detail: detail.status === "ok" ? detail.data : play.detail, feedback: { ...play.feedback, revealed: revealed.data.reveal.correct_choice_ids, explanation: revealed.data.reveal.explanation ?? play.feedback.explanation, feedbackByAnswer: revealed.data.reveal.feedback_by_answer } });
      } else {
         const revealed = await client.revealStateless(slug, question.question_id);
         if (revealed.status !== "ok") {
            update({ writeFailed: true });
            return;
         }
         update({
            writeFailed: false,
            feedback: { ...play.feedback, revealed: revealed.data.reveal.correct_choice_ids, explanation: revealed.data.reveal.explanation ?? play.feedback.explanation, feedbackByAnswer: revealed.data.reveal.feedback_by_answer },
            local: {
               ...play.local,
               [question.question_id]: {
                  correct: play.local[question.question_id]?.correct ?? false,
                  choiceIds: play.local[question.question_id]?.choiceIds ?? play.feedback.chosenIds,
                  explanation: revealed.data.reveal.explanation ?? play.feedback.explanation,
                  feedbackByAnswer: revealed.data.reveal.feedback_by_answer,
                  revealedIds: revealed.data.reveal.correct_choice_ids,
                  wrongIds: play.local[question.question_id]?.wrongIds ?? [],
                  settled: "shown",
               },
            },
         });
      }
   }, [play, signedIn, client, slug, update]);

   const openReview = useCallback(async () => {
      if (play.kind !== "ready") return;
      // "Review my last attempt" needs the completed attempt's detail: the shell carries only its summary,
      // so without this read every question in the review would show as unanswered.
      let detail = play.detail;
      const completedId = play.shell.progress?.latest_completed_attempt?.attempt_id;
      if (!detail && signedIn && completedId) {
         const fetched = await client.detail(slug, completedId);
         if (fetched.status === "ok") {
            detail = fetched.data;
         } else {
            // Opening the review without the detail would show every question as unanswered — wrong answers
            // are worse than no review, so the failure is shown as a load error with a retry instead.
            setPlay((current) => (current.kind === "ready" ? { kind: "error", message: "We could not load your completed attempt. You can try again." } : current));
            return;
         }
      }
      update({ detail, phase: "review", reviewFrom: "intro" });
   }, [play, signedIn, client, slug, update]);

   if (play.kind === "loading") {
      if (!resolvedOnce) return null;
      return (
         <QuizFrame>
            <p role="status" className="m-0 text-body text-muted-foreground">Loading the quiz…</p>
         </QuizFrame>
      );
   }
   if (play.kind === "unavailable") return null;
   if (play.kind === "error")
      return (
         <QuizFrame>
            <div role="alert" className="grid gap-3">
               <p className="m-0 text-body text-muted-foreground">{play.message}</p>
               <div>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => void load()}>
                     Try again
                  </Button>
               </div>
            </div>
         </QuizFrame>
      );

   return (
      <QuizFrame>
         <ReadyPlayer play={play} update={update} start={start} submit={submit} showAnswer={showAnswer} openReview={openReview} headingRef={headingRef} feedbackRef={feedbackRef} signedIn={signedIn === true} />
      </QuizFrame>
   );
}

function firstUnresolved(detail: QuizAttemptDetailOut): number {
   const finals = detail.questions.filter((q) => q.placement.kind === "final");
   const index = finals.findIndex((question) => !(detail.question_states.find((state) => state.question_id === question.question_id)?.resolved ?? false));
   return index === -1 ? Math.max(0, finals.length - 1) : index;
}

interface ReadyProps {
   play: Extract<Play, { kind: "ready" }>;
   update: (patch: Partial<Extract<Play, { kind: "ready" }>>) => void;
   start: () => Promise<void>;
   submit: () => Promise<void>;
   showAnswer: () => Promise<void>;
   openReview: () => Promise<void>;
   headingRef: React.RefObject<HTMLHeadingElement | null>;
   feedbackRef: React.RefObject<HTMLDivElement | null>;
   signedIn: boolean;
}

function ReadyPlayer({ play, update, start, submit, showAnswer, openReview, headingRef, feedbackRef, signedIn }: ReadyProps) {
   const { shell, detail, phase } = play;
   const hadFeedback = useRef(false);
   useEffect(() => {
      if (play.feedback && !hadFeedback.current) feedbackRef.current?.focus();
      hadFeedback.current = play.feedback !== null;
   }, [play.feedback, feedbackRef]);
   const finals = finalQuestions(shell, detail);
   const attempt = detail?.attempt ?? null;
   const latestCompleted = shell.progress?.latest_completed_attempt ?? null;
   const lessonCompleted = shell.progress?.lesson_completed ?? false;

   if (phase === "intro") {
      return (
         <div className="grid gap-3">
            <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-body font-semibold outline-none`}>
               {shell.title}
            </h3>
            <p className="m-0 text-supporting text-muted-foreground">
               {shell.final_question_count} questions. Take them one at a time; you can retry as often as you like.
               {!signedIn ? " You're signed out, so this attempt stays in this tab only." : ""}
            </p>
            {attempt && attempt.state === "in_progress" ? (
               <p className="m-0 text-supporting text-muted-foreground">
                  You have an attempt in progress — {attempt.resolved_final_question_count} of {attempt.final_question_count} resolved.
               </p>
            ) : null}
            {latestCompleted ? (
               <p className="m-0 text-supporting text-muted-foreground">
                  Last completed attempt: {latestCompleted.correct_final_question_count} of {latestCompleted.final_question_count} correct.{lessonCompleted ? " Lesson complete." : ""}
               </p>
            ) : null}
            <div className="flex flex-wrap gap-3">
               <Button type="button" className="min-h-11" onClick={() => void start()}>
                  {attempt && attempt.state === "in_progress" ? "Resume the quiz" : latestCompleted ? "Try the quiz again" : "Start the quiz"}
               </Button>
               {latestCompleted ? (
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => void openReview()}>
                     Review my last attempt
                  </Button>
               ) : null}
            </div>
         </div>
      );
   }

   if (phase === "summary") {
      return <EndView play={play} signedIn={signedIn} lessonCompleted={lessonCompleted || play.lessonCompletedNow} headingRef={headingRef} onRetake={() => void start()} />;
   }

   if (phase === "review") {
      return <ReviewMode play={play} onBack={() => update({ phase: play.reviewFrom ?? (attempt && attempt.state === "completed" ? "summary" : "intro"), reviewFrom: undefined })} headingRef={headingRef} />;
   }

   const question = questionAt(shell, detail, play.index);
   if (!question) return null;
   const state = detail?.question_states.find((item) => item.question_id === question.question_id);
   const feedback = play.feedback;
   const resolvedHere = feedback?.correct === true || feedback?.revealed != null || state?.resolved === true;

   return (
      <div className="grid gap-4">
         <p className="m-0 text-supporting text-muted-foreground">
            Question {play.index + 1} of {finals.length} · {shell.title}
         </p>
         <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-[25px] font-semibold leading-[1.35] outline-none focus-visible:ring-2 focus-visible:ring-ring`}>
            {question.stem}
         </h3>
         <fieldset className="m-0 border-0 p-0" disabled={play.submitting || (feedback !== null && feedback.correct)}>
            <legend className="sr-only">Choose one answer</legend>
            <ul className="m-0 grid list-none gap-0 p-0">
               {question.candidate_answers.map((candidate) => {
                  // The margin's rule: the feedback is written beside the answer it is about. A wrong pick
                  // carries its reason next to itself; the right answer carries the explanation — and the
                  // explanation is held back until the question is settled, because it can give the answer
                  // away (design record 04b; the response still carries it, the screen holds it).
                  const chosen = feedback?.chosenIds.includes(candidate.id) ?? false;
                  const revealedHere = feedback?.revealed?.includes(candidate.id) ?? false;
                  const rightHere = (feedback?.correct === true && chosen) || revealedHere;
                  const wrongHere = feedback !== null && !feedback.correct && chosen && !rightHere;
                  const settled = feedback?.correct === true || feedback?.revealed != null;
                  const note = !feedback ? null : wrongHere ? (
                     <div ref={settled ? undefined : feedbackRef} tabIndex={-1} role="status" className="qz-note qz-hue" data-hue="coral" data-quiz-note="">
                        <b>Not quite</b>
                        {feedback.feedbackByAnswer[candidate.id] ?? ""}
                     </div>
                  ) : rightHere && settled ? (
                     <div ref={feedbackRef} tabIndex={-1} role="status" className="qz-note qz-hue" data-hue="teal" data-quiz-note="">
                        <b>{feedback.revealed ? "The answer" : "Right"}</b>
                        {feedback.explanation ?? feedback.feedbackByAnswer[candidate.id] ?? ""}
                     </div>
                  ) : null;
                  return (
                     <li key={candidate.id} className="qz-ans">
                        <label className="flex min-h-13 cursor-pointer items-start gap-3 px-0 py-3.5 has-disabled:cursor-default">
                           <input
                              type="radio"
                              name={`quiz-${question.question_id}`}
                              value={candidate.id}
                              checked={play.selection.includes(candidate.id)}
                              onChange={() => update({ selection: [candidate.id], writeFailed: false })}
                              disabled={feedback !== null}
                              className="mt-1 h-5 w-5 flex-none accent-[var(--primary)]"
                           />
                           <span className={`text-body ${rightHere && settled ? "qz-right-text qz-hue" : ""} ${wrongHere ? "qz-wrong-text qz-hue" : ""}`} data-hue={rightHere && settled ? "teal" : wrongHere ? "coral" : undefined}>
                              {candidate.text}
                           </span>
                        </label>
                        {note}
                     </li>
                  );
               })}
            </ul>
         </fieldset>

         {play.writeFailed ? (
            <p role="status" className="m-0 text-supporting text-muted-foreground">
               That didn&rsquo;t go through. Try again.
            </p>
         ) : null}

         <div className="flex flex-wrap gap-3">
            {!feedback ? (
               <Button type="button" className="min-h-11" disabled={play.selection.length === 0 || play.submitting} onClick={() => void submit()}>
                  {play.submitting ? "Checking…" : "Check answer"}
               </Button>
            ) : (
               <>
                  {!feedback.correct && !feedback.revealed && !state?.resolved ? (
                     <>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => update({ feedback: null, selection: [] })}>
                           Try again
                        </Button>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => void showAnswer()}>
                           Show the answer
                        </Button>
                     </>
                  ) : null}
                  {resolvedHere || state?.resolved ? (
                     <Button
                        type="button"
                        className="min-h-11"
                        onClick={() => {
                           const last = play.index + 1 >= finals.length;
                           update({ feedback: null, selection: [], index: last ? play.index : play.index + 1, phase: last ? "summary" : "playing" });
                           requestAnimationFrame(() => headingRef.current?.focus());
                        }}
                     >
                        Continue
                     </Button>
                  ) : null}
               </>
            )}
         </div>
      </div>
   );
}

function ReviewMode({ play, onBack, headingRef }: { play: Extract<Play, { kind: "ready" }>; onBack: () => void; headingRef: React.RefObject<HTMLHeadingElement | null> }) {
   const finals = finalQuestions(play.shell, play.detail);
   const answers = play.detail?.answers ?? [];
   const reviews = play.detail?.reviews ?? play.detail?.reveals ?? [];
   const local = play.local;
   return (
      <div className="grid gap-4">
         <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-body font-semibold outline-none`}>
            Review
         </h3>
         <ol className="m-0 grid gap-4 p-0">
            {finals.map((question, index) => {
               const localAnswer = local[question.question_id];
               const answer = [...answers].reverse().find((item) => item.question_id === question.question_id);
               const answerChoiceIds = answer?.choice_ids ?? localAnswer?.choiceIds ?? [];
               const answerCorrect = answer?.correct ?? localAnswer?.correct ?? null;
               const answerExplanation = answer?.explanation ?? localAnswer?.explanation ?? null;
               const state = play.detail?.question_states.find((item) => item.question_id === question.question_id);
               const review = reviews.find((item) => item.question_id === question.question_id);
               const correctIds = review?.correct_choice_ids ?? localAnswer?.revealedIds ?? [];
               return (
                  <li key={question.question_id} className="list-none rounded-md border border-border p-3">
                     <p className="m-0 text-body font-semibold">
                        {index + 1}. {question.stem}
                     </p>
                     <p className="m-0 mt-2 text-body">
                        Your answer: {answerChoiceIds.length > 0 ? question.candidate_answers.filter((c) => answerChoiceIds.includes(c.id)).map((c) => c.text).join("; ") : "Not answered"}
                        {answerCorrect !== null ? <> — {answerCorrect ? "Correct" : "Not correct"}</> : ""}
                        {state?.first_submission_correct === false ? " (not correct first time)" : ""}
                     </p>
                     {correctIds.length > 0 ? <p className="m-0 mt-1 text-body">The answer: {question.candidate_answers.filter((c) => correctIds.includes(c.id)).map((c) => c.text).join("; ")}</p> : null}
                     {(review?.explanation ?? answerExplanation) ? <p className="m-0 mt-1 text-body text-muted-foreground">{review?.explanation ?? answerExplanation}</p> : null}
                  </li>
               );
            })}
         </ol>
         <div>
            <Button type="button" variant="outline" className="min-h-11" onClick={onBack}>
               Back
            </Button>
         </div>
      </div>
   );
}
