/**
 * A typed browser client for the `lesson-quiz-api/0` routes. A shell in the practice-workspace
 * pattern: it sends the user's bearer token when there is one (signed-out visitors may take
 * Free-Lesson quizzes statelessly), stores nothing, and decides nothing about availability —
 * entitlement is the server's. Correctness is never evaluated client-side.
 */

import type {
   QuizAbandonAttemptOut,
   QuizAttemptDetailOut,
   QuizAttemptRevealOut,
   QuizShellOut,
   QuizStartAttemptOut,
   QuizStatelessEvaluationOut,
   QuizStatelessRevealOut,
   QuizSubmitAnswerOut,
} from "./types";

export const QUIZ_TIMEOUT_MS = 30_000;

export type QuizClientConfig = {
   baseUrl: string;
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
};

export type QuizResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "notFound" }
   | { status: "disabled" }
   | { status: "failed"; httpStatus: number; code: string | null }
   | { status: "unavailable"; cause: "transport" | "timeout" | "upstream" | "malformed" | "aborted" };

export type RequestOptions = { signal?: AbortSignal };

function isObject(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null;
}

async function readJson<T>(response: Response, guard: (value: unknown) => value is T): Promise<{ ok: true; data: T } | { ok: false }> {
   try {
      const body: unknown = await response.json();
      return guard(body) ? { ok: true, data: body } : { ok: false };
   } catch {
      return { ok: false };
   }
}

const isStringArray = (value: unknown): value is string[] => Array.isArray(value) && value.every((item) => typeof item === "string");

function isQuestion(value: unknown): boolean {
   return isObject(value) && typeof value.question_id === "string" && typeof value.stem === "string" && value.type === "single_choice" && Array.isArray(value.candidate_answers);
}

function isAttemptSummary(value: unknown): boolean {
   return isObject(value) && typeof value.attempt_id === "string" && typeof value.state === "string" && typeof value.final_question_count === "number";
}

export function isQuizShell(value: unknown): value is QuizShellOut {
   return isObject(value) && typeof value.quiz_id === "string" && typeof value.lesson_id === "string" && Array.isArray(value.questions) && value.questions.every(isQuestion) && typeof value.final_question_count === "number";
}

export function isStartAttempt(value: unknown): value is QuizStartAttemptOut {
   return isObject(value) && isObject(value.attempt) && isAttemptSummary(value.attempt);
}

function isEvaluation(value: unknown): boolean {
   return isObject(value) && typeof value.question_id === "string" && isStringArray(value.choice_ids) && typeof value.correct === "boolean" && isObject(value.feedback_by_answer);
}

export function isSubmitAnswer(value: unknown): value is QuizSubmitAnswerOut {
   return isObject(value) && isObject(value.attempt) && isEvaluation(value.evaluation);
}

export function isAttemptDetail(value: unknown): value is QuizAttemptDetailOut {
   return isObject(value) && isObject(value.attempt) && Array.isArray(value.questions) && value.questions.every(isQuestion) && Array.isArray(value.question_states);
}

export function isAttemptReveal(value: unknown): value is QuizAttemptRevealOut {
   return isObject(value) && isObject(value.attempt) && isObject(value.reveal) && isStringArray((value.reveal as Record<string, unknown>).correct_choice_ids);
}

export function isAbandonAttempt(value: unknown): value is QuizAbandonAttemptOut {
   return isObject(value) && isObject(value.attempt) && isAttemptSummary(value.attempt);
}

export function isStatelessEvaluation(value: unknown): value is QuizStatelessEvaluationOut {
   return isObject(value) && isEvaluation(value.evaluation);
}

export function isStatelessReveal(value: unknown): value is QuizStatelessRevealOut {
   return isObject(value) && isObject(value.reveal) && isStringArray((value.reveal as Record<string, unknown>).correct_choice_ids);
}

const IDEMPOTENCY_ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";

/** A fresh Idempotency-Key for one answer submission (16–64 of the contract alphabet). */
export function quizIdempotencyKey(): string {
   const random = new Uint8Array(32);
   crypto.getRandomValues(random);
   return [...random].map((byte) => IDEMPOTENCY_ALPHABET[byte % 64]).join("");
}

export function createQuizClient(config: QuizClientConfig) {
   const timeoutMs = config.timeoutMs ?? QUIZ_TIMEOUT_MS;
   const fetcher = config.fetch ?? fetch;

   async function call<T>(
      method: string,
      path: string,
      options: RequestOptions & { body?: unknown; key?: string; empty?: boolean } = {},
      guard: (value: unknown) => value is T,
   ): Promise<QuizResult<T>> {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      const outer = options.signal;
      const abort = () => controller.abort();
      outer?.addEventListener("abort", abort);
      try {
         const token = await config.getAccessToken();
         const headers: Record<string, string> = {};
         if (token) headers.Authorization = `Bearer ${token}`;
         if (options.body !== undefined) headers["content-type"] = "application/json";
         if (options.key) headers["Idempotency-Key"] = options.key;
         const response = await fetcher(`${config.baseUrl}${path}`, {
            method,
            headers,
            body: options.body === undefined ? undefined : JSON.stringify(options.body),
            signal: controller.signal,
         });
         if (response.status === 401) return { status: "unauthenticated" };
         if (response.status === 404) return { status: "notFound" };
         if (response.status === 403) return { status: "disabled" };
         if (!response.ok) {
            let code: string | null = null;
            try {
               const body: unknown = await response.json();
               if (isObject(body) && typeof body.code === "string") code = body.code;
            } catch {
               // the code is a nicety; the HTTP status already decides the handling
            }
            return { status: "failed", httpStatus: response.status, code };
         }
         const parsed = await readJson(response, guard);
         return parsed.ok ? { status: "ok", data: parsed.data } : { status: "unavailable", cause: "malformed" };
      } catch (error) {
         if (error instanceof DOMException && error.name === "AbortError") {
            return outer?.aborted ? { status: "unavailable", cause: "aborted" } : { status: "unavailable", cause: "timeout" };
         }
         return { status: "unavailable", cause: "transport" };
      } finally {
         clearTimeout(timer);
         outer?.removeEventListener("abort", abort);
      }
   }

   const quizPath = (slug: string, tail = "") => `/catalog/items/lesson/${encodeURIComponent(slug)}/quiz${tail}`;

   return {
      shell: (slug: string, options: RequestOptions = {}) => call("GET", quizPath(slug), options, isQuizShell),
      startAttempt: (slug: string, options: RequestOptions = {}) => call("POST", quizPath(slug, "/attempts"), { ...options, empty: true }, isStartAttempt),
      detail: (slug: string, attemptId: string, options: RequestOptions = {}) => call("GET", quizPath(slug, `/attempts/${encodeURIComponent(attemptId)}`), options, isAttemptDetail),
      submitAnswer: (slug: string, attemptId: string, questionId: string, choiceIds: string[], key: string, options: RequestOptions = {}) =>
         call("POST", quizPath(slug, `/attempts/${encodeURIComponent(attemptId)}/answers`), { ...options, body: { question_id: questionId, choice_ids: choiceIds }, key }, isSubmitAnswer),
      revealAnswer: (slug: string, attemptId: string, questionId: string, options: RequestOptions = {}) =>
         call("POST", quizPath(slug, `/attempts/${encodeURIComponent(attemptId)}/questions/${encodeURIComponent(questionId)}/reveal`), { ...options, empty: true }, isAttemptReveal),
      abandon: (slug: string, attemptId: string, options: RequestOptions = {}) => call("POST", quizPath(slug, `/attempts/${encodeURIComponent(attemptId)}/abandon`), { ...options, empty: true }, isAbandonAttempt),
      evaluateStateless: (slug: string, questionId: string, choiceIds: string[], options: RequestOptions = {}) =>
         call("POST", quizPath(slug, "/evaluations"), { ...options, body: { question_id: questionId, choice_ids: choiceIds } }, isStatelessEvaluation),
      revealStateless: (slug: string, questionId: string, options: RequestOptions = {}) =>
         call("POST", quizPath(slug, "/reveals"), { ...options, body: { question_id: questionId } }, isStatelessReveal),
   };
}

export type QuizClient = ReturnType<typeof createQuizClient>;
