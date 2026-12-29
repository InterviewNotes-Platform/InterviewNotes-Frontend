"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { createQuizClient, quizIdempotencyKey, type QuizClient } from "@/lib/quiz/client";
import type { QuizAttemptDetailOut, QuizPublicQuestionOut, QuizShellOut } from "@/lib/quiz/types";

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
         local: Record<string, { correct: boolean; choiceIds: string[]; explanation: string | null; feedbackByAnswer: Record<string, string>; revealedIds: string[] | null }>;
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
      setPlay({ kind: "ready", shell: shell.data, detail, index: resumeIndex, selection: [], feedback: null, submitting: false, phase: detail && detail.attempt.state === "in_progress" ? "playing" : "intro", local: {} });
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
               update({ detail: detail.data, phase: "playing", index: firstUnresolved(detail.data), feedback: null, selection: [] });
               requestAnimationFrame(() => headingRef.current?.focus());
               return;
            }
         }
         update({});
         setPlay((current) => (current.kind === "ready" ? { kind: "error", message: "We could not start the quiz. You can try again." } : current));
      } else {
         // A fresh signed-out attempt starts empty: carrying the previous attempt's answers or reveals
         // forward would show the learner answers they never gave this time.
         update({ phase: "playing", index: 0, feedback: null, selection: [], local: {} });
         requestAnimationFrame(() => headingRef.current?.focus());
      }
   }, [play, signedIn, client, slug, update]);

   const submit = useCallback(async () => {
      if (play.kind !== "ready" || play.submitting) return;
      const question = questionAt(play.shell, play.detail, play.index);
      if (!question || play.selection.length === 0) return;
      update({ submitting: true });
      if (signedIn && play.detail) {
         const answered = await client.submitAnswer(slug, play.detail.attempt.attempt_id, question.question_id, play.selection, quizIdempotencyKey());
         if (answered.status !== "ok") {
            update({ submitting: false });
            return;
         }
         const evaluation = answered.data.evaluation;
         const detail = await client.detail(slug, play.detail.attempt.attempt_id);
         update({
            submitting: false,
            detail: detail.status === "ok" ? detail.data : play.detail,
            feedback: { correct: evaluation.correct, chosenIds: evaluation.choice_ids, feedbackByAnswer: evaluation.feedback_by_answer, explanation: evaluation.explanation, revealed: null },
         });
      } else {
         const answered = await client.evaluateStateless(slug, question.question_id, play.selection);
         if (answered.status !== "ok") {
            update({ submitting: false });
            return;
         }
         const evaluation = answered.data.evaluation;
         update({
            submitting: false,
            feedback: { correct: evaluation.correct, chosenIds: evaluation.choice_ids, feedbackByAnswer: evaluation.feedback_by_answer, explanation: evaluation.explanation, revealed: null },
            local: { ...play.local, [question.question_id]: { correct: evaluation.correct, choiceIds: evaluation.choice_ids, explanation: evaluation.explanation, feedbackByAnswer: evaluation.feedback_by_answer, revealedIds: play.local[question.question_id]?.revealedIds ?? null } },
         });
      }
   }, [play, signedIn, client, slug, update]);

   const showAnswer = useCallback(async () => {
      if (play.kind !== "ready") return;
      const question = questionAt(play.shell, play.detail, play.index);
      if (!question || !play.feedback) return;
      if (signedIn && play.detail) {
         const revealed = await client.revealAnswer(slug, play.detail.attempt.attempt_id, question.question_id);
         if (revealed.status !== "ok") return;
         const detail = await client.detail(slug, play.detail.attempt.attempt_id);
         update({ detail: detail.status === "ok" ? detail.data : play.detail, feedback: { ...play.feedback, revealed: revealed.data.reveal.correct_choice_ids, explanation: revealed.data.reveal.explanation ?? play.feedback.explanation, feedbackByAnswer: revealed.data.reveal.feedback_by_answer } });
      } else {
         const revealed = await client.revealStateless(slug, question.question_id);
         if (revealed.status !== "ok") return;
         update({
            feedback: { ...play.feedback, revealed: revealed.data.reveal.correct_choice_ids, explanation: revealed.data.reveal.explanation ?? play.feedback.explanation, feedbackByAnswer: revealed.data.reveal.feedback_by_answer },
            local: { ...play.local, [question.question_id]: { correct: play.local[question.question_id]?.correct ?? false, choiceIds: play.local[question.question_id]?.choiceIds ?? play.feedback.chosenIds, explanation: revealed.data.reveal.explanation ?? play.feedback.explanation, feedbackByAnswer: revealed.data.reveal.feedback_by_answer, revealedIds: revealed.data.reveal.correct_choice_ids } },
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
                  Best completed attempt: {latestCompleted.correct_final_question_count} of {latestCompleted.final_question_count} correct.{lessonCompleted ? " Lesson complete." : ""}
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

   if (phase === "summary" && attempt) {
      return (
         <div className="grid gap-3">
            <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-body font-semibold outline-none`}>
               Quiz complete
            </h3>
            <p className="m-0 text-body">
               {attempt.correct_final_question_count} of {attempt.final_question_count} correct.
            </p>
            {lessonCompleted ? <p className="m-0 text-supporting text-muted-foreground">This completes the Lesson.</p> : null}
            <div className="flex flex-wrap gap-3">
               <Button type="button" variant="outline" className="min-h-11" onClick={() => update({ phase: "review", reviewFrom: "summary" })}>
                  Review the questions
               </Button>
               <Button type="button" variant="outline" className="min-h-11" onClick={() => void start()}>
                  Retry the quiz
               </Button>
            </div>
         </div>
      );
   }

   if (phase === "summary" && !attempt) {
      const correctCount = finals.filter((question) => play.local[question.question_id]?.correct === true).length;
      return (
         <div className="grid gap-3">
            <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-body font-semibold outline-none`}>
               Quiz complete
            </h3>
            <p className="m-0 text-body">
               {correctCount} of {finals.length} correct.
            </p>
            <p className="m-0 text-supporting text-muted-foreground">Signed-out attempts stay in this tab and never become account progress.</p>
            <div className="flex flex-wrap gap-3">
               <Button type="button" variant="outline" className="min-h-11" onClick={() => update({ phase: "review", reviewFrom: "summary" })}>
                  Review the questions
               </Button>
               <Button type="button" variant="outline" className="min-h-11" onClick={() => void start()}>
                  Retry the quiz
               </Button>
            </div>
         </div>
      );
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
         <h3 ref={headingRef} tabIndex={-1} className={`m-0 ${SERIF} text-body font-semibold outline-none`}>
            {question.stem}
         </h3>
         <fieldset className="m-0 grid gap-2 border-0 p-0" disabled={play.submitting || (feedback !== null && feedback.correct)}>
            <legend className="sr-only">Choose one answer</legend>
            {question.candidate_answers.map((candidate) => (
               <label key={candidate.id} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-md border border-border p-3 has-checked:border-primary has-checked:bg-primary/5">
                  <input
                     type="radio"
                     name={`quiz-${question.question_id}`}
                     value={candidate.id}
                     checked={play.selection.includes(candidate.id)}
                     onChange={() => update({ selection: [candidate.id] })}
                     className="mt-1 h-4 w-4"
                  />
                  <span className="text-body">{candidate.text}</span>
               </label>
            ))}
         </fieldset>

         {feedback ? (
            <div ref={feedbackRef} tabIndex={-1} role="status" className="grid gap-2 rounded-md border border-border bg-background p-3 outline-none">
               <p className="m-0 text-body font-semibold">{feedback.correct ? "Correct." : "Not quite."}</p>
               {feedback.chosenIds.map((id) => feedback.feedbackByAnswer[id]).filter(Boolean).map((text, index) => (
                  <p key={index} className="m-0 text-body">{text}</p>
               ))}
               {feedback.explanation ? <p className="m-0 text-body text-muted-foreground">{feedback.explanation}</p> : null}
               {feedback.revealed ? (
                  <p className="m-0 text-body">
                     The answer:{" "}
                     {question.candidate_answers
                        .filter((candidate) => feedback.revealed!.includes(candidate.id))
                        .map((candidate) => candidate.text)
                        .join("; ")}
                  </p>
               ) : null}
            </div>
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
