/**
 * A stateful in-memory `/me/practice` attempt service for T13 tests and for LOCAL screens built before T09 (the P7 pattern):
 * it scripts the routes T13 reads onto a `FakePracticeApi` and answers as the frozen M1 contract says the T09 backend will
 * (create with an idempotency key, owner-scoped reads, stage PATCH with compare-and-set, authored clarification reveal and
 * hints in order, assumptions, consent, history). Test-only: production code never imports it (`boundary.test.ts`).
 *
 * Content is synthetic. The two practice-ready Problem slugs get a synthetic title and prompt; nothing here is, or
 * excerpts, a reference solution, rubric or authored clarification answer of a real Problem.
 */

import { failure, type FakePracticeApi, type FakeReply, type FakeRequest } from "./fakeApi";
import type {
   ChallengeSubsectionOut,
   AttemptDetailOut,
   AttemptListItem,
   AttemptOut,
   AttemptStatus,
   ChallengeOut,
   ConsentStatusOut,
   EvaluationOut,
   EvaluationResultOut,
   HistoryEventOut,
   Position,
   RevealedClarificationOut,
   Seniority,
   StagePatchIn,
   StageStatus,
   StageWorkOut,
   CheckOut,
   TurnOut,
} from "./types";

export const SYSTEM_DESIGN_SPINE: Position[] = ["frame", "requirements", "design", "evaluate_and_scale", "depth_and_trade_offs", "follow_ups"];
export const ML_SPINE: Position[] = ["frame", "requirements", "design", "ml_reasoning", "evaluate_and_scale", "depth_and_trade_offs", "follow_ups"];

export interface FakeProblem {
   contentId: string;
   category: "system_design" | "ml_system_design" | "low_level_design";
   title: string;
   spine: Position[];
   seniorities: Seniority[];
   clarifications: { id: string; title: string; answer: string }[];
   hints: Partial<Record<Position, string[]>>;
   /** A-02: the ML sub-sections this synthetic Problem authors (none unless a test sets them). */
   mlSubsections?: ChallengeSubsectionOut[];
}

export const FAKE_PROBLEMS: Record<string, FakeProblem> = {
   "problem.llm-attribute-extraction-pipeline": {
      contentId: "problem.llm-attribute-extraction-pipeline",
      category: "system_design",
      title: "Synthetic Problem: a batch extraction pipeline",
      spine: SYSTEM_DESIGN_SPINE,
      seniorities: ["senior", "staff"],
      clarifications: [
         { id: "clarify-scale", title: "How large is the batch?", answer: "Synthetic answer A: about ten thousand records an hour." },
         { id: "clarify-errors", title: "Which errors matter most?", answer: "Synthetic answer B: a wrong value costs more than a missing one." },
         { id: "clarify-latency", title: "Is there a deadline?", answer: "Synthetic answer C: results are needed by the next morning." },
      ],
      hints: { frame: ["Synthetic hint 1: what is the unit of work?", "Synthetic hint 2: what would you ask about failure?"], requirements: ["Synthetic hint: separate the two kinds of limits."] },
   },
   "problem.incident-handoff-summary": {
      contentId: "problem.incident-handoff-summary",
      category: "ml_system_design",
      title: "Synthetic Problem: a summary that stays current",
      spine: ML_SPINE,
      seniorities: ["junior", "mid", "senior"],
      clarifications: [
         { id: "clarify-order", title: "Do events arrive in order?", answer: "Synthetic answer D: mostly, with occasional late events." },
         { id: "clarify-cost", title: "What matters about cost?", answer: "Synthetic answer E: spend should track how often the summary changes." },
      ],
      hints: { frame: ["Synthetic hint: who reads this, and when?"], ml_reasoning: ["Synthetic hint: what would a good label be?"] },
   },
};

interface Record_ {
   owner: string;
   attempt: AttemptOut;
   stage: Map<Position, StageWorkOut>;
   history: HistoryEventOut[];
   transcript: { id: string; speaker: "learner" | "interviewer" | "check"; text: string; position: Position; check?: CheckOut; created_at: string; followupPosed?: boolean }[];
   revealed: RevealedClarificationOut[];
   hintsGiven: Map<Position, number>;
   problem: FakeProblem;
   allowanceConsumed: boolean;
   evaluationResult: EvaluationResultOut | null;
   /** Interview clock bookkeeping, as the server's pause rows: closed pause time plus at most one open pause. */
   pausedTotalMs: number;
   pauseOpen: { startedRealMs: number; maximumEndRealMs: number } | null;
   /** The one changed constraint's release row, as the server's: absent means nothing was ever offered for this attempt. */
   changedConstraint: { releasable: boolean; releasedAtMs: number | null; followupTitle: string | null; baselineStageFields: Partial<Record<Position, Record<string, string>>> | null; baselineGraph: unknown } | null;
}

interface AiConsent {
   requiredVersion: string | null;
   accepted: boolean;
   withdrawn: boolean;
}

export interface FakeAttemptsOptions {
   problems?: Record<string, FakeProblem>;
   /** Consent: the version the server requires, and whether the caller already accepted it. */
   consent?: { requiredVersion: string | null; accepted?: boolean };
   /** Typed M2 behaviour. Unavailable by default, as the backend is while `PRACTICE_AI_ENABLED` is false. */
   ai?: {
      available?: boolean;
      consentRequiredVersion?: string | null;
      consentAccepted?: boolean;
      attemptsPerWeek?: number;
      evaluation?: "complete" | "partial" | "failed";
   monthlyExhausted?: boolean;
   };
   /** The one changed constraint of an interview attempt: unreleasable means "there is no change this time". */
   changedConstraint?: { releasable?: boolean };
}

const NOW = "2026-11-24T10:00:00Z";
const userOf = (request: FakeRequest) => request.token?.replace(/^fake-token-/, "") ?? "";

export function installFakeAttempts(api: FakePracticeApi, options: FakeAttemptsOptions = {}) {
   const problems = options.problems ?? FAKE_PROBLEMS;
   const records = new Map<string, Record_>();
   // The diagram fake registers its store here, so the release can freeze the drawing as the server's snapshot does.
   let captureGraph: (attemptId: string) => unknown = () => null;
   const keys = new Map<string, { body: string; id: string }>();
   let sequence = 0;
   let clock = 0;
   let consent = { requiredVersion: options.consent?.requiredVersion === undefined ? "draft-1" : options.consent.requiredVersion, accepted: options.consent?.accepted ?? false };
   let aiConsent: AiConsent = {
      requiredVersion: options.ai?.consentRequiredVersion === undefined ? null : options.ai.consentRequiredVersion,
      accepted: options.ai?.consentAccepted ?? false,
      withdrawn: false,
   };
   let aiAvailable = options.ai?.available ?? false;
   let aiFailure: { code: "ai_busy" | "ai_unavailable" | "ai_quota_exhausted" | "request_in_progress"; status: number; members?: Record<string, unknown> } | null = null;
   const aiAttemptsPerWeek = options.ai?.attemptsPerWeek ?? 2;
   const evaluationOutcome = options.ai?.evaluation ?? "complete";
   const stamp = () => new Date(Date.parse(NOW) + ++clock * 1000).toISOString();
   // AI transcript ordering is compared with the browser's operation start time, so it must use the same real clock.
   const transcriptStamp = () => new Date().toISOString();

   const idOf = (request: FakeRequest) => request.path.split("/")[4] ?? "";
   const find = (request: FakeRequest): Record_ | null => {
      const record = records.get(idOf(request));
      return record && record.owner === userOf(request) ? record : null;
   };
   const notFound = (): FakeReply => failure("not_found", 404);
   const active = (record: Record_) => record.attempt.status === "active";

   // The interview timer is recomputed at every read exactly as the server does: active time is wall clock minus the
   // counted pause overlap, the open pause counts only up to its cap, and the projected deadline moves while it is open.
   const liveTimer = (record: Record_) => {
      const seed = record.attempt.timer;
      if (!seed) return null;
      const nowMs = Date.now();
      const startedMs = Date.parse(seed.started_at);
      const openContribution = record.pauseOpen ? Math.max(0, Math.min(nowMs, record.pauseOpen.maximumEndRealMs) - record.pauseOpen.startedRealMs) : 0;
      const pausedMs = record.pausedTotalMs + openContribution;
      const activeElapsed = Math.max(0, nowMs - startedMs - pausedMs);
      const budgetMs = seed.time_limit_minutes * 60_000;
      const remaining = Math.max(0, budgetMs - activeElapsed);
      const openNow = record.pauseOpen !== null && nowMs < record.pauseOpen.maximumEndRealMs;
      return {
         ...seed,
         expires_at: new Date(nowMs + remaining).toISOString(),
         remaining_ms: remaining,
         expired: seed.expired || remaining === 0,
         paused: openNow,
         pause_started_at: openNow ? new Date(record.pauseOpen!.startedRealMs).toISOString() : null,
         pause_maximum_end_at: openNow ? new Date(record.pauseOpen!.maximumEndRealMs).toISOString() : null,
         paused_ms: pausedMs,
      };
   };

   // Active time is wall time minus the counted pause overlap — the same arithmetic the timer lives by, and the
   // clock the changed constraint's release waits on (the release is due in ACTIVE time, never wall time).
   const activeElapsedMs = (record: Record_, nowMs = Date.now()): number => {
      const seed = record.attempt.timer;
      if (!seed) return nowMs - Date.parse(record.attempt.created_at);
      const openContribution = record.pauseOpen ? Math.max(0, Math.min(nowMs, record.pauseOpen.maximumEndRealMs) - record.pauseOpen.startedRealMs) : 0;
      return Math.max(0, nowMs - Date.parse(seed.started_at) - record.pausedTotalMs - openContribution);
   };

   const CHANGED_CONSTRAINT_TITLE = "Synthetic changed constraint: the client now needs the design to stay within one cloud region.";
   const interviewFormat = (record: Record_) => record.attempt.practice_format === "interview" && record.attempt.timer !== null;
   const changedConstraintOut = (record: Record_) => {
      if (!interviewFormat(record)) return null;
      const row = record.changedConstraint;
      if (!row) return null;
      const releaseAfterMs = record.attempt.timer!.time_limit_minutes * 40_000;
      if (row.releasedAtMs !== null) {
         const event = record.transcript.find((entry) => entry.followupPosed === true);
         return { state: "released" as const, release_after_ms: releaseAfterMs, due_in_ms: null, released_at: new Date(row.releasedAtMs).toISOString(), event_id: event?.id ?? null };
      }
      if (!row.releasable || record.attempt.status !== "active") {
         return { state: "unavailable" as const, release_after_ms: releaseAfterMs, due_in_ms: null, released_at: null, event_id: null };
      }
      const dueIn = Math.max(0, releaseAfterMs - activeElapsedMs(record));
      return { state: "pending" as const, release_after_ms: releaseAfterMs, due_in_ms: dueIn, released_at: null, event_id: null };
   };

   const attemptOf = (record: Record_): AttemptOut => ({
      ...record.attempt,
      timer: liveTimer(record),
      changed_constraint: changedConstraintOut(record),
      stages: record.attempt.spine.map((position) => {
         const stage = record.stage.get(position)!;
         return { position, status: stage.status, version: stage.version };
      }),
   });

   function detail(record: Record_): AttemptDetailOut {
      const challenge: ChallengeOut = {
         title: record.problem.title,
         prompt: [
            { type: "markdown", text: `A synthetic prompt for **${record.problem.title}**. Design it, and say how you would know it works.\n\n- A synthetic given.\n- Another synthetic given.` },
         ],
         stages: record.attempt.spine.map((position) => ({
            position,
            title: position,
            hints_available: record.problem.hints[position]?.length ?? 0,
            hints_used: record.hintsGiven.get(position) ?? 0,
            subsections: position === "ml_reasoning" ? (record.problem.mlSubsections ?? []) : [],
         })),
         clarifications: record.problem.clarifications.map(({ id, title }) => ({ clarification_id: id, title })),
      };
      return { ...attemptOf(record), stage_work: [...record.stage.values()], challenge, revealed_clarifications: [...record.revealed], history: [...record.history], history_total: record.history.length };
   }

   const consentStatus = (): ConsentStatusOut => {
      const state = consent.accepted ? "accepted" : "required";
      const aiState = aiConsent.withdrawn ? "required" : aiConsent.accepted ? "accepted" : "required";
      return {
         practice_data: { state, required_version: consent.requiredVersion, accepted_version: consent.accepted ? consent.requiredVersion : null, accepted_at: consent.accepted ? NOW : null, withdrawn_at: null },
         practice_ai: {
            state: aiState,
            required_version: aiConsent.requiredVersion,
            accepted_version: aiConsent.accepted && !aiConsent.withdrawn ? aiConsent.requiredVersion : null,
            accepted_at: aiConsent.accepted ? NOW : null,
            withdrawn_at: aiConsent.withdrawn ? NOW : null,
         },
      };
   };

   api.script("capability", (request) => {
      const contentId = request.query.content_id;
      return {
         status: 200,
         body: {
            practice_available: true,
            practice_ready: contentId === undefined || contentId in problems,
            seniorities: typeof contentId === "string" && contentId in problems ? problems[contentId].seniorities : [],
            ai_available: aiAvailable,
            voice_available: false,
            plan: "free",
            consent: { practice_data: consent.accepted ? "accepted" : "required", practice_ai: aiConsent.accepted && !aiConsent.withdrawn ? "accepted" : "required" },
            limits: null,
         },
      };
   });
   api.script("get_consent", () => ({ status: 200, body: consentStatus() }));
   api.script("post_consent", (request) => {
      const body = request.body as { document_id?: string; document_version?: string };
      const target = body.document_id === "practice-ai" ? aiConsent : consent;
      if (target.requiredVersion === null) return failure("practice_not_ready", 409);
      if (body.document_version !== target.requiredVersion) return failure("consent_version_stale", 409, { document_id: body.document_id, required_version: target.requiredVersion });
      if (body.document_id === "practice-ai") aiConsent = { ...aiConsent, accepted: true, withdrawn: false };
      else consent = { ...consent, accepted: true };
      return { status: 200, body: { document_id: body.document_id, document_version: body.document_version, accepted_at: NOW, withdrawn_at: null } };
   });
   api.script("withdraw_consent", (request) => {
      const body = request.body as { document_id?: string };
      if (body.document_id === "practice-ai") aiConsent = { ...aiConsent, withdrawn: true };
      return { status: 200, body: { document_id: body.document_id, withdrawn_at: NOW, consent: { practice_data: consent.accepted ? "accepted" : "required", practice_ai: aiConsent.accepted && !aiConsent.withdrawn ? "accepted" : "required" } } };
   });

   const consumedAiAttempts = (owner: string) => [...records.values()].filter((record) => record.owner === owner && record.allowanceConsumed).length;
   const aiLimits = (owner: string) => ({
      ai_attempts_remaining: Math.max(0, aiAttemptsPerWeek - consumedAiAttempts(owner)),
      window: "week" as const,
      resets_at: "2026-11-30T00:00:00Z",
      checks_max: 3,
      turns_max: 20,
      nudges_max: 4,
   });
   const noAiLimits = { ai_attempts_remaining: null, window: null, resets_at: null, checks_max: null, turns_max: null, nudges_max: null };
   const requireAi = (record?: Record_): FakeReply | null => {
      if (!aiAvailable) return failure("ai_unavailable", 503, { reason: "route_unavailable" });
      const forced = aiFailure as { code: "ai_busy" | "ai_unavailable" | "ai_quota_exhausted" | "request_in_progress"; status: number; members?: Record<string, unknown> } | null;
      if (forced) return failure(forced.code, forced.status, forced.members ?? {});
      if (!aiConsent.accepted || aiConsent.withdrawn) return failure("ai_consent_required", 403, { document_id: "practice-ai", required_version: aiConsent.requiredVersion });
      if (record && record.attempt.mode !== "ai") return failure("invalid_transition", 409);
      return null;
   };
   const consumeAllowance = (record: Record_) => {
      if (!record.allowanceConsumed) record.allowanceConsumed = true;
      record.attempt.limits = aiLimits(record.owner);
   };
   const idempotent = (request: FakeRequest, operation: string, body: unknown, make: () => FakeReply): FakeReply => {
      const key = request.headers["Idempotency-Key"];
      if (!key) return failure("validation_error", 422, { fields: [{ field: "Idempotency-Key", reason: "required" }] });
      const marker = `${userOf(request)}:${operation}:${key}`;
      const earlier = keys.get(marker);
      const bodyText = JSON.stringify(body ?? null);
      if (earlier) {
         if (earlier.body !== bodyText) return failure("idempotency_conflict", 409);
         return JSON.parse(earlier.id) as FakeReply;
      }
      const reply = make();
      if (reply.status < 500) keys.set(marker, { body: bodyText, id: JSON.stringify(reply) });
      return reply;
   };

   api.script("create_attempt", (request) => {
      const key = request.headers["Idempotency-Key"];
      const body = request.body as { content_id: string; mode: "self" | "ai"; target_seniority: Seniority; practice_format?: "guided" | "interview"; time_limit_minutes?: number };
      if (!key) return failure("validation_error", 422);
      const problem = problems[body.content_id];
      if (!problem) return failure("practice_not_ready", 409);
      // The server's timer shape rule: an interview requires the limit, a guided attempt must not carry one.
      const format = body.practice_format ?? "guided";
      if (format === "interview" && typeof body.time_limit_minutes !== "number") return failure("validation_error", 422, { fields: [{ field: "time_limit_minutes", reason: "interview requires time_limit_minutes" }] });
      if (format === "guided" && body.time_limit_minutes !== undefined) return failure("validation_error", 422, { fields: [{ field: "time_limit_minutes", reason: "guided has no interview timer" }] });
      if (!consent.accepted) return failure("consent_version_stale", 409, { document_id: "practice-data", required_version: consent.requiredVersion });
      if (!problem.seniorities.includes(body.target_seniority)) return failure("validation_error", 422, { fields: [{ field: "target_seniority", reason: "not targeted" }] });
      if (body.mode === "ai") {
         if (!aiAvailable) return failure("ai_unavailable", 503, { reason: "route_unavailable" });
         if (!aiConsent.accepted || aiConsent.withdrawn) return failure("ai_consent_required", 403, { document_id: "practice-ai", required_version: aiConsent.requiredVersion });
         if (consumedAiAttempts(userOf(request)) >= aiAttemptsPerWeek) return failure("ai_quota_exhausted", 429, { window: "week", resets_at: "2026-11-30T00:00:00Z" });
      }
      const bodyText = JSON.stringify(body);
      const earlier = keys.get(`${userOf(request)}:${key}`);
      if (earlier) {
         if (earlier.body !== bodyText) return failure("idempotency_conflict", 409);
         return { status: 201, body: attemptOf(records.get(earlier.id)!) };
      }
      const id = `00000000-0000-4000-8000-${String(++sequence).padStart(12, "0")}`;
      const stage = new Map<Position, StageWorkOut>(problem.spine.map((position) => [position, { position, status: "not_started" as StageStatus, version: 1, fields: {}, updated_at: NOW }]));
      const created = stamp();
      const record: Record_ = {
         owner: userOf(request),
         problem,
         stage,
         history: [],
         transcript: [],
         revealed: [],
         hintsGiven: new Map(),
         allowanceConsumed: false,
         evaluationResult: null,
         pausedTotalMs: 0,
         pauseOpen: null,
         // As the server: the offer exists from creation for an interview whose Problem has an eligible follow-up;
         // the harness can take it away with the releasable flag. Guided attempts never carry one.
         changedConstraint:
            format === "interview" && (options.changedConstraint?.releasable ?? true)
               ? { releasable: true, releasedAtMs: null, followupTitle: null, baselineStageFields: null, baselineGraph: null }
               : format === "interview"
                 ? { releasable: false, releasedAtMs: null, followupTitle: null, baselineStageFields: null, baselineGraph: null }
                 : null,
         attempt: {
            id,
            content_id: problem.contentId,
            category: problem.category,
            mode: body.mode,
            practice_format: format,
            timer:
               format === "interview"
                  ? {
                       time_limit_minutes: body.time_limit_minutes!,
                       // The display ticks against the browser's real clock, so the deadline is anchored in real time
                       // (the transcript stamps already are); the fixed fake NOW would expire it instantly.
                       started_at: new Date().toISOString(),
                       expires_at: new Date(Date.now() + body.time_limit_minutes! * 60_000).toISOString(),
                       remaining_ms: body.time_limit_minutes! * 60_000,
                       expired: false,
                       time_exceeded_at: null,
                       finished_over_time: false,
                       paused: false,
                       pause_started_at: null,
                       pause_maximum_end_at: null,
                       paused_ms: 0,
                    }
                  : null,
            changed_constraint: null,
            target_seniority: body.target_seniority,
            status: "active",
            spine: problem.spine,
            stages: [],
            diagram_version: 1,
            counters: { turns_used: 0, checks_used: 0, nudges_used: 0, hints_used: 0 },
            limits: body.mode === "ai" ? aiLimits(userOf(request)) : noAiLimits,
            newer_content_available: false,
            evaluation: null,
            evaluation_waived: false,
            version: 1,
            created_at: created,
            updated_at: created,
            submitted_at: null,
         },
      };
      records.set(id, record);
      keys.set(`${userOf(request)}:${key}`, { body: bodyText, id });
      return { status: 201, body: attemptOf(record) };
   });

   api.script("list_attempts", (request) => {
      // The real list accepts at most 50 a page (specs#477): refuse more, so a consumer asking over the limit
      // fails in tests here exactly as it would against the service. The cursor is the offset into the filtered list.
      const limit = Number(request.query.limit ?? "50");
      if (!Number.isInteger(limit) || limit < 1 || limit > 50) return failure("validation_error", 422);
      const offset = Math.max(0, Number(request.query.cursor ?? "0") || 0);
      const all: AttemptListItem[] = [...records.values()]
         .filter((record) => record.owner === userOf(request))
         .filter((record) => (request.query.content_id ? record.attempt.content_id === request.query.content_id : true))
         .filter((record) => (request.query.status ? record.attempt.status === request.query.status : true))
         .map((record) => ({
            id: record.attempt.id,
            content_id: record.attempt.content_id,
            mode: record.attempt.mode,
            target_seniority: record.attempt.target_seniority,
            status: record.attempt.status,
            stages_done: [...record.stage.values()].filter((stage) => stage.status === "done" || stage.status === "skipped").length,
            stages_total: record.attempt.spine.length,
            updated_at: record.attempt.updated_at,
            submitted_at: record.attempt.submitted_at,
         }))
         .reverse();
      const items = all.slice(offset, offset + limit);
      const rest = offset + items.length;
      return { status: 200, body: { items, next_cursor: rest < all.length ? String(rest) : null } };
   });

   api.script("get_attempt", (request) => {
      const record = find(request);
      return record ? { status: 200, body: detail(record) } : notFound();
   });

   api.script("patch_stage", (request) => {
      const record = find(request);
      if (!record) return notFound();
      const position = request.path.split("/")[6] as Position;
      const stage = record.stage.get(position);
      if (!stage) return failure("stage_not_available", 404);
      if (!active(record)) return failure("attempt_not_active", 409);
      const body = request.body as StagePatchIn;
      if (body.version !== stage.version) return failure("version_conflict", 409, { current_version: stage.version });
      for (const value of Object.values(body.set_fields ?? {})) if (value.length > 6000) return failure("validation_error", 422);
      const next: StageWorkOut = {
         ...stage,
         status: body.status ?? stage.status,
         fields: { ...stage.fields, ...(body.set_fields ?? {}) },
         version: stage.version + 1,
         updated_at: stamp(),
      };
      for (const key of body.unset_fields ?? []) delete next.fields[key];
      record.stage.set(position, next);
      return { status: 200, body: next };
   });

   const event = (record: Record_, position: Position | null, kind: HistoryEventOut["kind"], text: string): HistoryEventOut => {
      const made: HistoryEventOut = { event_id: `10000000-0000-4000-8000-${String(record.history.length + 1).padStart(12, "0")}`, seq: record.history.length + 1, position, kind, text, created_at: stamp() };
      record.history.push(made);
      return made;
   };

   api.script("reveal_clarification", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      const id = decodeURIComponent(request.path.split("/")[6] ?? "");
      const authored = record.problem.clarifications.find((entry) => entry.id === id);
      if (!authored) return notFound();
      const already = record.revealed.find((entry) => entry.clarification_id === id);
      if (already) return { status: 200, body: { event_id: already.event_id, clarification_id: id, title: authored.title, answer: authored.answer, already_revealed: true } };
      const made = event(record, "frame", "clarification_reveal", authored.title);
      record.revealed.push({ event_id: made.event_id, clarification_id: id, title: authored.title, answer: authored.answer, revealed_at: made.created_at });
      return { status: 200, body: { event_id: made.event_id, clarification_id: id, title: authored.title, answer: authored.answer, already_revealed: false } };
   });

   api.script("stage_hint", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      const position = request.path.split("/")[6] as Position;
      const body = request.body as { kind?: string } | undefined;
      if (body?.kind === "nudge") {
         return idempotent(request, `nudge:${position}`, body, () => {
            // An interview has no nudges at all, whatever the interviewer otherwise offers (contract: the server refuses them there).
            if (record.attempt.practice_format === "interview") return failure("invalid_transition", 409);
            const refused = requireAi(record);
            if (refused) return refused;
            if (record.attempt.counters.nudges_used >= 4) return failure("ai_quota_exhausted", 429, { window: "attempt" });
            consumeAllowance(record);
            record.attempt.counters.nudges_used += 1;
            const id = `20000000-0000-4000-8000-${String(record.transcript.length + 1).padStart(12, "0")}`;
            const text = `Synthetic nudge: test the central assumption in ${position.replaceAll("_", " ")} before adding detail.`;
            record.transcript.push({ id, speaker: "interviewer", text, position, created_at: transcriptStamp() });
            return { status: 200, body: { position, event_id: id, text, nudges_used: record.attempt.counters.nudges_used, nudges_limit: 4 } };
         });
      }
      const authored = record.problem.hints[position] ?? [];
      const given = record.hintsGiven.get(position) ?? 0;
      if (given >= authored.length) return failure("stage_not_available", 404);
      record.hintsGiven.set(position, given + 1);
      const made = event(record, position, "hint_authored", authored[given]);
      record.attempt.counters.hints_used += 1;
      return { status: 200, body: { position, event_id: made.event_id, text: authored[given], hints_used: given + 1, hints_available: authored.length - given - 1 } };
   });

   api.script("add_assumption", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      const body = request.body as { position: Position; text: string };
      const made = event(record, body.position, "assumption_declared", body.text);
      return { status: 200, body: { event_id: made.event_id } };
   });

   // The diagram row every attempt carries (T14): versioned with the attempt, empty until the learner draws.
   // The paste-back copy contract reads it, so a harness without it can never offer copy.
   api.script("get_diagram", (request) => {
      const record = find(request);
      if (!record) return notFound();
      return {
         status: 200,
         body: {
            version: record.attempt.diagram_version,
            graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] },
            layout: null,
            graph_hash: `graph-${record.attempt.id}`,
            topology_hash: `topology-${record.attempt.id}`,
            structure_findings: [],
            tombstones: [],
         },
      };
   });

   api.script("get_transcript", (request) => {
      const record = find(request);
      if (!record) return notFound();
      const after = Number(request.query.after_seq ?? "0");
      const limit = Math.min(200, Math.max(1, Number(request.query.limit ?? "100")));
      const events = record.transcript
         .map((entry, index) => ({ entry, seq: index + 1 }))
         .filter(({ seq }) => seq > after)
         .slice(0, limit)
         .map(({ entry, seq }) => ({
            event_id: entry.id,
            seq,
            position: entry.position,
            kind: entry.followupPosed ? "followup_posed" : entry.speaker === "check" ? "stage_check" : entry.speaker,
            text: entry.text,
            created_at: entry.created_at,
            interviewer: entry.speaker === "interviewer" ? { move: "probe", message: entry.text, refs: [], coverage: [] } : null,
            check: entry.check ?? null,
         }));
      return { status: 200, body: { events, pending: [] } };
   });

   api.script("stage_turn", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      const position = request.path.split("/")[6] as Position;
      const body = request.body as { text?: string };
      if (typeof body.text !== "string" || body.text.trim() === "" || body.text.length > 4000) return failure("validation_error", 422);
      return idempotent(request, `turn:${position}`, body, () => {
         if (record.attempt.mode === "ai") {
            if (record.attempt.practice_format === "interview" && liveTimer(record)?.expired) return failure("attempt_time_expired", 409);
            const refused = requireAi(record);
            if (refused) return refused;
            if (record.attempt.counters.turns_used >= 20) return failure("ai_quota_exhausted", 429, { window: "attempt" });
            consumeAllowance(record);
         }
         record.attempt.counters.turns_used += 1;
         const learnerId = `30000000-0000-4000-8000-${String(record.transcript.length + 1).padStart(12, "0")}`;
         record.transcript.push({ id: learnerId, speaker: "learner", text: body.text!, position, created_at: transcriptStamp() });
         const ids = [learnerId];
         let interviewer: TurnOut["interviewer"] = null;
         if (record.attempt.mode === "ai") {
            const id = `30000000-0000-4000-8000-${String(record.transcript.length + 1).padStart(12, "0")}`;
            const message = `Synthetic interviewer: what evidence in ${position.replaceAll("_", " ")} supports that choice?`;
            record.transcript.push({ id, speaker: "interviewer", text: message, position, created_at: transcriptStamp() });
            ids.push(id);
            interviewer = { move: "probe", message, refs: [], coverage: [] };
         }
         return { status: 200, body: { event_ids: ids, counters: record.attempt.counters, limits: record.attempt.limits, interviewer } };
      });
   });

   api.script("stage_check", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      const position = request.path.split("/")[6] as Position;
      return idempotent(request, `check:${position}`, null, () => {
         if (record.attempt.practice_format === "interview" && liveTimer(record)?.expired) return failure("attempt_time_expired", 409);
         const refused = requireAi(record);
         if (refused) return refused;
         if (record.attempt.counters.checks_used >= 3) return failure("ai_quota_exhausted", 429, { window: "attempt" });
         consumeAllowance(record);
         record.attempt.counters.checks_used += 1;
         const serial = record.attempt.counters.checks_used;
         const check: CheckOut = {
            feedback_id: `40000000-0000-4000-8000-${String(serial).padStart(12, "0")}`,
            position,
            snapshot_id: `50000000-0000-4000-8000-${String(serial).padStart(12, "0")}`,
            stale: false,
            questions: [
               {
                  kind: "probe",
                  text: `Synthetic check: what would make this ${position.replaceAll("_", " ")} choice fail first?`,
                  basis: { kind: "coverage_item", id: `synthetic-${position}` },
                  refs: [],
                  source_id: null,
               },
            ],
            summary: "Synthetic stage summary for the typed fake.",
         };
         record.transcript.push({ id: check.feedback_id, speaker: "check", text: check.summary, position, check, created_at: transcriptStamp() });
         return { status: 200, body: check };
      });
   });

   const retries = new Map<string, number>();
   const evaluationOut = (record: Record_, state: EvaluationOut["state"]): EvaluationOut => {
      const used = retries.get(record.attempt.id) ?? 0;
      const partial = state === "completed" && evaluationOutcome === "partial";
      return {
         state,
         completeness: state === "completed" ? (partial ? "partial" : "complete") : null,
         feedback_id: state === "completed" ? `60000000-0000-4000-8000-${record.attempt.id.slice(-12)}` : null,
         error_code: state === "failed" ? "ai_unavailable" : null,
         retry: { allowed: (state === "failed" || partial) && used < 2, remaining: Math.max(0, 2 - used) },
         poll_after_seconds: state === "queued" || state === "running" ? 1 : null,
         updated_at: stamp(),
      };
   };

   const evaluationResult = (record: Record_): EvaluationResultOut => {
      const used = retries.get(record.attempt.id) ?? 0;
      const reasoning = {
         states_choice: "present" as const,
         links_to_requirement_or_assumption: "present" as const,
         names_alternative: "partial" as const,
         states_trade_off_cost: "partial" as const,
         addresses_failure_or_operation: "not_applicable" as const,
         adapts_to_changed_constraint: "not_applicable" as const,
      };
      const assessed = {
         dimension_id: "rubric-framing",
         display_label: "Problem framing",
         dimension: "framing",
         status: "assessed" as const,
         level: "clearly_shown" as const,
         reasoning,
         evidence: [{ source_id: "stage:frame/restate_task", quote: "Synthetic learner evidence", alias: null, show_in_answer: { surface: "stage" as const, position: "frame", field: "restate_task", element_kind: null, element_id: null, event_id: null } }],
         open_questions: [],
         comment: "The framing states a concrete design choice and ties it to the prompt.",
      };
      const unassessable = {
         dimension_id: "rubric-architecture",
         status: "unassessable" as const,
         level: null,
         reasoning: {
            states_choice: "not_applicable" as const,
            links_to_requirement_or_assumption: "not_applicable" as const,
            names_alternative: "not_applicable" as const,
            states_trade_off_cost: "not_applicable" as const,
            addresses_failure_or_operation: "not_applicable" as const,
            adapts_to_changed_constraint: "not_applicable" as const,
         },
         evidence: [],
         open_questions: [],
         comment: "We could not assess this dimension this time. Nothing was held against you.",
      };
      const ambiguous = (dimensionId: string) => ({
         dimension_id: dimensionId,
         status: "ambiguous" as const,
         level: null,
         reasoning,
         evidence: [],
         open_questions: ["Which requirement most constrained this choice?"],
         comment: "The submission gestures at this dimension, but the evidence is not specific enough to assess it confidently.",
      });
      const dimensions: EvaluationResultOut["dimensions"] = evaluationOutcome === "partial" ? [assessed, unassessable, ambiguous("rubric-reliability"), ambiguous("rubric-tradeoffs")] : [assessed, ambiguous("rubric-architecture"), ambiguous("rubric-reliability"), ambiguous("rubric-tradeoffs")];
      // Additive §6.4/§6.2/§6.1 presentation fields, exactly as the contract wires them: platform-resolved
      // references, the attempt's own seniority bar, dimension-linked ordered steps and factual counts.
      return {
         feedback_id: `60000000-0000-4000-8000-${record.attempt.id.slice(-12)}`,
         generation: used + 1,
         completeness: evaluationOutcome === "partial" ? "partial" : "complete",
         rubric_version: "synthetic-rubric-v1",
         dimensions,
         overall: {
            strengths: ["The submission makes a concrete framing choice."],
            next_steps: ["Name the strongest alternative and its cost."],
         },
         created_at: stamp(),
         superseded: false,
         ordered_next_steps: [
            { dimension_id: "rubric-architecture", text: "Name the strongest alternative and its cost." },
            { dimension_id: "rubric-reliability", text: "State how the design behaves when a dependency fails." },
         ],
         level_counts: {
            clearly_shown: dimensions.filter((d) => d.status === "assessed" && d.level === "clearly_shown").length,
            partly_shown: dimensions.filter((d) => d.status === "assessed" && d.level === "partly_shown").length,
            not_yet_shown: dimensions.filter((d) => d.status === "assessed" && d.level === "not_yet_shown").length,
            ambiguous: dimensions.filter((d) => d.status === "ambiguous").length,
            unassessable: dimensions.filter((d) => d.status === "unassessable").length,
         },
         seniority_expectation: {
            seniority: record.attempt.target_seniority,
            presentation_label: "SDE 2",
            text: "Synthetic bar: a mid-level answer frames the problem in its own words, justifies each significant choice against an alternative, and names the cost of the trade-offs it accepts.",
         },
         read_next: [
            { content_id: "lesson.synthetic-capacity", type: "lesson" as const, slug: "synthetic-capacity", title: "Synthetic capacity-planning lesson", access: "free" as const },
            { content_id: "knowledge.synthetic-caching", type: "knowledge" as const, slug: "synthetic-caching", title: "Synthetic caching knowledge", access: "free" as const },
         ],
         practice_next: [
            { content_id: "problem.synthetic-followup", type: "problem" as const, slug: "synthetic-followup", title: "Synthetic follow-up problem", access: "premium" as const },
         ],
      };
   };

   /* §7 immutable history: the harness keeps one prior partial generation behind the latest, exactly the
      shape a retry leaves — immutable, individually readable, never merged. */
   const priorGeneration = (record: Record_): EvaluationResultOut => {
      const latest = evaluationResult(record);
      return {
         ...latest,
         feedback_id: `61000000-0000-4000-8000-${record.attempt.id.slice(-12)}`,
         generation: 1,
         completeness: "partial" as const,
         superseded: true,
         ordered_next_steps: [{ dimension_id: "rubric-architecture", text: "Name the strongest alternative and its cost." }],
         read_next: latest.read_next?.slice(0, 1),
      };
   };

   api.script("list_evaluations", (request) => {
      const record = find(request);
      // The saved generations outlive the current lifecycle state: a failed retry deletes none of them.
      if (!record || !record.attempt.evaluation || !record.evaluationResult) return notFound();
      const latest = evaluationResult(record);
      const items = [
         { feedback_id: latest.feedback_id, generation: latest.generation, completeness: latest.completeness, rubric_version: latest.rubric_version, created_at: latest.created_at ?? stamp(), superseded: false },
      ];
      if (latest.generation > 1) {
         const prior = priorGeneration(record);
         items.push({ feedback_id: prior.feedback_id, generation: prior.generation, completeness: prior.completeness, rubric_version: prior.rubric_version, created_at: prior.created_at ?? stamp(), superseded: true });
      }
      return { status: 200, body: { items } };
   });

   api.script("get_evaluation_generation", (request) => {
      const record = find(request);
      if (!record || !record.attempt.evaluation || record.attempt.evaluation.state !== "completed") return notFound();
      const feedbackId = request.path.split("/")[6] ?? "";
      const latest = evaluationResult(record);
      if (feedbackId === latest.feedback_id) return { status: 200, body: latest };
      const prior = priorGeneration(record);
      if (feedbackId === prior.feedback_id && latest.generation > 1) return { status: 200, body: prior };
      return notFound();
   });

   api.script("release_changed_constraint", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (!active(record)) return failure("attempt_not_active", 409);
      // Naturally idempotent, exactly as the server: no key, and a repeat answers the same released state.
      const row = record.changedConstraint;
      const out = () => ({ status: 200, body: attemptOf(record) });
      if (!row) return failure("changed_constraint_not_available", 409);
      if (row.releasedAtMs !== null) return out();
      if (!row.releasable) return failure("changed_constraint_not_available", 409);
      const releaseAfterMs = record.attempt.timer!.time_limit_minutes * 40_000;
      const remaining = releaseAfterMs - activeElapsedMs(record);
      if (remaining > 0) return failure("changed_constraint_not_due", 409, { retry_after_ms: remaining });
      // The release transaction: the follow-up joins the transcript at follow_ups, and the pre-release drawing and
      // stage words freeze into the baseline the "before" view reads.
      row.releasedAtMs = Date.now();
      row.followupTitle = CHANGED_CONSTRAINT_TITLE;
      row.baselineStageFields = Object.fromEntries([...record.stage.entries()].map(([position, work]) => [position, { ...work.fields }])) as Partial<Record<Position, Record<string, string>>>;
      row.baselineGraph = JSON.parse(JSON.stringify(captureGraph(record.attempt.id) ?? { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }));
      const id = `30000000-0000-4000-8000-${String(record.transcript.length + 1).padStart(12, "0")}`;
      record.transcript.push({ id, speaker: "interviewer", text: CHANGED_CONSTRAINT_TITLE, position: "follow_ups", created_at: transcriptStamp(), followupPosed: true });
      return out();
   });

   api.script("get_changed_constraint_baseline", (request) => {
      const record = find(request);
      if (!record) return notFound();
      const row = record.changedConstraint;
      // Before the release the baseline does not exist; once frozen it stays readable whatever happens after.
      if (!row || row.releasedAtMs === null) return failure("changed_constraint_not_available", 409);
      const graph = (row.baselineGraph ?? { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }) as { schema: string };
      return { status: 200, body: { graph, graph_hash: "synthetic-baseline-graph-hash", topology_hash: "synthetic-baseline-topology-hash", stage_fields: row.baselineStageFields ?? {} } };
   });

   api.script("submit_attempt", (request) => {
      const record = find(request);
      if (!record) return notFound();
      const body = request.body as { diagram_version?: number; stage_versions?: Partial<Record<Position, number>> };
      return idempotent(request, "submit", body, () => {
         if (!active(record)) return failure("attempt_not_active", 409, { status: record.attempt.status });
         const constraint = record.changedConstraint;
         if (constraint && constraint.releasable && constraint.releasedAtMs === null && record.attempt.timer) {
            const releaseAfterMs = record.attempt.timer.time_limit_minutes * 40_000;
            if (activeElapsedMs(record) >= releaseAfterMs) return failure("changed_constraint_release_required", 409);
         }
         if (body.diagram_version !== record.attempt.diagram_version) return failure("version_conflict", 409, { current_version: record.attempt.diagram_version });
         for (const [position, version] of Object.entries(body.stage_versions ?? {})) {
            const stage = record.stage.get(position as Position);
            if (!stage || stage.version !== version) return failure("version_conflict", 409, { current_version: stage?.version ?? 0 });
         }
         if (record.attempt.mode === "ai") {
            // Submit snapshots and queues even when the route/provider is unavailable; the worker records that outcome.
            record.attempt.status = "evaluating";
            record.attempt.evaluation = evaluationOut(record, "queued");
         } else {
            record.attempt.status = "submitted";
         }
         record.attempt.submitted_at = stamp();
         record.attempt.updated_at = record.attempt.submitted_at;
         return { status: record.attempt.mode === "ai" ? 202 : 200, body: { status: record.attempt.status, submission_snapshot_id: `70000000-0000-4000-8000-${record.attempt.id.slice(-12)}`, evaluation: record.attempt.evaluation } };
      });
   });

   api.script("get_evaluation_budget", (request) => {
      const record = find(request);
      if (!record) return notFound();
      if (record.attempt.mode !== "ai" || !active(record)) return failure("invalid_transition", 409);
      const monthly = options.ai?.monthlyExhausted === true;
      return { status: 200, body: { input_tokens: 1200, input_limit: 8000, near_limit: false, split_required: false, can_evaluate: !monthly, input_infeasible: false, attempt_budget_exceeded: false, budget_shortening_can_fit: false, final_evaluation_available: true, final_evaluation_monthly_used: monthly ? 4 : 1, final_evaluation_monthly_limit: 4, final_evaluation_monthly_resets_at: new Date(Date.now() + 12 * 24 * 3600 * 1000).toISOString(), final_evaluation_monthly_exhausted: monthly } };
   });

   api.script("get_evaluation", (request) => {
      const record = find(request);
      if (!record || !record.attempt.evaluation) return notFound();
      if (record.attempt.evaluation.state === "queued") record.attempt.evaluation = evaluationOut(record, "running");
      else if (record.attempt.evaluation.state === "running") {
         if (evaluationOutcome === "failed") {
            record.attempt.evaluation = evaluationOut(record, "failed");
            record.attempt.status = "evaluation_failed";
         } else {
            consumeAllowance(record);
            record.attempt.evaluation = evaluationOut(record, "completed");
            record.evaluationResult = evaluationResult(record);
            record.attempt.status = "evaluated";
         }
      }
      return { status: record.attempt.evaluation.state === "queued" || record.attempt.evaluation.state === "waiting_for_capacity" || record.attempt.evaluation.state === "running" ? 202 : 200, body: record.attempt.evaluation };
   });

   api.script("get_evaluation_result", (request) => {
      const record = find(request);
      if (!record || !record.evaluationResult) return notFound();
      return { status: 200, body: record.evaluationResult };
   });

   api.script("retry_evaluation", (request) => {
      const record = find(request);
      if (!record || !record.attempt.evaluation) return notFound();
      return idempotent(request, "retry-evaluation", null, () => {
         const refused = requireAi(record);
         if (refused) return refused;
         const current = record.attempt.evaluation!;
         const partial = current.state === "completed" && current.completeness === "partial";
         if (current.state !== "failed" && !partial) return failure("invalid_transition", 409);
         const used = retries.get(record.attempt.id) ?? 0;
         if (used >= 2) return failure("retry_exhausted", 409);
         retries.set(record.attempt.id, used + 1);
         record.attempt.status = "evaluating";
         record.attempt.evaluation = evaluationOut(record, "queued");
         return { status: 202, body: record.attempt.evaluation };
      });
   });

   api.script("close_evaluation", (request) => {
      const record = find(request);
      if (!record || !record.attempt.evaluation) return notFound();
      if (record.attempt.evaluation.state !== "failed" && !(record.attempt.evaluation.state === "cancelled" && record.attempt.evaluation_waived)) return failure("invalid_transition", 409);
      if (record.attempt.evaluation.state === "failed") {
         record.attempt.evaluation.state = "cancelled";
         record.attempt.status = "submitted";
         record.attempt.evaluation_waived = true;
      }
      return { status: 200, body: attemptOf(record) };
   });

   return {
      records,
      /** The diagram fake registers its graph store here; the release freezes whatever it answers. */
      registerGraphCapture(capture: (attemptId: string) => unknown) {
         captureGraph = capture;
      },
      /** Ends the attempt as the server would (reveal, submit or abandon): later writes answer `attempt_not_active`. */
      endAttempt(id: string, status: Exclude<AttemptStatus, "active"> = "abandoned") {
         records.get(id)!.attempt.status = status;
      },
      /** Another device saves this stage: the canonical version moves on. */
      writeElsewhere(id: string, position: Position, fields: Record<string, string>) {
         const record = records.get(id)!;
         const stage = record.stage.get(position)!;
         record.stage.set(position, { ...stage, fields: { ...stage.fields, ...fields }, version: stage.version + 1, status: stage.status === "not_started" ? "in_progress" : stage.status, updated_at: stamp() });
      },
      stage(id: string, position: Position): StageWorkOut {
         return records.get(id)!.stage.get(position)!;
      },
      setConsent(next: { requiredVersion: string | null; accepted?: boolean }) {
         consent = { requiredVersion: next.requiredVersion, accepted: next.accepted ?? false };
      },
      setAiConsent(next: { requiredVersion: string | null; accepted?: boolean; withdrawn?: boolean }) {
         aiConsent = { requiredVersion: next.requiredVersion, accepted: next.accepted ?? false, withdrawn: next.withdrawn ?? false };
      },
      setAiAvailable(value: boolean) {
         aiAvailable = value;
      },
      /** Force every interactive AI action to answer this refusal until cleared (capacity, provider or quota tests). */
      setAiFailure(value: { code: "ai_busy" | "ai_unavailable" | "ai_quota_exhausted" | "request_in_progress"; status: number; members?: Record<string, unknown> } | null) {
         aiFailure = value;
      },
      transcript(id: string) {
         return [...records.get(id)!.transcript];
      },
      /** Test control: move the attempt's start into the past, so active time is already spent — the release becomes due and the deadline approaches without waiting. */
      ageAttempt(id: string, ms: number) {
         const record = records.get(id)!;
         const seed = record.attempt.timer;
         if (seed) seed.started_at = new Date(Date.parse(seed.started_at) - ms).toISOString();
         record.attempt.created_at = new Date(Date.parse(record.attempt.created_at) - ms).toISOString();
      },
      /** Test control, as the server's pause rows: open or close the interview clock's pause (turns/checks open one while the platform's AI works). */
      setInterviewPause(id: string, open: boolean) {
         const record = records.get(id)!;
         if (open && !record.pauseOpen) {
            const start = Date.now();
            // The cap only shapes the projected end the wire carries; tests jump minutes at a time, so the double's cap is
            // generous enough to still be open after a jump. The real cap is the server's business, not the page's.
            record.pauseOpen = { startedRealMs: start, maximumEndRealMs: start + 30 * 60_000 };
         } else if (!open && record.pauseOpen) {
            record.pausedTotalMs += Math.max(0, Math.min(Date.now(), record.pauseOpen.maximumEndRealMs) - record.pauseOpen.startedRealMs);
            record.pauseOpen = null;
         }
      },
      /** Test control: push noise entries into the transcript, so paging consumers must page past them. */
      seedTranscript(id: string, count: number) {
         const record = records.get(id)!;
         for (let index = 0; index < count; index += 1) {
            const seq = record.transcript.length + 1;
            record.transcript.push({ id: `40000000-0000-4000-8000-${String(seq).padStart(12, "0")}`, speaker: "interviewer", text: `Synthetic noise ${seq}`, position: "frame", created_at: transcriptStamp() });
         }
      },
      /** Put a completed evaluation result into a hand-arranged terminal attempt state. */
      seedEvaluationResult(id: string) {
         const record = records.get(id)!;
         record.evaluationResult = evaluationResult(record);
      },
      /** The requests of one route, in order. */
      calls(route: FakeRequest["route"]) {
         return api.requests.filter((request) => request.route === route);
      },
   };
}

export type FakeAttempts = ReturnType<typeof installFakeAttempts>;
