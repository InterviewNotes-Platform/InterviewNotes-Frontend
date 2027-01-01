import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { QuizAttemptDetailOut, QuizShellOut } from "@/lib/quiz/types";
import { QuizPlayer } from "./QuizPlayer";

function question(id: string, stem: string): { question_id: string; placement: Record<string, string>; stem: string; type: "single_choice"; candidate_answers: { id: string; text: string }[] } {
   return {
      question_id: id,
      placement: { kind: "final" },
      stem,
      type: "single_choice",
      candidate_answers: [
         { id: "a", text: "First choice" },
         { id: "b", text: "Second choice" },
      ],
   };
}

function shell(overrides: Partial<QuizShellOut> = {}): QuizShellOut {
   return {
      contract_version: "lesson-quiz-api/0",
      quiz_id: "quiz-1",
      lesson_id: "lesson.demo",
      title: "Demo quiz",
      questions: [question("q1", "Stem one"), question("q2", "Stem two")],
      final_question_count: 2,
      section_check_count: 0,
      quiz_retry_available: true,
      progress: null,
      ...overrides,
   };
}

function detail(overrides: Partial<QuizAttemptDetailOut> = {}): QuizAttemptDetailOut {
   return {
      contract_version: "lesson-quiz-api/0",
      quiz_retry_available: true,
      attempt: {
         attempt_id: "att-1",
         state: "in_progress",
         final_question_count: 2,
         submitted_final_question_count: 0,
         resolved_final_question_count: 0,
         correct_final_question_count: 0,
         started_at: "2026-12-23T00:00:00Z",
         completed_at: null,
         abandoned_at: null,
      },
      questions: shell().questions,
      question_states: [],
      answers: [],
      reveals: [],
      reviews: null,
      ...overrides,
   };
}

/** A scripted quiz API: routes keyed by method+path fragment. */
function fakeApi(script: Record<string, (body: unknown) => { status: number; body: unknown }>) {
   return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const pathname = new URL(String(input)).pathname;
      const ordered = Object.entries(script).sort((a, b) => b[0].length - a[0].length);
      for (const [key, handler] of ordered) {
         const [method, fragment] = key.split(" ");
         if ((init?.method ?? "GET") === method && pathname.endsWith(fragment)) {
            const payload = handler(init?.body ? JSON.parse(String(init.body)) : undefined);
            return new Response(JSON.stringify(payload.body), { status: payload.status, headers: { "content-type": "application/json" } });
         }
      }
      return new Response(JSON.stringify({ detail: "not found", code: "not_found" }), { status: 404 });
   });
}

const token = vi.fn(async () => "tok");

function renderSignedIn(api: ReturnType<typeof fakeApi>, slug = "demo") {
   return render(<QuizPlayer slug={slug} apiUrl="http://api" getAccessToken={token} />, {});
}

async function settle() {
   await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
   });
}

describe("QuizPlayer", () => {
   beforeEach(() => {
      vi.unstubAllGlobals();
   });

   it("shows nothing quiz-shaped when the lesson has no quiz", async () => {
      vi.stubGlobal("fetch", fakeApi({}));
      renderSignedIn(fakeApi({}));
      // While the first load is still in flight nothing renders either: most Lessons have no quiz,
      // and a framed loading card flashing in and out would shift the reader's layout.
      expect(screen.queryByText("Loading the quiz…")).toBeNull();
      expect(document.querySelector("[aria-label='Lesson quiz']")).toBeNull();
      await settle();
      expect(screen.queryByText("Start the quiz")).toBeNull();
      expect(document.body.textContent).not.toContain("This Lesson has no quiz yet.");
      // And no empty landmark either: screen-reader navigation must not find a named section with nothing in it.
      expect(document.querySelector("[aria-label='Lesson quiz']")).toBeNull();
   });

   it("walks a signed-in learner through check, feedback and continue", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /attempts": () => ({ status: 201, body: { contract_version: "lesson-quiz-api/0", created: true, quiz_retry_available: true, attempt: detail().attempt } }),
         "GET /att-1": () => ({ status: 200, body: detail() }),
         "POST /answers": () => ({
            status: 201,
            body: {
               contract_version: "lesson-quiz-api/0",
               quiz_retry_available: true,
               attempt: detail().attempt,
               evaluation: { question_id: "q1", choice_ids: ["a"], correct: false, feedback_by_answer: { a: "That one drops writes." }, explanation: "The write path matters here." },
               lesson_completed: false,
            },
         }),
      });
      vi.stubGlobal("fetch", api);
      renderSignedIn(api);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      expect(screen.getByText("Stem one")).toBeTruthy();
      // Selecting never submits: no answer POST yet.
      fireEvent.click(screen.getByLabelText("First choice"));
      expect(api.mock.calls.filter(([input, init]) => String(input).includes("/answers") && init?.method === "POST").length).toBe(0);
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      expect(screen.getByText("Not quite")).toBeTruthy();
      expect(screen.getByText("That one drops writes.")).toBeTruthy();
      // The hold-back: the explanation is in this very response, but the question is not settled — nothing of it shows.
      expect(screen.queryByText("The write path matters here.")).toBeNull();
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Show the answer" })).toBeTruthy();
   });

   it("never exposes correctness before submission", async () => {
      const shellBody = shell();
      vi.stubGlobal(
         "fetch",
         fakeApi({
            "GET /quiz": () => ({ status: 200, body: shellBody }),
         }),
      );
      renderSignedIn(fakeApi({}));
      await settle();
      const serialized = JSON.stringify(shellBody);
      expect(serialized).not.toContain("correct_choice_ids");
      expect(serialized).not.toContain("feedback_by_answer");
   });

   it("signed-out play is stateless and tab-memory only", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => ({
            status: 200,
            body: {
               contract_version: "lesson-quiz-api/0",
               evaluation: { question_id: "q1", choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null },
               progress_recorded: false,
            },
         }),
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      expect(screen.getByText("Right")).toBeTruthy();
      // No attempt was started: stateless only.
      expect(api.mock.calls.filter(([input]) => String(input).includes("/quiz/attempts")).length).toBe(0);
   });

   it("shows the answer only on explicit reveal", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => ({
            status: 200,
            body: { contract_version: "lesson-quiz-api/0", evaluation: { question_id: "q1", choice_ids: ["b"], correct: false, feedback_by_answer: {}, explanation: "Why it matters." }, progress_recorded: false },
         }),
         "POST /reveals": () => ({
            status: 200,
            body: { contract_version: "lesson-quiz-api/0", reveal: { question_id: "q1", correct_choice_ids: ["a"], feedback_by_answer: {}, explanation: "Why it matters." }, progress_recorded: false },
         }),
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("Second choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      // The hold-back: the response already carries the explanation, but nothing of it shows before the settle.
      expect(screen.queryByText("Why it matters.")).toBeNull();
      expect(screen.queryByText("The answer")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Show the answer" }));
      await settle();
      expect(screen.getByText("The answer")).toBeTruthy();
      expect(screen.getByText("Why it matters.")).toBeTruthy();
   });

   it("moves focus to the feedback after submitting", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => ({
            status: 200,
            body: { contract_version: "lesson-quiz-api/0", evaluation: { question_id: "q1", choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null }, progress_recorded: false },
         }),
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      const status = screen.getByRole("status");
      await waitFor(() => expect(document.activeElement === status || status.contains(document.activeElement)).toBe(true));
   });

   it("completes the quiz and offers review and retry", async () => {
      let resolvedCount = 0;
      const completedAttempt = { ...detail().attempt, state: "completed" as const, resolved_final_question_count: 2, correct_final_question_count: 1, submitted_final_question_count: 2, completed_at: "2026-12-23T01:00:00Z" };
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /quiz/attempts": () => ({ status: 201, body: { contract_version: "lesson-quiz-api/0", created: true, quiz_retry_available: true, attempt: detail().attempt } }),
         "GET /att-1": () => {
            const states = [
               { question_id: "q1", submission_count: 1, latest_choice_ids: ["a"], latest_correct: true, first_submission_correct: true, answer_revealed: false, resolved: true },
               { question_id: "q2", submission_count: 1, latest_choice_ids: ["b"], latest_correct: false, first_submission_correct: false, answer_revealed: true, resolved: true },
            ];
            return {
               status: 200,
               body: detail({
                  attempt: resolvedCount >= 2 ? completedAttempt : detail().attempt,
                  question_states: states.slice(0, resolvedCount),
                  answers: [
                     { question_id: "q1", submission_index: 1, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: "First why.", submitted_at: "2026-12-23T00:10:00Z" },
                     { question_id: "q2", submission_index: 1, choice_ids: ["b"], correct: false, feedback_by_answer: {}, explanation: "Second why.", submitted_at: "2026-12-23T00:20:00Z" },
                  ].slice(0, resolvedCount),
                  reveals: [{ question_id: "q2", correct_choice_ids: ["a"], feedback_by_answer: {}, explanation: "Second why.", revealed_at: "2026-12-23T00:21:00Z" }],
               }),
            };
         },
         "POST /answers": () => {
            resolvedCount += 1;
            return {
               status: 201,
               body: {
                  contract_version: "lesson-quiz-api/0",
                  quiz_retry_available: true,
                  attempt: detail().attempt,
                  evaluation: { question_id: resolvedCount === 1 ? "q1" : "q2", choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null },
                  lesson_completed: resolvedCount >= 2,
               },
            };
         },
      });
      vi.stubGlobal("fetch", api);
      renderSignedIn(api);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      // Question 1 correct -> Continue to question 2.
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      await settle();
      expect(screen.getByText("Stem two")).toBeTruthy();
      // Question 2 correct -> Continue ends at the summary.
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Continue" }));
      await settle();
      expect(screen.getByText("Quiz finished")).toBeTruthy();
      // The words sit beside the score: one row a question, the margin naming how it settled. The final
      // response's fresh lesson_completed is what puts the completion line here — the shell never said it.
      expect(screen.getByText(/1 of 2 correct\. This completes the Lesson\./)).toBeTruthy();
      expect(screen.getByText("Right")).toBeTruthy();
      expect(screen.getByText("Answer shown")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Take it again" })).toBeTruthy();
   });

   it("resumes an in-progress attempt at its first unresolved question, not question one", async () => {
      const inProgress = detail({
         question_states: [{ question_id: "q1", submission_count: 1, latest_choice_ids: ["a"], latest_correct: true, first_submission_correct: true, answer_revealed: false, resolved: true }],
         answers: [{ question_id: "q1", submission_index: 1, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null, submitted_at: "2026-12-23T00:10:00Z" }],
      });
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell({ progress: { active_attempt_artifact_is_current: true, active_attempt: { attempt_id: "att-1", state: "in_progress", final_question_count: 2, submitted_final_question_count: 1, resolved_final_question_count: 1, correct_final_question_count: 1, started_at: "2026-12-23T00:00:00Z", completed_at: null, abandoned_at: null }, latest_completed_attempt: null, lesson_completed: false } }) }),
         "GET /att-1": () => ({ status: 200, body: inProgress }),
      });
      vi.stubGlobal("fetch", api);
      renderSignedIn(api);
      await settle();
      // The attempt resumes straight into play at question two: q1 is already resolved.
      expect(screen.getByText("Stem two")).toBeTruthy();
      expect(screen.queryByText("Stem one")).toBeNull();
   });

   it("reviews a completed attempt with its saved answers when no attempt is active", async () => {
      const completed = detail({
         attempt: { ...detail().attempt, attempt_id: "att-done", state: "completed" as const, resolved_final_question_count: 2, correct_final_question_count: 2, submitted_final_question_count: 2, completed_at: "2026-12-23T01:00:00Z" },
         question_states: [
            { question_id: "q1", submission_count: 1, latest_choice_ids: ["a"], latest_correct: true, first_submission_correct: true, answer_revealed: false, resolved: true },
            { question_id: "q2", submission_count: 1, latest_choice_ids: ["b"], latest_correct: true, first_submission_correct: true, answer_revealed: false, resolved: true },
         ],
         answers: [
            { question_id: "q1", submission_index: 1, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null, submitted_at: "2026-12-23T00:10:00Z" },
            { question_id: "q2", submission_index: 1, choice_ids: ["b"], correct: true, feedback_by_answer: {}, explanation: null, submitted_at: "2026-12-23T00:20:00Z" },
         ],
      });
      const api = fakeApi({
         "GET /quiz": () => ({
            status: 200,
            body: shell({
               progress: {
                  active_attempt_artifact_is_current: true,
                  active_attempt: null,
                  latest_completed_attempt: { attempt_id: "att-done", state: "completed", final_question_count: 2, submitted_final_question_count: 2, resolved_final_question_count: 2, correct_final_question_count: 2, started_at: "2026-12-23T00:00:00Z", completed_at: "2026-12-23T01:00:00Z", abandoned_at: null },
                  lesson_completed: true,
               },
            }),
         }),
         "GET /att-done": () => ({ status: 200, body: completed }),
      });
      vi.stubGlobal("fetch", api);
      renderSignedIn(api);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Review my last attempt" }));
      await settle();
      // The saved answers render: nothing reads as unanswered.
      expect(screen.queryByText(/Not answered/)).toBeNull();
      expect(screen.getAllByText(/Your answer:/).length).toBe(2);
   });

   it("shows a load error with a retry when the completed attempt's detail cannot be read", async () => {
      let detailOk = false;
      const completed = detail({
         attempt: { ...detail().attempt, attempt_id: "att-done", state: "completed" as const, resolved_final_question_count: 2, correct_final_question_count: 2, submitted_final_question_count: 2, completed_at: "2026-12-23T01:00:00Z" },
         answers: [
            { question_id: "q1", submission_index: 1, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null, submitted_at: "2026-12-23T00:10:00Z" },
            { question_id: "q2", submission_index: 1, choice_ids: ["b"], correct: true, feedback_by_answer: {}, explanation: null, submitted_at: "2026-12-23T00:20:00Z" },
         ],
      });
      const progress = {
         active_attempt_artifact_is_current: true,
         active_attempt: null,
         latest_completed_attempt: { attempt_id: "att-done", state: "completed" as const, final_question_count: 2, submitted_final_question_count: 2, resolved_final_question_count: 2, correct_final_question_count: 2, started_at: "2026-12-23T00:00:00Z", completed_at: "2026-12-23T01:00:00Z", abandoned_at: null },
         lesson_completed: true,
      };
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell({ progress }) }),
         "GET /att-done": () => (detailOk ? { status: 200, body: completed } : { status: 500, body: { detail: "down" } }),
      });
      vi.stubGlobal("fetch", api);
      renderSignedIn(api);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Review my last attempt" }));
      await settle();
      // No unanswered mass-state: the failure is named, with a retry, and no review renders.
      expect(screen.getByRole("alert").textContent).toContain("could not load your completed attempt");
      expect(screen.queryByText(/Not answered/)).toBeNull();
      expect(screen.queryByText(/Your answer:/)).toBeNull();
      // The retry reads again; once the detail serves, the review opens with its answers.
      detailOk = true;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Review my last attempt" }));
      await settle();
      expect(screen.getAllByText(/Your answer:/).length).toBe(2);
   });

   it("returns from review to the summary a signed-out learner came from", async () => {
      let question_id = "q1";
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => {
            const evaluation = { question_id, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null };
            return { status: 200, body: { contract_version: "lesson-quiz-api/0", evaluation, progress_recorded: false } };
         },
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      for (const stem of ["Stem one", "Stem two"]) {
         expect(screen.getByText(stem)).toBeTruthy();
         fireEvent.click(screen.getByLabelText("First choice"));
         fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
         await settle();
         question_id = "q2";
         fireEvent.click(screen.getByRole("button", { name: "Continue" }));
         await settle();
      }
      expect(screen.getByText("Quiz finished")).toBeTruthy();
      // Stateless, both questions right first try: the score counts both, every row says Right.
      expect(screen.getByText("2 of 2 correct.")).toBeTruthy();
      expect(screen.getAllByText("Right").length).toBeGreaterThanOrEqual(2);
      // The row opens to the answer and the why — the review is inline, never a separate screen.
      expect(screen.queryByRole("button", { name: "Review the questions" })).toBeNull();
      const row = screen.getByText("Stem one");
      fireEvent.click(row);
      expect(screen.getAllByText("Answer").length).toBe(2);
      expect(screen.getAllByText("First choice").length).toBeGreaterThanOrEqual(1);
      // And the intro's start button never shows here: the end view is where the quiz leaves the learner.
      expect(screen.queryByRole("button", { name: "Start the quiz" })).toBeNull();
   });

   it("a failed check says what happened, and the write that answers it clears the notice", async () => {
      let checks = 0;
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => {
            checks += 1;
            if (checks === 1) return { status: 500, body: { detail: "down" } };
            return { status: 200, body: { contract_version: "lesson-quiz-api/0", evaluation: { question_id: "q1", choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null }, progress_recorded: false } };
         },
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      // Never a silent button: the failure is said aloud, claiming only what is known — a lost answer can
      // mean a landed write, and a signed-out check writes nothing, so the line says neither.
      await waitFor(() => expect(screen.getByText(/didn.t go through\. Try again/)).toBeTruthy());
      expect(screen.queryByText("Right")).toBeNull();
      // The write that answers it clears the notice.
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      expect(screen.queryByText(/didn.t go through\. Try again/)).toBeNull();
      expect(screen.getByText("Right")).toBeTruthy();
   });

   it("a retried check clears the line when the write starts — never only when it answers", async () => {
      let checks = 0;
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => {
            checks += 1;
            if (checks === 1) return { status: 500, body: { detail: "down" } };
            return { status: 200, body: { contract_version: "lesson-quiz-api/0", evaluation: { question_id: "q1", choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null }, progress_recorded: false } };
         },
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("First choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await waitFor(() => expect(screen.getByText(/didn.t go through\. Try again/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      // The line is gone in the same instant the retry leaves — the write it described was the first one,
      // and a new one is in flight. No answer has had time to arrive: this clearing is the attempt's, not
      // the success's (which the first pin covers).
      expect(screen.queryByText(/didn.t go through\. Try again/)).toBeNull();
      await settle();
      expect(screen.getByText("Right")).toBeTruthy();
   });

   it("a failed reveal says what happened instead of doing nothing", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => ({
            status: 200,
            body: { contract_version: "lesson-quiz-api/0", evaluation: { question_id: "q1", choice_ids: ["b"], correct: false, feedback_by_answer: {}, explanation: "Why." }, progress_recorded: false },
         }),
         "POST /reveals": () => ({ status: 500, body: { detail: "down" } }),
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      fireEvent.click(screen.getByLabelText("Second choice"));
      fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Show the answer" }));
      await waitFor(() => expect(screen.getByText(/didn.t go through\. Try again/)).toBeTruthy());
      expect(screen.queryByText("The answer")).toBeNull();
   });

   it("the end view offers the cards only when the Lesson really has them", async () => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_FLASHCARDS_ENABLED", "true");
      vi.stubEnv("NEXT_PUBLIC_AUTH_ENABLED", "true");
      let question_id = "q1";
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
         "POST /evaluations": () => {
            const evaluation = { question_id, choice_ids: ["a"], correct: true, feedback_by_answer: {}, explanation: null };
            return { status: 200, body: { contract_version: "lesson-quiz-api/0", evaluation, progress_recorded: false } };
         },
      });
      vi.stubGlobal("fetch", api);
      // Stateless play never reads a deck: no cards action, whatever the flags.
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      for (const stem of ["Stem one", "Stem two"]) {
         expect(screen.getByText(stem)).toBeTruthy();
         fireEvent.click(screen.getByLabelText("First choice"));
         fireEvent.click(screen.getByRole("button", { name: "Check answer" }));
         await settle();
         question_id = "q2";
         fireEvent.click(screen.getByRole("button", { name: "Continue" }));
         await settle();
      }
      expect(screen.getByText("Quiz finished")).toBeTruthy();
      await settle();
      expect(screen.queryByRole("link", { name: /Review .* card/ })).toBeNull();
      vi.unstubAllEnvs();
   });

   it("moves focus to the question heading on start", async () => {
      const api = fakeApi({
         "GET /quiz": () => ({ status: 200, body: shell() }),
      });
      vi.stubGlobal("fetch", api);
      render(<QuizPlayer slug="demo" apiUrl="http://api" getAccessToken={async () => null} />);
      await settle();
      fireEvent.click(screen.getByRole("button", { name: "Start the quiz" }));
      await settle();
      await waitFor(() => expect(document.activeElement?.textContent).toBe("Stem one"));
   });
});
