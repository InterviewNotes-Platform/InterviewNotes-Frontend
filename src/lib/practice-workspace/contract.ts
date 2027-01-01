/**
 * The frozen M1 contract of `/me/practice` as the frontend uses it (P9-T06; 25 routes after the owner's final closure). It repeats, in code, what backend
 * `app/practice/contract.py` froze in `m1-contract-manifest.json`; `contract.test.ts` checks every line against that
 * file and the file against `M1_MANIFEST_SHA256`. The frontend never decides availability: the backend does.
 *
 * Hashing method (approved for T06): the manifest as UTF-8 JSON, object keys sorted recursively, array order kept,
 * compact separators, no trailing newline, SHA-256 over those exact bytes. The stored file holds those bytes.
 */

import type { EdgeKind, BoundaryType, NodeType } from "./types";

/** The SHA-256 the T13 and T14 records cite. Changing any shape needs an owner-recorded amendment and a new hash. */
export const M1_MANIFEST_SHA256 = "70c286c3ff699ec8a69f514cec3daf0fda3c7d32f79965bf16edac99baa0af42";
// Hash of 2027-01-01, the integrator correction of decisions 6.107 (specs#638): the export section
// catches up to the version 3 and 13 record types the backend already emits, and gains the versions
// map of the mock-interview-rounds contract amendment section 12 (record orders of 3 and 4). No route,
// error, graph or model shape changes.

export const PRACTICE_PREFIX = "/me/practice";
export const CONTENT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{0,119}$/;
export const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{16,64}$/;

export type M1RouteId =
   | "capability"
   | "create_attempt"
   | "list_attempts"
   | "get_attempt"
   | "patch_stage"
   | "get_diagram"
   | "put_diagram"
   | "stage_hint"
   | "reveal_clarification"
   | "add_assumption"
   | "stage_turn"
   | "submit_attempt"
   | "reveal_attempt"
   | "abandon_attempt"
   | "get_reference"
   | "put_self_review"
   | "delete_attempt"
   | "export_attempt"
   | "get_preference"
   | "put_preference"
   | "export_all"
   | "delete_all"
   | "get_consent"
   | "post_consent"
   | "withdraw_consent";

export type M2RouteId = "stage_check" | "get_transcript" | "get_evaluation" | "get_evaluation_budget" | "get_evaluation_result" | "list_evaluations" | "get_evaluation_generation" | "retry_evaluation" | "close_evaluation" | "get_attempt_comparison" | "release_changed_constraint" | "get_changed_constraint_baseline";
export type RouteId = M1RouteId | M2RouteId;

export interface RouteDef {
   id: RouteId;
   method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE";
   /** Under `PRACTICE_PREFIX`; `{name}` marks a path parameter. */
   path: string;
   /** The request body model, or null. */
   request: string | null;
   /** The response model, or null when the spec names none (the answer is 204 or the body is streamed), the body is streamed, or there is no body. */
   response: string | null;
   status: number;
   idempotencyKey: boolean;
   mediaType: "application/json" | "application/x-ndjson";
}

const A = "/attempts/{attempt_id}";

function route(id: RouteId, method: RouteDef["method"], path: string, request: string | null, response: string | null, status = 200, idempotencyKey = false, mediaType: RouteDef["mediaType"] = "application/json"): RouteDef {
   return { id, method, path, request, response, status, idempotencyKey, mediaType };
}

export const M1_ROUTES: readonly RouteDef[] = [
   route("capability", "GET", "/capability", null, "CapabilityOut"),
   route("create_attempt", "POST", "/attempts", "CreateAttemptIn", "AttemptOut", 201, true),
   route("list_attempts", "GET", "/attempts", null, "AttemptListPage"),
   route("get_attempt", "GET", A, null, "AttemptDetailOut"),
   route("patch_stage", "PATCH", `${A}/stages/{position}`, "StagePatchIn", "StageWorkOut"),
   route("get_diagram", "GET", `${A}/diagram`, null, "DiagramOut"),
   route("put_diagram", "PUT", `${A}/diagram`, "DiagramPutIn", "DiagramOut"),
   route("stage_hint", "POST", `${A}/stages/{position}/hint`, null, "HintOut"),
   route("reveal_clarification", "POST", `${A}/clarifications/{clarification_id}/reveal`, null, "ClarificationRevealOut"),
   route("add_assumption", "POST", `${A}/assumptions`, "AssumptionIn", "AssumptionOut"),
   route("stage_turn", "POST", `${A}/stages/{position}/turn`, "TurnIn", "TurnOut", 200, true),
   route("submit_attempt", "POST", `${A}/submit`, "SubmitIn", "SubmitOut", 200, true),
   route("reveal_attempt", "POST", `${A}/reveal`, "RevealIn", "AttemptOut"),
   route("abandon_attempt", "POST", `${A}/abandon`, null, "AttemptOut"),
   route("get_reference", "GET", `${A}/reference`, null, "ReferenceOut"),
   route("put_self_review", "PUT", `${A}/self-review/{dimension_id}`, "SelfReviewIn", "SelfReviewOut"),
   route("delete_attempt", "DELETE", A, null, null, 204),
   route("export_attempt", "GET", `${A}/export`, null, null, 200, false, "application/x-ndjson"),
   route("get_preference", "GET", "/preference", null, "PreferenceOut"),
   route("put_preference", "PUT", "/preference", "PreferenceIn", "PreferenceOut"),
   route("export_all", "GET", "/export", null, null, 200, false, "application/x-ndjson"),
   route("delete_all", "DELETE", "", null, null, 204),
   route("get_consent", "GET", "/consent", null, "ConsentStatusOut"),
   route("post_consent", "POST", "/consent", "ConsentIn", "ConsentOut"),
   route("withdraw_consent", "POST", "/consent/withdraw", "ConsentWithdrawIn", "ConsentWithdrawOut"),
];

export const M2_ROUTES: readonly RouteDef[] = [
   route("stage_check", "POST", `${A}/stages/{position}/check`, null, "CheckOut", 200, true),
   route("get_transcript", "GET", `${A}/transcript`, null, "TranscriptOut"),
   route("get_evaluation", "GET", `${A}/evaluation`, null, "EvaluationOut"),
   route("get_evaluation_budget", "GET", `${A}/evaluation/budget`, null, "EvaluationBudgetOut"),
   route("get_evaluation_result", "GET", `${A}/evaluation/result`, null, "EvaluationResultOut"),
   route("list_evaluations", "GET", `${A}/evaluations`, null, "EvaluationHistoryItemOut[]"),
   route("get_evaluation_generation", "GET", `${A}/evaluations/{feedback_id}`, null, "EvaluationResultOut"),
   route("retry_evaluation", "POST", `${A}/evaluation/retry`, null, "EvaluationOut", 202, true),
   route("close_evaluation", "POST", `${A}/evaluation/close`, null, "AttemptOut"),
   route("get_attempt_comparison", "GET", `${A}/comparisons/{other_attempt_id}`, null, "AttemptComparisonOut"),
   // The changed constraint (screen 7): the release is naturally idempotent — it releases the one pending change or
   // answers the already-released state — so it carries no idempotency key. The baseline is a read.
   route("release_changed_constraint", "POST", `${A}/changed-constraint/release`, null, "AttemptOut"),
   route("get_changed_constraint_baseline", "GET", `${A}/changed-constraint/baseline`, null, "ChangedConstraintBaselineOut"),
];

/** M1's exact route map, kept frozen for `contract.test.ts`; clients use `ALL_ROUTES`. */
export const ROUTE: Readonly<Record<M1RouteId, RouteDef>> = Object.fromEntries(M1_ROUTES.map((entry) => [entry.id, entry])) as Record<M1RouteId, RouteDef>;
export const ALL_ROUTES: Readonly<Record<RouteId, RouteDef>> = Object.fromEntries([...M1_ROUTES, ...M2_ROUTES].map((entry) => [entry.id, entry])) as Record<RouteId, RouteDef>;

/** The registered M1 error codes and their statuses (spec §6.2 and the P7 envelope). An unknown code is never trusted. */
export const ERROR_STATUS = {
   unauthenticated: 401,
   not_found: 404,
   validation_error: 422,
   version_conflict: 409,
   internal_error: 500,
   ai_consent_required: 403,
   consent_version_stale: 409,
   practice_disabled: 403,
   practice_not_ready: 409,
   attempt_not_active: 409,
   invalid_transition: 409,
   attempt_limit_reached: 409,
   stage_not_available: 404,
   graph_invalid: 422,
   graph_too_large: 413,
   content_withdrawn: 410,
   reference_not_available: 409,
   idempotency_conflict: 409,
   request_in_progress: 409,
   entitlement_unavailable: 503,
} as const;

/** Additive M2 refusal codes. They are deliberately outside the byte-frozen M1 `ERROR_STATUS` object. */
export const M2_ERROR_STATUS = {
   // The interview format's refusal: post-deadline AI turns and checks answer it (screen 7, clock-pause amendment).
   attempt_time_expired: 409,
   // The changed constraint's refusals (screen 7): no change this time, not due yet (retry_after_ms member), and a
   // submit while a due change is still unreleased.
   changed_constraint_not_available: 409,
   changed_constraint_not_due: 409,
   changed_constraint_release_required: 409,
   ai_disabled: 403,
   ai_consent_required: 403,
   ai_unavailable: 503,
   ai_input_too_large: 413,
   ai_quota_exhausted: 429,
   ai_busy: 429,
   ai_not_entitled: 403,
   retry_exhausted: 409,
   comparison_disabled: 403,
   practice_attempts_not_comparable: 409,
} as const;

export type PracticeErrorCode = keyof typeof ERROR_STATUS | keyof typeof M2_ERROR_STATUS;

export function isPracticeErrorCode(value: unknown): value is PracticeErrorCode {
   return typeof value === "string" && (Object.hasOwn(ERROR_STATUS, value) || Object.hasOwn(M2_ERROR_STATUS, value));
}

/** The closed vocabularies and limits of `in.arch-graph/1` and `in.arch-layout/1` (graph-editor-contract §3 and §4). */
export const GRAPH = {
   graphSchema: "in.arch-graph/1",
   layoutSchema: "in.arch-layout/1",
   nodeTypes: {
      client: ["web", "mobile", "partner", "batch_consumer"],
      service: ["api", "backend", "orchestrator", "scheduler"],
      gateway: ["api_gateway", "load_balancer", "proxy"],
      database: ["relational", "key_value", "document", "vector", "search", "graph", "columnar"],
      cache: ["in_memory", "edge", "semantic", "kv_cache"],
      queue: ["queue", "stream"],
      object_store: ["object_store"],
      model: ["llm", "embedding", "classifier", "reranker", "speech"],
      worker: ["batch", "stream_processor", "gpu_worker"],
      external: ["third_party_api", "saas"],
   } satisfies Record<NodeType, readonly string[]>,
   edgeKinds: ["request", "async_message", "read", "write", "stream", "batch"] satisfies EdgeKind[],
   boundaryTypes: ["region", "tenant", "trust", "network", "group"] satisfies BoundaryType[],
   idPatterns: {
      node: /^n_[0-9A-HJKMNP-TV-Z]{26}$/,
      edge: /^e_[0-9A-HJKMNP-TV-Z]{26}$/,
      boundary: /^b_[0-9A-HJKMNP-TV-Z]{26}$/,
   },
   limits: {
      max_nodes: 60,
      max_edges: 120,
      max_boundaries: 12,
      max_label: 40,
      max_tag: 24,
      max_explanation: 600,
      max_total_explanation: 12_000,
      max_unbroken_run: 256,
      max_retired_ids: 500,
      max_tombstoned_elements: 100,
   },
   layoutMaxBytes: 65_536,
} as const;

/** Layout number bounds (G-07): finite coordinates, positive sizes, a zoom range. The server enforces them; an editor clamps to them. */
export const LAYOUT_BOUNDS = {
   coordinateMin: -100_000,
   coordinateMax: 100_000,
   sizeMax: 100_000,
   zoomMin: 0.1,
   zoomMax: 4,
} as const;
