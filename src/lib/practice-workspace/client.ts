/**
 * A typed client for the frozen M1 `/me/practice` contract (P9-T06). A shell: it sends the user's bearer token and
 * nothing else, stores nothing (no cookie, storage or URL state) and decides nothing about availability, which the
 * backend alone does. Later tasks add response guards for the routes their screens read; until then a body is trusted
 * only as far as `pending` checks (a JSON object or array), and every route's body is a model of the frozen manifest.
 */

import {
   IDEMPOTENCY_KEY_PATTERN,
   PRACTICE_PREFIX,
   ALL_ROUTES,
   isPracticeErrorCode,
   type PracticeErrorCode,
   type RouteDef,
   type RouteId,
} from "./contract";
import { isAssumption, isAttempt, isAttemptComparison, isChangedConstraintBaseline, isAttemptDetail, isAttemptListPage, isCheck, isClarificationReveal, isConsentOut, isConsentStatus, isDiagram, isEvaluation, isEvaluationBudget, isEvaluationHistory, isEvaluationResult, isHint, isNudge, isReference, isSelfReview, isStageWork, isSubmit, isTranscript, isTurn } from "./guards";
import type {AssumptionIn,
   AssumptionOut,
   AttemptComparisonOut,
   AttemptDetailOut,
   AttemptListPage,
   AttemptOut,
   CapabilityOut,
   ClarificationRevealOut,
   ConsentIn,
   ConsentOut,
   ConsentStatusOut,
   ConsentWithdrawIn,
   ConsentWithdrawOut,
   CreateAttemptIn,
   CheckOut,
   EvaluationBudgetOut,
   EvaluationOut,
   EvaluationResultOut,
   NudgeOut,
   DiagramOut,
   DiagramPutIn,
   HintOut,
   PreferenceIn,
   PreferenceOut,
   ReferenceOut,
   RevealIn,
   SelfReviewIn,
   SelfReviewOut,
   StagePatchIn,
   StageWorkOut,
   SubmitIn,
   SubmitOut,
   TurnIn,
   TranscriptOut,
   TurnOut,
   AttemptStatus,
   EvaluationHistoryOut,
} from "./types";

/** Browser-to-API timeout; a starting value, not a measurement (the prep client's). */
export const PRACTICE_TIMEOUT_MS = 60_000;

export type PracticeClientConfig = {
   /** The API origin as the browser reaches it. The caller supplies it; this module reads no environment. */
   baseUrl: string;
   /** The signed-in user's Supabase access token, or null when signed out. Called per request, never stored. */
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
};

/** What an error envelope `{detail, code, ...members}` carries that a screen may use. `detail` is never read. */
export type PracticeFailure = {
   status: "failed";
   httpStatus: number;
   /** The registered code, or null for a code this contract does not register. */
   code: PracticeErrorCode | null;
   currentVersion?: number;
   /** `consent_version_stale` and `ai_consent_required`: which document, and the version it now requires. */
   documentId?: string;
   requiredVersion?: string;
   retryAfterSeconds?: number;
   /** `changed_constraint_not_due`: the server's own wait before the release is due, in milliseconds. */
   retryAfterMs?: number;
   /** `ai_quota_exhausted`: which bound applies, and the reset time when the server knows it. */
   window?: "week" | "day" | "month" | "attempt";
   resetsAt?: string;
   fields?: { field: string; reason: string }[];
   /** 422 `graph_invalid`: machine rules and element IDs only, never learner text. */
   reasons?: { rule: string; elementId?: string }[];
   /** 409 `practice_attempts_not_comparable`: closed machine-readable refusal reasons only. */
   comparisonReasons?: string[];
};

/**
 * `ok`; signed out (401, or no token so nothing was sent); `disabled` (403 `practice_disabled`: the flag is off or the
 * caller is outside the rollout); `notFound` (404 `not_found`, which is also what an unimplemented route answers);
 * any other registered or unregistered refusal; or the service could not be used.
 */
export type PracticeResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "disabled" }
   | { status: "notFound" }
   | PracticeFailure
   | { status: "unavailable"; cause: "transport" | "timeout" | "upstream" | "malformed" | "aborted" };

/** What a call may be given besides its body: a signal that ends it when the screen that asked has been replaced (session change, unmount). */
export type RequestOptions = { signal?: AbortSignal };

type Reader<T> = (response: Response) => Promise<{ value: T } | null>;

function isObjectOrArray(body: unknown): boolean {
   return typeof body === "object" && body !== null;
}

/** A JSON object or array, nothing more; the owning task replaces it with a guard when a screen reads the route. */
function pending<T>(): Reader<T> {
   return async (response) => {
      try {
         const body: unknown = await response.json();
         return isObjectOrArray(body) ? { value: body as T } : null;
      } catch {
         return null;
      }
   };
}

/** A JSON body that `guard` accepts; anything else is malformed and never becomes state (P9-T13). */
function guarded<T>(guard: (body: unknown) => body is T): Reader<T> {
   return async (response) => {
      try {
         const body: unknown = await response.json();
         return guard(body) ? { value: body } : null;
      } catch {
         return null;
      }
   };
}

export function isCapability(body: unknown): body is CapabilityOut {
   if (typeof body !== "object" || body === null) return false;
   const value = body as Record<string, unknown>;
   const consent = value.consent as Record<string, unknown> | null | undefined;
   return (
      typeof value.practice_available === "boolean" &&
      typeof value.practice_ready === "boolean" &&
      typeof value.ai_available === "boolean" &&
      typeof value.voice_available === "boolean" &&
      (value.plan === "free" || value.plan === "premium" || value.plan === "unknown") &&
      typeof consent === "object" &&
      consent !== null &&
      typeof consent.practice_data === "string" &&
      typeof consent.practice_ai === "string"
   );
}

const capabilityReader: Reader<CapabilityOut> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isCapability(body) ? { value: body } : null;
   } catch {
      return null;
   }
};

const textReader: Reader<string> = async (response) => {
   try {
      return { value: await response.text() };
   } catch {
      return null;
   }
};

const noBody: Reader<void> = async () => ({ value: undefined });

const streamReader: Reader<ReadableStream<Uint8Array>> = async (response) => (response.body ? { value: response.body } : null);

function search(params: Record<string, string | number | undefined>): string {
   const query = new URLSearchParams();
   for (const [name, value] of Object.entries(params)) {
      if (value !== undefined && value !== "") query.append(name, String(value));
   }
   const text = query.toString();
   return text ? `?${text}` : "";
}

/** The path of a route with its parameters filled and encoded; a missing parameter is a programming error. */
export function pathOf(route: RouteDef, params: Record<string, string> = {}): string {
   return (
      PRACTICE_PREFIX +
      route.path.replace(/\{(\w+)\}/g, (_, name: string) => {
         const value = params[name];
         if (value === undefined) throw new Error(`missing path parameter ${name} for ${route.id}`);
         return encodeURIComponent(value);
      })
   );
}

/** A fresh `Idempotency-Key` (16 to 64 characters of `A-Za-z0-9_-`): a UUID's hyphens are allowed, so one fits. */
export function newIdempotencyKey(): string {
   const key = globalThis.crypto.randomUUID();
   if (!IDEMPOTENCY_KEY_PATTERN.test(key)) throw new Error("unusable idempotency key");
   return key;
}

type Call<T> = {
   route: RouteId;
   params?: Record<string, string>;
   query?: Record<string, string | number | undefined>;
   body?: unknown;
   key?: string;
   read: Reader<T>;
   signal?: AbortSignal;
};

/** A typed client for `/me/practice`; every method is one frozen M1 route. */
export function createPracticeClient(config: PracticeClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? PRACTICE_TIMEOUT_MS;

   async function call<T>({ route: id, params, query, body, key, read, signal }: Call<T>): Promise<PracticeResult<T>> {
      const route = ALL_ROUTES[id];
      if (signal?.aborted) return { status: "unavailable", cause: "aborted" };
      const token = await config.getAccessToken().catch(() => null);
      if (signal?.aborted) return { status: "unavailable", cause: "aborted" };
      if (!token) return { status: "unauthenticated" };

      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
         timedOut = true;
         controller.abort();
      }, timeoutMs);
      const onAbort = () => controller.abort();
      signal?.addEventListener("abort", onAbort, { once: true });
      try {
         const response = await doFetch(`${base}${pathOf(route, params)}${search(query ?? {})}`, {
            method: route.method,
            headers: {
               Authorization: `Bearer ${token}`,
               Accept: route.mediaType,
               ...(body === undefined ? {} : { "Content-Type": "application/json" }),
               ...(key === undefined ? {} : { "Idempotency-Key": key }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: "no-store",
            credentials: "omit",
            signal: controller.signal,
         });
         // A caller that was replaced while the request was in the air gets no answer to act on, whatever came back.
         if (signal?.aborted) return { status: "unavailable", cause: "aborted" };
         return await interpret(response, read);
      } catch {
         return { status: "unavailable", cause: signal?.aborted ? "aborted" : timedOut ? "timeout" : "transport" };
      } finally {
         clearTimeout(timer);
         signal?.removeEventListener("abort", onAbort);
      }
   }

   async function interpret<T>(response: Response, read: Reader<T>): Promise<PracticeResult<T>> {
      if (response.ok) {
         const read_ = await read(response);
         return read_ ? { status: "ok", data: read_.value } : { status: "unavailable", cause: "malformed" };
      }
      if (response.status === 401) return { status: "unauthenticated" };
      const envelope = await readEnvelope(response);
      if (!envelope) return { status: "unavailable", cause: response.status >= 500 ? "upstream" : "malformed" };
      if (envelope.code === "practice_disabled" && response.status === 403) return { status: "disabled" };
      if (envelope.code === "not_found" && response.status === 404) return { status: "notFound" };
      return { ...envelope.failure, httpStatus: response.status };
   }

   const attempt = (attemptId: string, extra: Record<string, string> = {}) => ({ attempt_id: attemptId, ...extra });
   const evaluationResultReads: { id: string; signal: AbortSignal | undefined; promise: Promise<PracticeResult<EvaluationResultOut>> | null }[] = [];
   function sharedEvaluationResult(id: string, options: RequestOptions): Promise<PracticeResult<EvaluationResultOut>> {
      const existing = evaluationResultReads.find((read) => read.id === id && read.signal === options.signal);
      if (existing?.promise) return existing.promise;
      const entry = { id, signal: options.signal, promise: null as Promise<PracticeResult<EvaluationResultOut>> | null };
      const promise = call<EvaluationResultOut>({ route: "get_evaluation_result", params: attempt(id), read: guarded(isEvaluationResult), ...options }).finally(() => {
         const index = evaluationResultReads.indexOf(entry);
         if (index >= 0) evaluationResultReads.splice(index, 1);
      });
      entry.promise = promise;
      evaluationResultReads.push(entry);
      return promise;
   }

   return {
      capability: (contentId?: string, options: RequestOptions = {}) => call<CapabilityOut>({ route: "capability", query: { content_id: contentId }, read: capabilityReader, ...options }),

      createAttempt: (body: CreateAttemptIn, key: string, options: RequestOptions = {}) => call<AttemptOut>({ route: "create_attempt", body, key, read: guarded(isAttempt), ...options }),
      listAttempts: (params: { contentId?: string; status?: AttemptStatus; limit?: number; cursor?: string } = {}, options: RequestOptions = {}) =>
         call<AttemptListPage>({ route: "list_attempts", query: { content_id: params.contentId, status: params.status, limit: params.limit, cursor: params.cursor }, read: guarded(isAttemptListPage), ...options }),
      getAttempt: (id: string, options: RequestOptions = {}) => call<AttemptDetailOut>({ route: "get_attempt", params: attempt(id), read: guarded(isAttemptDetail), ...options }),
      patchStage: (id: string, position: string, body: StagePatchIn, options: RequestOptions = {}) =>
         call<StageWorkOut>({ route: "patch_stage", params: attempt(id, { position }), body, read: guarded(isStageWork), ...options }),

      getDiagram: (id: string, options: RequestOptions = {}) => call<DiagramOut>({ route: "get_diagram", params: attempt(id), read: guarded(isDiagram), ...options }),
      putDiagram: (id: string, body: DiagramPutIn, options: RequestOptions = {}) => call<DiagramOut>({ route: "put_diagram", params: attempt(id), body, read: guarded(isDiagram), ...options }),

      stageHint: (id: string, position: string, options: RequestOptions = {}) => call<HintOut>({ route: "stage_hint", params: attempt(id, { position }), read: guarded(isHint), ...options }),
      revealClarification: (id: string, clarificationId: string, options: RequestOptions = {}) =>
         call<ClarificationRevealOut>({ route: "reveal_clarification", params: attempt(id, { clarification_id: clarificationId }), read: guarded(isClarificationReveal), ...options }),
      addAssumption: (id: string, body: AssumptionIn, options: RequestOptions = {}) => call<AssumptionOut>({ route: "add_assumption", params: attempt(id), body, read: guarded(isAssumption), ...options }),
      stageTurn: (id: string, position: string, body: TurnIn, key: string, options: RequestOptions = {}) =>
         call<TurnOut>({ route: "stage_turn", params: attempt(id, { position }), body, key, read: guarded(isTurn), ...options }),
      modelNudge: (id: string, position: string, key: string, options: RequestOptions = {}) =>
         call<NudgeOut>({ route: "stage_hint", params: attempt(id, { position }), body: { kind: "nudge" }, key, read: guarded(isNudge), ...options }),
      stageCheck: (id: string, position: string, key: string, options: RequestOptions = {}) =>
         call<CheckOut>({ route: "stage_check", params: attempt(id, { position }), key, read: guarded(isCheck), ...options }),
      getTranscript: (id: string, params: { afterSeq?: number; limit?: number } = {}, options: RequestOptions = {}) =>
         call<TranscriptOut>({ route: "get_transcript", params: attempt(id), query: { after_seq: params.afterSeq, limit: params.limit }, read: guarded(isTranscript), ...options }),
      getEvaluation: (id: string, options: RequestOptions = {}) => call<EvaluationOut>({ route: "get_evaluation", params: attempt(id), read: guarded(isEvaluation), ...options }),
      getEvaluationBudget: (id: string, options: RequestOptions = {}) => call<EvaluationBudgetOut>({ route: "get_evaluation_budget", params: attempt(id), read: guarded(isEvaluationBudget), ...options }),
      getEvaluationResult: (id: string, options: RequestOptions = {}) => sharedEvaluationResult(id, options),
      listEvaluations: (id: string, options: RequestOptions = {}) => call<EvaluationHistoryOut>({ route: "list_evaluations", params: attempt(id), read: guarded(isEvaluationHistory), ...options }),
      getEvaluationGeneration: (id: string, feedbackId: string, options: RequestOptions = {}) =>
         call<EvaluationResultOut>({ route: "get_evaluation_generation", params: attempt(id, { feedback_id: feedbackId }), read: guarded(isEvaluationResult), ...options }),
      /** The changed constraint's one release call: naturally idempotent, so no key — a repeat answers the same state. */
      releaseChangedConstraint: (id: string, options: RequestOptions = {}) => call<AttemptOut>({ route: "release_changed_constraint", params: attempt(id), read: guarded(isAttempt), ...options }),
      /** The frozen pre-release drawing and words, once the change is released (409 before). */
      getChangedConstraintBaseline: (id: string, options: RequestOptions = {}) =>
         call<import("./types").ChangedConstraintBaselineOut>({ route: "get_changed_constraint_baseline", params: attempt(id), read: guarded(isChangedConstraintBaseline), ...options }),
      getAttemptComparison: (id: string, otherId: string, options: RequestOptions = {}) =>
         call<AttemptComparisonOut>({ route: "get_attempt_comparison", params: attempt(id, { other_attempt_id: otherId }), read: guarded(isAttemptComparison), ...options }),
      retryEvaluation: (id: string, key: string, options: RequestOptions = {}) => call<EvaluationOut>({ route: "retry_evaluation", params: attempt(id), key, read: guarded(isEvaluation), ...options }),
      closeEvaluation: (id: string, options: RequestOptions = {}) => call<AttemptOut>({ route: "close_evaluation", params: attempt(id), read: guarded(isAttempt), ...options }),

      submitAttempt: (id: string, body: SubmitIn, key: string, options: RequestOptions = {}) => call<SubmitOut>({ route: "submit_attempt", params: attempt(id), body, key, read: guarded(isSubmit), ...options }),
      /** Ends the attempt; `body` must be `{ confirm: true }` (explicit confirmation). Returns the attempt, never the reference (that is `getReference`). */
      revealAttempt: (id: string, body: RevealIn, options: RequestOptions = {}) => call<AttemptOut>({ route: "reveal_attempt", params: attempt(id), body, read: guarded(isAttempt), ...options }),
      /** Active to abandoned; saved work stays. A repeat answers the same state. */
      abandonAttempt: (id: string, options: RequestOptions = {}) => call<AttemptOut>({ route: "abandon_attempt", params: attempt(id), read: guarded(isAttempt), ...options }),
      /** Entitled reference sections and the self-review rubric (A-10). Never cached or stored: the request is `no-store` and the answer lives in memory. */
      getReference: (id: string, options: RequestOptions = {}) => call<ReferenceOut>({ route: "get_reference", params: attempt(id), read: guarded(isReference), ...options }),
      putSelfReview: (id: string, dimensionId: string, body: SelfReviewIn, options: RequestOptions = {}) =>
         call<SelfReviewOut>({ route: "put_self_review", params: attempt(id, { dimension_id: dimensionId }), body, read: guarded(isSelfReview), ...options }),

      deleteAttempt: (id: string, options: RequestOptions = {}) => call<void>({ route: "delete_attempt", params: attempt(id), read: noBody, ...options }),
      /** One attempt as NDJSON text (`application/x-ndjson`). The export screens use `openExport`, which streams. */
      exportAttempt: (id: string) => call<string>({ route: "export_attempt", params: attempt(id), read: textReader }),
      /** The export's body as a stream, for incremental validation; one attempt, or all practice data when `id` is omitted. */
      openExport: (id?: string, options: RequestOptions = {}) =>
         call<ReadableStream<Uint8Array>>(id === undefined ? { route: "export_all", read: streamReader, ...options } : { route: "export_attempt", params: attempt(id), read: streamReader, ...options }),

      getPreference: () => call<PreferenceOut>({ route: "get_preference", read: pending() }),
      putPreference: (body: PreferenceIn) => call<PreferenceOut>({ route: "put_preference", body, read: pending() }),

      exportAll: () => call<string>({ route: "export_all", read: textReader }),
      deleteAll: (options: RequestOptions = {}) => call<void>({ route: "delete_all", read: noBody, ...options }),

      getConsent: (options: RequestOptions = {}) => call<ConsentStatusOut>({ route: "get_consent", read: guarded(isConsentStatus), ...options }),
      postConsent: (body: ConsentIn, options: RequestOptions = {}) => call<ConsentOut>({ route: "post_consent", body, read: guarded(isConsentOut), ...options }),
      withdrawConsent: (body: ConsentWithdrawIn) => call<ConsentWithdrawOut>({ route: "withdraw_consent", body, read: pending() }),
   };
}

export type PracticeClient = ReturnType<typeof createPracticeClient>;

async function readEnvelope(response: Response): Promise<{ code: string; failure: Omit<PracticeFailure, "httpStatus"> & { httpStatus?: number } } | null> {
   let body: unknown;
   try {
      body = await response.json();
   } catch {
      return null;
   }
   if (typeof body !== "object" || body === null) return null;
   const value = body as Record<string, unknown>;
   if (typeof value.code !== "string" || typeof value.detail !== "string") return null;
   const failure: Omit<PracticeFailure, "httpStatus"> & { httpStatus?: number } = {
      status: "failed",
      code: isPracticeErrorCode(value.code) ? value.code : null,
   };
   if (typeof value.current_version === "number") failure.currentVersion = value.current_version;
   if (typeof value.document_id === "string") failure.documentId = value.document_id;
   if (typeof value.required_version === "string") failure.requiredVersion = value.required_version;
   if (typeof value.retry_after_seconds === "number") failure.retryAfterSeconds = value.retry_after_seconds;
   if (typeof value.retry_after_ms === "number") failure.retryAfterMs = value.retry_after_ms;
   if (value.window === "week" || value.window === "day" || value.window === "month" || value.window === "attempt") failure.window = value.window;
   if (typeof value.resets_at === "string") failure.resetsAt = value.resets_at;
   if (Array.isArray(value.fields)) {
      failure.fields = value.fields
         .filter((item): item is { field: string; reason: string } => typeof item === "object" && item !== null && typeof (item as { field?: unknown }).field === "string" && typeof (item as { reason?: unknown }).reason === "string")
         .map(({ field, reason }) => ({ field, reason }));
   }
   if (Array.isArray(value.reasons) && value.reasons.every((reason) => typeof reason === "string")) failure.comparisonReasons = value.reasons as string[];
   if (Array.isArray(value.reasons)) {
      failure.reasons = value.reasons
         .filter((item): item is { rule: string; element_id?: unknown } => typeof item === "object" && item !== null && typeof (item as { rule?: unknown }).rule === "string")
         .slice(0, 50)
         .map(({ rule, element_id }) => (typeof element_id === "string" ? { rule, elementId: element_id } : { rule }));
   }
   return { code: value.code, failure };
}
