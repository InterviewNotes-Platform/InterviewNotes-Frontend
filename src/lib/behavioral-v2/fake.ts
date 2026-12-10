/**
 * An in-memory stand-in for the Behavioral V2 routes, shaped as a `fetch` so the real client runs over it. It enforces
 * the spec invariants it can (BV2-I1/I2 confirmation, I3 inputs, versions, owner-free single-user scope) and answers in
 * the P7 error envelope. It is not the backend and proves nothing about it; it makes no network call.
 */
import type { Story } from "@/lib/prep/types";

import { COMPETENCY_ID } from "./competencies";
import { fakeCapture, fakeJdFit, fakeMapping, fakeMockDebrief, fakeResumeImportText, fakeStoryDraft } from "./fakeAi";
import { EMPTY_GRAPH, coverageOf, isGrounded, isStale, mappingKey, storiesFor } from "./derive";
import { toGraphOutRows } from "./graphOut";
import { missionDetail, missionOut } from "./missions";
import { nextRecallSchedule } from "./recallSchedule";
import {
   CLAIM_KINDS,
   EXPERIENCE_KINDS,
   FRAMEWORKS,
   IMPORT_SOURCES,
   MISSION_STATUSES,
   RECALL_OUTCOMES,
   REHEARSAL_STATUSES,
   SENSITIVITIES,
   type Claim,
   type Experience,
   type Graph,
   type ImportBatch,
   type CheckInPreference,
   type CheckInPrompt,
   type Mission,
   type MissionStatus,
   type PracticeSession,
   type PracticeTurn,
   type PromotionCriterion,
   type PromotionCriterionReadiness,
   type PromotionEvidence,
   type PromotionEvidenceLink,
   type PromotionReadiness,
   type RecallCard,
   type RecallOut,
   type RecallOutcome,
   type RecallPrompt,
   type RehearsalStatus,
   type StoryRehearsal,
} from "./types";

type Body = Record<string, unknown>;
type Issue = { field: string; reason: string };
export type ClaimRevision = { claim_id: string; claim_version: number; kind: Claim["kind"]; text: string; status: Claim["status"] };

export type FakeApiOptions = {
   initial?: Graph;
   /** Deterministic clock; defaults to a fixed start that advances one second per write. */
   now?: () => string;
   /** Called with a copy after every successful write (development persistence). */
   onChange?: (graph: Graph, revisions: ClaimRevision[], practiceSessions?: PracticeSession[]) => void;
   /** Answers an AI action with this error instead of a suggestion (tests and the preview's error states). */
   aiFailure?: (route: string | undefined) => { status: number; body: unknown } | null;
   /** Claim history from an earlier run, so undo and export survive a reload. */
   initialRevisions?: ClaimRevision[];
   /** Import batch metadata from an earlier run; it never includes the pasted input text. */
   initialImportBatches?: ImportBatch[];
   /** Called with a copy of import batch metadata after every successful write. */
   onImportBatches?: (batches: ImportBatch[]) => void;
   /** Text-mock sessions from an earlier browser run. */
   initialPracticeSessions?: PracticeSession[];
   /** Recall/rehearsal state from an earlier run; cards are scheduling state only. */
   initialRecallCards?: RecallCard[];
   initialRehearsals?: StoryRehearsal[];
   /** Called with copies of recall/rehearsal state after every successful write. */
   onRecallState?: (cards: RecallCard[], rehearsals: StoryRehearsal[]) => void;
   /** In-app check-in preference metadata from an earlier run; prompt text and written answers are never stored. */
   initialCheckInPreference?: CheckInPreference | null;
   onCheckInPreference?: (preference: CheckInPreference | null) => void;
   /** Promotion criteria/evidence from an earlier run. The packet and profile suggestions are never stored. */
   initialPromotionCriteria?: PromotionCriterion[];
   initialPromotionEvidence?: PromotionEvidenceLink[];
   onPromotionState?: (criteria: PromotionCriterion[], evidence: PromotionEvidenceLink[]) => void;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const clone = (g: Graph): Graph => structuredClone(g);

export function createFakeBehavioralApi(options: FakeApiOptions = {}) {
   let graph = clone(options.initial ?? EMPTY_GRAPH);
   let revisions: ClaimRevision[] = structuredClone(options.initialRevisions ?? []);
   let practiceSessions: PracticeSession[] = structuredClone(options.initialPracticeSessions ?? []);
   let voiceConsent: { document_version: string; accepted_at: string; withdrawn_at: string | null } | null = null;
   let importBatches: ImportBatch[] = structuredClone(options.initialImportBatches ?? []);
   let recallCards: RecallCard[] = structuredClone(options.initialRecallCards ?? []);
   let rehearsals: StoryRehearsal[] = structuredClone(options.initialRehearsals ?? []);
   let checkInPreference: CheckInPreference | null = options.initialCheckInPreference ? structuredClone(options.initialCheckInPreference) : null;
   let promotionCriteria: PromotionCriterion[] = structuredClone(options.initialPromotionCriteria ?? []);
   let promotionEvidence: PromotionEvidenceLink[] = structuredClone(options.initialPromotionEvidence ?? []);
   let tick = 0;
   let seq = 0;
   const now = options.now ?? (() => new Date(Date.UTC(2026, 0, 6, 9, 0, tick++)).toISOString());
   /** Skips IDs already handed out: reloaded rows keep the IDs an earlier fake used. */
   const newId = (prefix: string) => {
      const taken = new Set([...graph.experiences, ...graph.claims, ...graph.stories, ...graph.missions, ...practiceSessions, ...importBatches, ...recallCards, ...rehearsals, ...promotionCriteria].map((r) => r.id));
      let id: string;
      do id = `${prefix}-${(++seq).toString().padStart(4, "0")}`;
      while (taken.has(id));
      return id;
   };

   const json = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), {
         status,
         headers: body === undefined ? {} : { "Content-Type": "application/json" },
      });
   const invalid = (fields: Issue[]) => json(422, { code: "validation_error", fields });
   const conflict = (current: number) => json(409, { code: "version_conflict", current_version: current });
   const notFound = () => json(404, { code: "not_found" });
   const changed = (status: number, body?: unknown) => {
      options.onChange?.(clone(graph), structuredClone(revisions), structuredClone(practiceSessions));
      options.onImportBatches?.(structuredClone(importBatches));
      options.onRecallState?.(structuredClone(recallCards), structuredClone(rehearsals));
      options.onCheckInPreference?.(checkInPreference ? structuredClone(checkInPreference) : null);
      options.onPromotionState?.(structuredClone(promotionCriteria), structuredClone(promotionEvidence));
      return json(status, body);
   };

   function text(body: Body, field: string, max: number, required: boolean, issues: Issue[]): string | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (typeof v !== "string") issues.push({ field, reason: "invalid_value" });
      else if (required && !v.trim()) issues.push({ field, reason: "required" });
      else if (v.length > max) issues.push({ field, reason: "too_long" });
      else return v.trim();
      return undefined;
   }
   function oneOf<T extends string>(body: Body, field: string, values: readonly T[], required: boolean, issues: Issue[]): T | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (typeof v === "string" && (values as readonly string[]).includes(v)) return v as T;
      issues.push({ field, reason: "invalid_value" });
      return undefined;
   }
   function month(body: Body, field: string, required: boolean, issues: Issue[]): string | null | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (v === null && !required) return null;
      if (typeof v === "string" && MONTH.test(v)) return v;
      issues.push({ field, reason: "invalid_format" });
      return undefined;
   }
   function date(body: Body, field: string, required: boolean, issues: Issue[]): string | null | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (v === null && !required) return null;
      if (typeof v === "string" && DATE.test(v)) return v;
      issues.push({ field, reason: "invalid_format" });
      return undefined;
   }
   const expected = (body: Body) => (typeof body.expected_version === "number" && Number.isInteger(body.expected_version) ? body.expected_version : null);
   const version = (body: Body) => (typeof body.version === "number" && Number.isInteger(body.version) ? body.version : null);

   function createExperience(body: Body) {
      const issues: Issue[] = [];
      const kind = oneOf(body, "kind", EXPERIENCE_KINDS, true, issues);
      const title = text(body, "title", 200, true, issues);
      const organization = text(body, "organization", 200, false, issues) ?? "";
      const started = month(body, "started_on", true, issues);
      const ended = month(body, "ended_on", false, issues) ?? null;
      const summary = text(body, "summary", 2000, false, issues) ?? "";
      if (started && ended && ended < started) issues.push({ field: "ended_on", reason: "invalid_value" });
      if (issues.length || !kind || !title || !started) return invalid(issues);
      const row: Experience = {
         id: newId("exp"),
         kind,
         title,
         organization,
         started_on: started,
         ended_on: ended,
         summary,
         status: "active",
         version: 1,
      };
      graph.experiences.push(row);
      return changed(201, row);
   }

   function updateExperience(row: Experience, body: Body) {
      const v = expected(body);
      if (v === null) return invalid([{ field: "expected_version", reason: "required" }]);
      if (v !== row.version) return conflict(row.version);
      const issues: Issue[] = [];
      const kind = oneOf(body, "kind", EXPERIENCE_KINDS, false, issues);
      const title = body.title === undefined ? undefined : text(body, "title", 200, true, issues);
      const organization = text(body, "organization", 200, false, issues);
      const started = month(body, "started_on", false, issues);
      const ended = month(body, "ended_on", false, issues);
      const summary = text(body, "summary", 2000, false, issues);
      const status = oneOf(body, "status", ["active", "archived"] as const, false, issues);
      const s = started ?? row.started_on;
      const e = ended === undefined ? row.ended_on : ended;
      if (e && e < s) issues.push({ field: "ended_on", reason: "invalid_value" });
      if (issues.length) return invalid(issues);
      Object.assign(row, {
         ...(kind && { kind }),
         ...(title && { title }),
         ...(organization !== undefined && { organization }),
         started_on: s,
         ended_on: e,
         ...(summary !== undefined && { summary }),
         ...(status && { status }),
         version: row.version + 1,
      });
      return changed(200, row);
   }

   function deleteExperience(experienceId: string) {
      const claims = new Set(graph.claims.filter((c) => c.experience_id === experienceId).map((c) => c.id));
      graph = {
         ...graph,
         experiences: graph.experiences.filter((e) => e.id !== experienceId),
         claims: graph.claims.filter((c) => !claims.has(c.id)),
         story_claims: graph.story_claims.filter((l) => !claims.has(l.claim_id)),
         story_experiences: graph.story_experiences.filter((l) => l.experience_id !== experienceId),
      };
      revisions = revisions.filter((r) => !claims.has(r.claim_id));
      promotionEvidence = promotionEvidence.filter((link) => !claims.has(link.claim_id));
      return changed(204);
   }

   const unknownFields = (body: Body, allowed: readonly string[]): Issue[] =>
      Object.keys(body)
         .filter((k) => !allowed.includes(k))
         .map((field) => ({ field, reason: "unknown_field" }));

   /** Manual capture is confirmed unless `confirm: false`; an `ai_capture` fact is always a suggestion (§6). */
   function addClaim(experienceId: string, body: Body) {
      const issues = unknownFields(body, ["kind", "text", "provenance", "sensitivity", "source_excerpt", "attestation", "confirm"]);
      const kind = oneOf(body, "kind", CLAIM_KINDS, true, issues);
      const claimText = text(body, "text", 2000, true, issues);
      const provenance = oneOf(body, "provenance", ["manual", "ai_capture", "debrief", "check_in"] as const, false, issues) ?? "manual";
      const sensitivity = oneOf(body, "sensitivity", SENSITIVITIES, false, issues) ?? "normal";
      const excerpt = body.source_excerpt == null ? null : text(body, "source_excerpt", 200, true, issues);
      // Both post-back refusals name the whole body (backend exchange samples 11 and 12).
      if (provenance === "manual" && body.source_excerpt != null) issues.push({ field: "body", reason: "invalid_value" });
      if (body.confirm !== undefined && typeof body.confirm !== "boolean") issues.push({ field: "confirm", reason: "invalid_value" });
      if (provenance !== "manual" && body.confirm === true) issues.push({ field: "body", reason: "invalid_value" });
      if (body.attestation !== undefined && (typeof body.attestation !== "string" || body.attestation.length > 2048)) issues.push({ field: "attestation", reason: "invalid_value" });
      if (!(provenance === "ai_capture" || provenance === "debrief" || provenance === "check_in") && body.attestation != null) issues.push({ field: "body", reason: "invalid_value" });
      if (provenance === "check_in" && !checkInIsActive()) issues.push({ field: "provenance", reason: "no_active_check_in" });
      if (issues.length || !kind || !claimText) return invalid(issues);
      const t = now();
      const confirmed = provenance === "manual" && body.confirm !== false;
      const row: Claim = {
         id: newId("clm"),
         experience_id: experienceId,
         kind,
         text: claimText,
         status: confirmed ? "confirmed" : "suggested",
         provenance,
         sensitivity,
         confirmed_at: confirmed ? t : null,
         version: 1,
         source_excerpt: excerpt ?? null,
      };
      graph.claims.push(row);
      return changed(201, row);
   }

   /** On a suggestion only: confirm (as written or edited) or reject. */
   /** On a suggestion only: confirm (as written or with edited text) or reject. Body `{decision, expected_version, text?}`. */
   function decideClaim(row: Claim, body: Body) {
      const issues = unknownFields(body, ["decision", "text", "expected_version"]);
      const decision = oneOf(body, "decision", ["confirm", "reject"] as const, true, issues);
      const edited = text(body, "text", 2000, false, issues);
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (decision === "reject" && edited !== undefined) issues.push({ field: "text", reason: "unknown_field" });
      if (issues.length || !decision || v === null) return invalid(issues);
      if (v !== row.version) return conflict(row.version);
      if (row.status !== "suggested") return invalid([{ field: "decision", reason: "invalid_value" }]);
      revisions.push({ claim_id: row.id, claim_version: row.version, kind: row.kind, text: row.text, status: row.status });
      const t = now();
      const contentChanged = edited !== undefined && edited !== row.text;
      Object.assign(row, {
         status: decision === "confirm" ? "confirmed" : "rejected",
         text: edited ?? row.text,
         confirmed_at: decision === "confirm" ? t : null,
         version: row.version + 1,
      });
      // Confirming an unchanged suggestion is not a correction: no story goes stale over it.
      if (!contentChanged) for (const l of graph.story_claims) if (l.claim_id === row.id) l.claim_version = row.version;
      return changed(200, row);
   }

   /** A confirmed fact's correction, body `{expected_version, text}`: one revision row, version + 1; linked stories go stale (spec §2). */
   function correctClaim(row: Claim, body: Body) {
      const issues = unknownFields(body, ["text", "expected_version"]);
      const edited = text(body, "text", 2000, true, issues);
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || v === null || edited === undefined) return invalid(issues);
      if (v !== row.version) return conflict(row.version);
      if (row.status !== "confirmed") return invalid([{ field: "status", reason: "invalid_value" }]);
      revisions.push({ claim_id: row.id, claim_version: row.version, kind: row.kind, text: row.text, status: row.status });
      Object.assign(row, { text: edited, version: row.version + 1 });
      return changed(200, row);
   }

   /** Swaps the fact with its latest revision (spec §2 undo semantics); 422 with no revision. */
   function undoClaim(row: Claim, body: Body) {
      const v = expected(body);
      if (v === null) return invalid([{ field: "expected_version", reason: "required" }]);
      if (v !== row.version) return conflict(row.version);
      const latest = revisions.filter((r) => r.claim_id === row.id).sort((a, b) => b.claim_version - a.claim_version)[0];
      if (!latest) return invalid([{ field: "claim", reason: "invalid_value" }]);
      if (row.status === "confirmed" && latest.status !== "confirmed" && graph.story_claims.some((l) => l.claim_id === row.id))
         return invalid([{ field: "status", reason: "linked" }]);
      revisions.push({ claim_id: row.id, claim_version: row.version, kind: row.kind, text: row.text, status: row.status });
      const t = now();
      Object.assign(row, {
         kind: latest.kind,
         text: latest.text,
         status: latest.status,
         confirmed_at: latest.status === "confirmed" ? (row.confirmed_at ?? t) : null,
         version: row.version + 1,
      });
      return changed(200, row);
   }

   function storyBody(body: Body, partial: boolean, issues: Issue[]) {
      const title = body.title === undefined && partial ? undefined : text(body, "title", 200, true, issues);
      const framework = oneOf(body, "framework", ["star", "free_form"] as const, !partial, issues);
      const notes = text(body, "notes", 20_000, false, issues);
      const year = body.year;
      if (year !== undefined && year !== null && !(typeof year === "number" && Number.isInteger(year) && year >= 1900 && year <= 2100)) {
         issues.push({ field: "year", reason: "invalid_value" });
      }
      const fields = body.fields;
      if (fields !== undefined) {
         const ok =
            typeof fields === "object" &&
            fields !== null &&
            Object.entries(fields).every(([k, v]) => ["situation", "task", "action", "result"].includes(k) && typeof v === "string" && v.length <= 5000);
         if (!ok) issues.push({ field: "fields", reason: "invalid_value" });
      }
      const tags = body.tags;
      if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) issues.push({ field: "tags", reason: "invalid_value" });
      return {
         ...(title !== undefined && { title }),
         ...(framework && { framework }),
         ...(notes !== undefined && { notes }),
         ...(year !== undefined && { year: year as number | null }),
         ...(fields !== undefined && { fields: fields as Story["fields"] }),
         ...(tags !== undefined && { tags: tags as string[] }),
      };
   }

   const ids = (v: unknown) => (Array.isArray(v) && v.every((x) => typeof x === "string") ? [...new Set(v as string[])] : null);

   /**
    * Replaces a story's links. Each newly linked fact is pinned at its current version; a fact that stays linked keeps
    * its pin, so editing links never marks a stale story reviewed (contract question: the spec says "each fact is pinned
    * at its current version").
    */
   function setStoryGraph(storyId: string, body: Body) {
      const issues = unknownFields(body, ["experience_ids", "claim_ids"]);
      const experienceIds = ids(body.experience_ids);
      const claimIds = ids(body.claim_ids);
      if (!experienceIds) issues.push({ field: "experience_ids", reason: "invalid_value" });
      if (!claimIds) issues.push({ field: "claim_ids", reason: "invalid_value" });
      if (issues.length || !experienceIds || !claimIds) return invalid(issues);
      if (experienceIds.some((e) => !graph.experiences.some((x) => x.id === e))) return notFound();
      const claims = claimIds.map((c) => graph.claims.find((x) => x.id === c));
      if (claims.some((c) => !c)) return notFound();
      // R-50 (spec §6): only confirmed facts can be linked.
      if (claims.some((c) => c!.status !== "confirmed")) return invalid([{ field: "claim_ids", reason: "not_confirmed" }]);
      const before = new Map(graph.story_claims.filter((l) => l.story_id === storyId).map((l) => [l.claim_id, l.claim_version]));
      graph.story_claims = [
         ...graph.story_claims.filter((l) => l.story_id !== storyId),
         ...claims.map((c, position) => ({ story_id: storyId, claim_id: c!.id, claim_version: before.get(c!.id) ?? c!.version, position })),
      ];
      graph.story_experiences = [...graph.story_experiences.filter((l) => l.story_id !== storyId), ...experienceIds.map((experience_id) => ({ story_id: storyId, experience_id }))];
      return changed(204);
   }

   function addMapping(storyId: string, body: Body) {
      const issues = unknownFields(body, ["framework", "competency_id", "strength", "origin", "attestation"]);
      const framework = oneOf(body, "framework", FRAMEWORKS, true, issues);
      const cid = typeof body.competency_id === "string" && COMPETENCY_ID.test(body.competency_id) ? body.competency_id : null;
      if (!cid) issues.push({ field: "competency_id", reason: "invalid_format" });
      const origin = oneOf(body, "origin", ["user", "suggested"] as const, false, issues) ?? "user";
      const strength = oneOf(body, "strength", ["primary", "supporting"] as const, origin === "user", issues) ?? "primary";
      if (body.attestation !== undefined && (typeof body.attestation !== "string" || body.attestation.length > 2048)) issues.push({ field: "attestation", reason: "invalid_value" });
      if (origin !== "suggested" && body.attestation != null) issues.push({ field: "body", reason: "invalid_value" });
      if (issues.length || !framework || !cid) return invalid(issues);
      const existing = graph.mappings.find((m) => m.story_id === storyId && m.framework === framework && m.competency_id === cid);
      if (origin === "suggested") {
         if (existing) return changed(200, existing);
         graph.mappings.push({ story_id: storyId, framework, competency_id: cid, strength, origin, accepted: false });
         return changed(201, graph.mappings.at(-1));
      }
      // A user post onto a suggestion accepts it and keeps its origin (backend exchange sample 19).
      const accepting = existing && !existing.accepted;
      if (existing) Object.assign(existing, { strength, accepted: true });
      else graph.mappings.push({ story_id: storyId, framework, competency_id: cid, strength, origin: "user", accepted: true });
      return changed(existing && !accepting ? 200 : 201, existing ?? graph.mappings.at(-1));
   }

   function competencyIds(body: Body, required: boolean, issues: Issue[]): string[] | undefined {
      const v = body.competency_ids;
      if (v === undefined) {
         if (required) issues.push({ field: "competency_ids", reason: "required" });
         return undefined;
      }
      if (!Array.isArray(v) || !v.length || v.length > 20 || v.some((x) => typeof x !== "string" || !COMPETENCY_ID.test(x))) {
         issues.push({ field: "competency_ids", reason: "invalid_value" });
         return undefined;
      }
      const ids = v as string[];
      if (new Set(ids).size !== ids.length) {
         issues.push({ field: "competency_ids", reason: "invalid_value" });
         return undefined;
      }
      return ids;
   }

   /** Validate one immutable practice transcript turn exactly to the backend contract shape. */
   function practiceTurn(value: unknown, index: number, issues: Issue[]): PracticeTurn | null {
      if (typeof value !== "object" || value === null || Array.isArray(value)) {
         issues.push({ field: `turns.${index}`, reason: "invalid_value" });
         return null;
      }
      const body = value as Body;
      const prefix = `turns.${index}`;
      for (const issue of unknownFields(body, ["content_id", "question_id", "prompt_snapshot", "transcript"])) issues.push({ ...issue, field: `${prefix}.${issue.field}` });
      const content = body.content_id == null ? null : typeof body.content_id === "string" && body.content_id.length > 0 && body.content_id.length <= 80 ? body.content_id : undefined;
      const question = body.question_id == null ? null : typeof body.question_id === "string" && body.question_id.length <= 48 && COMPETENCY_ID.test(body.question_id) ? body.question_id : undefined;
      const prompt = typeof body.prompt_snapshot === "string" && body.prompt_snapshot.trim() && body.prompt_snapshot.length <= 2000 ? body.prompt_snapshot : undefined;
      const transcript = typeof body.transcript === "string" && body.transcript.trim() && body.transcript.length <= 10000 ? body.transcript : undefined;
      if (content === undefined || question === undefined || (content === null) !== (question === null)) issues.push({ field: `${prefix}.question_id`, reason: "invalid_value" });
      if (!prompt) issues.push({ field: `${prefix}.prompt_snapshot`, reason: "invalid_value" });
      if (!transcript) issues.push({ field: `${prefix}.transcript`, reason: "invalid_value" });
      if (content === undefined || question === undefined || !prompt || !transcript || (content === null) !== (question === null)) return null;
      return { ...(content === null ? {} : { content_id: content, question_id: question }), prompt_snapshot: prompt, transcript };
   }

   function practiceTurns(value: unknown, issues: Issue[]): PracticeTurn[] {
      if (value === undefined) return [];
      if (!Array.isArray(value) || value.length > 10) {
         issues.push({ field: "turns", reason: "invalid_value" });
         return [];
      }
      return value.flatMap((turn, index) => {
         const parsed = practiceTurn(turn, index, issues);
         return parsed ? [parsed] : [];
      });
   }

   function practiceDebrief(body: Body, issues: Issue[]): PracticeSession["debrief"] {
      for (const issue of unknownFields(body, ["strengths", "missing", "turns_covered"])) issues.push({ ...issue, field: `debrief.${issue.field}` });
      const list = (field: "strengths" | "missing") => {
         const value = body[field];
         if (!Array.isArray(value) || value.length > 10 || value.some((x) => typeof x !== "string" || !x.trim() || x.length > 500)) {
            issues.push({ field, reason: "invalid_value" });
            return [];
         }
         return value as string[];
      };
      const strengths = list("strengths");
      const missing = list("missing");
      const covered = body.turns_covered;
      if (covered !== undefined && (typeof covered !== "number" || !Number.isInteger(covered) || covered < 0 || covered > 10)) issues.push({ field: "turns_covered", reason: "invalid_value" });
      return issues.length ? null : { strengths, missing, ...(covered === undefined ? {} : { turns_covered: covered as number }) };
   }

   function createPracticeSession(body: Body) {
      const issues = unknownFields(body, ["mission_id", "mode", "turns"]);
      if (body.mode !== undefined && body.mode !== "text" && body.mode !== "voice") issues.push({ field: "mode", reason: "invalid_value" });
      const missionId = typeof body.mission_id === "string" ? body.mission_id : null;
      if (body.mission_id != null && typeof body.mission_id !== "string") issues.push({ field: "mission_id", reason: "invalid_value" });
      if (practiceSessions.length >= 100) issues.push({ field: "practice_sessions", reason: "limit" });
      const turns = practiceTurns(body.turns, issues);
      if (issues.length) return invalid(issues);
      if (missionId && !graph.missions.some((m) => m.id === missionId)) return notFound();
      const t = now();
      const row: PracticeSession = { id: newId("prs"), mission_id: missionId, mode: body.mode === "voice" ? "voice" : "text", turns, debrief: null, version: 1, created_at: t, updated_at: t };
      practiceSessions.unshift(row);
      return changed(201, row);
   }

   function updatePracticeSession(row: PracticeSession, body: Body) {
      const v = expected(body);
      if (v === null) return invalid([{ field: "expected_version", reason: "required" }]);
      if (v !== row.version) return conflict(row.version);
      const issues = unknownFields(body, ["expected_version", "turn", "debrief"]);
      const hasTurn = Object.prototype.hasOwnProperty.call(body, "turn");
      const hasDebrief = Object.prototype.hasOwnProperty.call(body, "debrief");
      if (!hasTurn && !hasDebrief) issues.push({ field: "body", reason: "required" });
      if (hasTurn && body.turn === null) issues.push({ field: "turn", reason: "invalid_value" });
      if (hasDebrief && body.debrief === null) issues.push({ field: "debrief", reason: "invalid_value" });
      const turn = hasTurn && body.turn !== null ? practiceTurn(body.turn, row.turns.length, issues) : null;
      if (turn && row.turns.length >= 10) issues.push({ field: "turns", reason: "limit" });
      const debrief = hasDebrief && body.debrief !== null && typeof body.debrief === "object" && !Array.isArray(body.debrief) ? practiceDebrief(body.debrief as Body, issues) : null;
      if (hasDebrief && body.debrief !== null && (typeof body.debrief !== "object" || Array.isArray(body.debrief))) issues.push({ field: "debrief", reason: "invalid_value" });
      if (issues.length) return invalid(issues);
      if (turn) row.turns = [...row.turns, turn];
      if (debrief) row.debrief = debrief;
      row.version += 1;
      row.updated_at = now();
      return changed(200, row);
   }

   function deletePracticeSession(row: PracticeSession) {
      practiceSessions = practiceSessions.filter((session) => session.id !== row.id);
      return changed(204);
   }


   const samePracticeTurn = (left: PracticeTurn, right: PracticeTurn) =>
      left.prompt_snapshot === right.prompt_snapshot && left.transcript === right.transcript && (left.content_id ?? null) === (right.content_id ?? null) && (left.question_id ?? null) === (right.question_id ?? null);

   /** Mirrors the backend idempotent debrief: exact-turn sessions persist coaching feedback and replay it once covered. */
   function mockDebriefForPractice(body: Body) {
      const generated = fakeMockDebrief(body);
      if ("issues" in generated || body.session_id === undefined) return generated;
      const row = practiceSessions.find((session) => session.id === body.session_id);
      if (!row) return notFound();
      const requested = body.turns as PracticeTurn[];
      if (requested.length !== row.turns.length || !requested.every((turn, index) => samePracticeTurn(turn, row.turns[index]))) {
         return invalid([{ field: "turns", reason: "session_mismatch" }]);
      }
      if (row.debrief?.turns_covered === row.turns.length) {
         return json(200, { action: "mock_debrief", result: { strengths: row.debrief.strengths, missing: row.debrief.missing, suggested_claims: [] } });
      }
      const output = generated.ok as { action: string; result: { strengths: string[]; missing: string[]; suggested_claims: unknown[] } };
      row.debrief = { strengths: output.result.strengths, missing: output.result.missing, turns_covered: row.turns.length };
      row.version += 1;
      row.updated_at = now();
      return changed(200, generated.ok);
   }

   /** `POST /missions`; at most 50. The readiness embedded in the response is derived, never stored separately. */
   function createMission(body: Body) {
      const issues = unknownFields(body, ["company", "role", "interview_on", "framework", "competency_ids"]);
      const company = text(body, "company", 200, true, issues);
      const role = text(body, "role", 200, true, issues);
      const interview = date(body, "interview_on", false, issues) ?? null;
      const framework = oneOf(body, "framework", FRAMEWORKS, false, issues) ?? "general";
      const ids = competencyIds(body, true, issues);
      if (graph.missions.length >= 50) issues.push({ field: "missions", reason: "limit" });
      if (issues.length || !company || !role || !ids) return invalid(issues);
      const row: Mission = { id: newId("mis"), company, role, interview_on: interview, framework, competency_ids: ids, status: "active", version: 1, readiness: [] };
      graph.missions.push(row);
      return changed(201, missionOut(graph, row));
   }

   /** `PATCH /missions/{id}`; omitted fields stay unchanged and only `interview_on` may be null. */
   function updateMission(row: Mission, body: Body) {
      const v = expected(body);
      if (v === null) return invalid([{ field: "expected_version", reason: "required" }]);
      if (v !== row.version) return conflict(row.version);
      const issues = unknownFields(body, ["company", "role", "interview_on", "framework", "competency_ids", "status", "expected_version"]);
      const company = body.company === undefined ? undefined : text(body, "company", 200, true, issues);
      const role = body.role === undefined ? undefined : text(body, "role", 200, true, issues);
      const interview = date(body, "interview_on", false, issues);
      const framework = oneOf(body, "framework", FRAMEWORKS, false, issues);
      const ids = competencyIds(body, false, issues);
      const status = oneOf(body, "status", MISSION_STATUSES, false, issues) as MissionStatus | undefined;
      if (issues.length) return invalid(issues);
      Object.assign(row, {
         ...(company !== undefined && { company }),
         ...(role !== undefined && { role }),
         ...(interview !== undefined && { interview_on: interview }),
         ...(framework && { framework }),
         ...(ids && { competency_ids: ids }),
         ...(status && { status }),
         version: row.version + 1,
      });
      return changed(200, missionOut(graph, row));
   }

   function deleteMission(row: Mission) {
      graph = { ...graph, missions: graph.missions.filter((m) => m.id !== row.id) };
      for (const session of practiceSessions) {
         if (session.mission_id === row.id) {
            session.mission_id = null;
            session.version += 1;
            session.updated_at = now();
         }
      }
      return changed(204);
   }

   const VOICE_VERSION = "voice-v1";
   const voiceAccepted = () => Boolean(voiceConsent && (!voiceConsent.withdrawn_at || voiceConsent.withdrawn_at < voiceConsent.accepted_at));
   const voiceStatus = () => ({
      document_id: "behavioral-voice",
      required_version: VOICE_VERSION,
      accepted: voiceAccepted(),
      accepted_at: voiceConsent?.accepted_at ?? null,
      withdrawn_at: voiceConsent?.withdrawn_at ?? null,
      voice_available: true,
   });

   function acceptVoice(body: Body) {
      if (body.document_id !== "behavioral-voice" || typeof body.version !== "string") return invalid([{ field: "document_id", reason: "invalid_value" }]);
      if (body.version !== VOICE_VERSION) return json(409, { code: "consent_version_stale", detail: "Consent version is stale", required_version: VOICE_VERSION });
      if (!voiceAccepted()) voiceConsent = { document_version: VOICE_VERSION, accepted_at: now(), withdrawn_at: voiceConsent?.withdrawn_at ?? null };
      return json(200, voiceStatus());
   }

   function withdrawVoice() {
      if (voiceAccepted() && voiceConsent) voiceConsent.withdrawn_at = now();
      return json(200, voiceStatus());
   }

   function transcribeVoice(row: PracticeSession, raw: unknown, contentType: string | null) {
      if (row.mode !== "voice") return invalid([{ field: "session", reason: "mode" }]);
      if (row.turns.length >= 10) return invalid([{ field: "turns", reason: "limit" }]);
      if (!voiceAccepted()) return json(403, { code: "ai_consent_required", detail: "AI consent is required", document_id: "behavioral-voice", required_version: VOICE_VERSION });
      const size =
         raw instanceof ArrayBuffer
            ? raw.byteLength
            : ArrayBuffer.isView(raw)
              ? raw.byteLength
              : raw instanceof Blob
                ? raw.size
                : 0;
      if (!contentType?.split(";", 1)[0].trim().toLowerCase().match(/^audio\/(x-)?wav$/) || size <= 0) return invalid([{ field: "audio", reason: "invalid_value" }]);
      if (size > 4 * 1024 * 1024) return json(413, { code: "ai_input_too_large", detail: "AI input is too large" });
      return json(200, { transcript: "I owned the incident response, coordinated the rollback, and documented what changed for the team." });
   }


   /** Server-UTC weekly cycle helpers mirrored from the backend. Activation times use the real clock because due/active depends on them. */
   const realNow = () => new Date();
   const utcMidnight = (value: Date) => new Date(Date.UTC(value.getUTCFullYear(), value.getUTCMonth(), value.getUTCDate()));
   const mondayZeroWeekday = (value: Date) => (value.getUTCDay() + 6) % 7;
   const cycleStart = (value: Date, weekday: number) => {
      const midnight = utcMidnight(value);
      midnight.setUTCDate(midnight.getUTCDate() - ((mondayZeroWeekday(midnight) - weekday + 7) % 7));
      return midnight;
   };
   const nextCycleStart = (value: Date, weekday: number) => {
      const next = cycleStart(value, weekday);
      next.setUTCDate(next.getUTCDate() + 7);
      return next;
   };
   const partialCycleSuppression = (value: Date, weekday: number) => (cycleStart(value, weekday).getTime() === utcMidnight(value).getTime() ? null : nextCycleStart(value, weekday));
   const checkInSnoozed = (row: CheckInPreference, value: Date) => row.snoozed_until !== null && Date.parse(row.snoozed_until) > value.getTime();
   const checkInStateFor = (row: CheckInPreference | null) => {
      if (!row) return { due: false, active: false };
      const value = realNow();
      const start = cycleStart(value, row.weekday);
      const prompted = row.last_prompted_at !== null && Date.parse(row.last_prompted_at) >= start.getTime();
      const suppressed = checkInSnoozed(row, value);
      const optedInDay = utcMidnight(new Date(Date.parse(row.created_at))).getTime();
      const cycleBeganSinceOptIn = start.getTime() >= optedInDay;
      return {
         due: row.cadence === "weekly" && value.getTime() >= start.getTime() && cycleBeganSinceOptIn && !prompted && !suppressed,
         active: row.cadence === "weekly" && prompted && !suppressed,
      };
   };
   const checkInIsActive = () => checkInStateFor(checkInPreference).active;

   /** Choose from owner-entered active experiences exactly as the backend does; never infer or invent a fact. */
   function deriveCheckInPrompt(): CheckInPrompt {
      const experiences = graph.experiences.filter((row) => row.status === "active");
      if (!experiences.length) {
         return { experience_id: null, text: "What changed in your work this week? Name one action, result, or lesson in your own words." };
      }
      const confirmed = (experienceId: string) => graph.claims.filter((claim) => claim.experience_id === experienceId && claim.status === "confirmed");
      const chosen = [...experiences].sort((x, y) => {
         const cx = confirmed(x.id);
         const cy = confirmed(y.id);
         const ox = cx.some((claim) => claim.kind === "result" || claim.kind === "metric") ? 1 : 0;
         const oy = cy.some((claim) => claim.kind === "result" || claim.kind === "metric") ? 1 : 0;
         return ox - oy || cx.length - cy.length || x.title.toLowerCase().localeCompare(y.title.toLowerCase()) || x.id.localeCompare(y.id);
      })[0];
      return { experience_id: chosen.id, text: `What changed in “${chosen.title}” this week? Name one action, result, or lesson in your own words.` };
   }

   function checkInResponse() {
      const state = checkInStateFor(checkInPreference);
      return {
         preference: checkInPreference,
         due: state.due,
         active: state.active,
         prompt: state.active ? deriveCheckInPrompt() : null,
      };
   }

   function createCheckIn(body: Body) {
      const issues = unknownFields(body, ["weekday"]);
      const weekday = body.weekday;
      if (!Number.isInteger(weekday) || (weekday as number) < 0 || (weekday as number) > 6) issues.push({ field: "weekday", reason: "invalid_value" });
      if (checkInPreference) issues.push({ field: "check_in", reason: "exists" });
      if (issues.length) return invalid(issues);
      const now = realNow();
      const t = now.toISOString();
      checkInPreference = {
         id: newId("chk"),
         cadence: "weekly",
         weekday: weekday as number,
         last_prompted_at: null,
         snoozed_until: partialCycleSuppression(now, weekday as number)?.toISOString() ?? null,
         version: 1,
         created_at: t,
         updated_at: t,
      };
      return changed(201, checkInPreference);
   }

   function updateCheckIn(body: Body) {
      const issues = unknownFields(body, ["cadence", "weekday", "expected_version"]);
      if (body.cadence !== "off" && body.cadence !== "weekly") issues.push({ field: "cadence", reason: "invalid_value" });
      if (!Number.isInteger(body.weekday) || (body.weekday as number) < 0 || (body.weekday as number) > 6) issues.push({ field: "weekday", reason: "invalid_value" });
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || v === null) return invalid(issues);
      if (!checkInPreference) return notFound();
      if (v !== checkInPreference.version) return conflict(checkInPreference.version);
      const cadence = body.cadence as "off" | "weekly";
      const weekday = body.weekday as number;
      const now = realNow();
      const weekdayChanged = weekday !== checkInPreference.weekday;
      const skipped = checkInSnoozed(checkInPreference, now);
      Object.assign(checkInPreference, { cadence, weekday, version: checkInPreference.version + 1, updated_at: now.toISOString() });
      if (weekdayChanged) {
         // A skip belongs to the schedule it was made on; the new one suppresses only a partial cycle.
         checkInPreference.snoozed_until = partialCycleSuppression(now, weekday)?.toISOString() ?? null;
         if (skipped) checkInPreference.last_prompted_at = null;
      }
      return changed(200, checkInPreference);
   }

   function activateCheckIn(body: Body) {
      const issues = unknownFields(body, ["expected_version"]);
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || v === null) return invalid(issues);
      if (!checkInPreference) return notFound();
      if (v !== checkInPreference.version) return conflict(checkInPreference.version);
      if (!checkInStateFor(checkInPreference).due) return invalid([{ field: "check_in", reason: "not_due" }]);
      const prompt = deriveCheckInPrompt();
      const t = realNow().toISOString();
      Object.assign(checkInPreference, { last_prompted_at: t, version: checkInPreference.version + 1, updated_at: t });
      return changed(200, { preference: checkInPreference, prompt });
   }

   function skipCheckIn(body: Body) {
      const issues = unknownFields(body, ["expected_version"]);
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || v === null) return invalid(issues);
      if (!checkInPreference) return notFound();
      if (v !== checkInPreference.version) return conflict(checkInPreference.version);
      const next = cycleStart(realNow(), checkInPreference.weekday);
      next.setUTCDate(next.getUTCDate() + 7);
      Object.assign(checkInPreference, { snoozed_until: next.toISOString(), version: checkInPreference.version + 1, updated_at: realNow().toISOString() });
      return changed(200, checkInPreference);
   }

   function rehearsalFor(storyId: string) {
      return rehearsals.find((row) => row.story_id === storyId) ?? null;
   }

   function recallWrite(card: RecallCard, rehearsal: StoryRehearsal) {
      return { card, rehearsal };
   }

   const addDays = (iso: string, days: number) => {
      const day = new Date(`${iso.slice(0, 10)}T00:00:00.000Z`);
      day.setUTCDate(day.getUTCDate() + days);
      return day.toISOString().slice(0, 10);
   };

   function createRecallCard(story: Story, body: Body) {
      const issues = unknownFields(body, []);
      if (issues.length) return invalid(issues);
      if (recallCards.some((row) => row.story_id === story.id)) return invalid([{ field: "recall", reason: "exists" }]);
      if (recallCards.length >= 200) return invalid([{ field: "recall_cards", reason: "limit" }]);
      const t = now();
      const card: RecallCard = {
         id: newId("rec"),
         story_id: story.id,
         due_on: new Date().toISOString().slice(0, 10),
         interval_days: 1,
         ease: 2.5,
         version: 1,
         created_at: t,
         updated_at: t,
      };
      let rehearsal = rehearsalFor(story.id);
      if (!rehearsal) {
         rehearsal = {
            id: newId("reh"),
            story_id: story.id,
            status: "draft",
            last_rehearsed_at: null,
            rehearsal_count: 0,
            version: 1,
            created_at: t,
            updated_at: t,
         };
         rehearsals.push(rehearsal);
      }
      recallCards.push(card);
      return changed(201, recallWrite(card, rehearsal));
   }

   function reviewRecallCard(card: RecallCard, body: Body) {
      const issues = unknownFields(body, ["outcome", "expected_version"]);
      const outcome = oneOf(body, "outcome", RECALL_OUTCOMES, true, issues) as RecallOutcome | undefined;
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || !outcome || v === null) return invalid(issues);
      if (v !== card.version) return conflict(card.version);
      const t = now();
      const [interval, ease] = nextRecallSchedule(card.interval_days, card.ease, outcome);
      Object.assign(card, {
         interval_days: interval,
         ease,
         due_on: addDays(new Date().toISOString(), interval),
         version: card.version + 1,
         updated_at: t,
      });
      let rehearsal = rehearsalFor(card.story_id);
      if (!rehearsal) {
         rehearsal = {
            id: newId("reh"),
            story_id: card.story_id,
            status: "draft",
            last_rehearsed_at: t,
            rehearsal_count: 1,
            version: 1,
            created_at: t,
            updated_at: t,
         };
         rehearsals.push(rehearsal);
      } else {
         Object.assign(rehearsal, {
            last_rehearsed_at: t,
            rehearsal_count: rehearsal.rehearsal_count + 1,
            version: rehearsal.version + 1,
            updated_at: t,
         });
      }
      return changed(200, recallWrite(card, rehearsal));
   }

   function updateRehearsal(row: StoryRehearsal, body: Body) {
      const issues = unknownFields(body, ["status", "expected_version"]);
      const status = oneOf(body, "status", REHEARSAL_STATUSES, true, issues) as RehearsalStatus | undefined;
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (issues.length || !status || v === null) return invalid(issues);
      if (v !== row.version) return conflict(row.version);
      Object.assign(row, { status, version: row.version + 1, updated_at: now() });
      return changed(200, row);
   }

   function recallList(): RecallOut[] {
      return recallCards
         .flatMap((card) => {
            const story = graph.stories.find((row) => row.id === card.story_id);
            if (!story) return [];
            const prompts: RecallPrompt[] = graph.story_questions
               .filter((question) => question.story_id === story.id)
               .sort((x, y) => x.content_id.localeCompare(y.content_id) || x.question_id.localeCompare(y.question_id))
               .map((question) => ({ kind: "question" as const, content_id: question.content_id, question_id: question.question_id, text: question.question_snapshot }));
            return [
               {
                  card,
                  rehearsal: rehearsalFor(story.id),
                  story: { id: story.id, title: story.title, framework: story.framework },
                  prompts: prompts.length ? prompts : [{ kind: "story" as const, text: story.title }],
               },
            ];
         })
         .sort((x, y) => x.card.due_on.localeCompare(y.card.due_on) || x.story.title.localeCompare(y.story.title) || x.story.id.localeCompare(y.story.id));
   }

   function orderedPromotionCriteria() {
      return [...promotionCriteria].sort((a, b) => a.position - b.position || a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id));
   }

   function promotionStatus(confirmed: number) {
      return confirmed >= 2 ? "covered" : confirmed === 1 ? "thin" : "gap";
   }

   /** The live Inside lens: evidence is a link, so claim corrections/decisions change what counts on the next read. */
   function promotionReadiness(): PromotionReadiness {
      const claimOrder = new Map(graph.claims.map((claim, index) => [claim.id, index]));
      const rows: PromotionCriterionReadiness[] = orderedPromotionCriteria().map((criterion) => {
         const evidence: PromotionEvidence[] = promotionEvidence
            .filter((link) => link.criterion_id === criterion.id)
            .flatMap((link) => {
               const claim = graph.claims.find((row) => row.id === link.claim_id);
               const experience = claim ? graph.experiences.find((row) => row.id === claim.experience_id) : undefined;
               return claim && experience
                  ? [{ ...link, claim: structuredClone(claim), experience: { id: experience.id, title: experience.title, organization: experience.organization } }]
                  : [];
            })
            .sort((a, b) => (claimOrder.get(a.claim_id) ?? 0) - (claimOrder.get(b.claim_id) ?? 0) || a.claim_id.localeCompare(b.claim_id));
         const confirmed = evidence.filter((row) => row.claim.status === "confirmed").length;
         return {
            criterion: structuredClone(criterion),
            status: promotionStatus(confirmed),
            confirmed_evidence_count: confirmed,
            non_counting_evidence_count: evidence.length - confirmed,
            evidence,
         };
      });
      return {
         criteria: rows,
         summary: {
            total: rows.length,
            covered: rows.filter((row) => row.status === "covered").length,
            thin: rows.filter((row) => row.status === "thin").length,
            gap: rows.filter((row) => row.status === "gap").length,
         },
      };
   }

   function createPromotionCriterion(body: Body) {
      const issues = unknownFields(body, ["label", "level_name", "position"]);
      const label = text(body, "label", 200, true, issues);
      const level = text(body, "level_name", 80, true, issues);
      let position: number | undefined;
      if (body.position !== undefined) {
         if (typeof body.position === "number" && Number.isInteger(body.position) && body.position >= 0) position = body.position;
         else issues.push({ field: "position", reason: "invalid_value" });
      }
      if (promotionCriteria.length >= 50) issues.push({ field: "ladder_criteria", reason: "limit" });
      if (issues.length || !label || !level) return invalid(issues);
      const t = now();
      const row: PromotionCriterion = {
         id: newId("crt"),
         label,
         level_name: level,
         position: position ?? (promotionCriteria.length ? Math.max(...promotionCriteria.map((criterion) => criterion.position)) + 1 : 0),
         version: 1,
         created_at: t,
         updated_at: t,
      };
      promotionCriteria.push(row);
      return changed(201, row);
   }

   function updatePromotionCriterion(row: PromotionCriterion, body: Body) {
      const issues = unknownFields(body, ["label", "level_name", "position", "expected_version"]);
      const label = text(body, "label", 200, true, issues);
      const level = text(body, "level_name", 80, true, issues);
      const v = expected(body);
      if (v === null) issues.push({ field: "expected_version", reason: "required" });
      if (body.position === undefined) issues.push({ field: "position", reason: "required" });
      else if (!(typeof body.position === "number" && Number.isInteger(body.position) && body.position >= 0)) issues.push({ field: "position", reason: "invalid_value" });
      if (issues.length || !label || !level || v === null || typeof body.position !== "number") return invalid(issues);
      if (v !== row.version) return conflict(row.version);
      Object.assign(row, { label, level_name: level, position: body.position, version: row.version + 1, updated_at: now() });
      return changed(200, row);
   }

   function deletePromotionCriterion(row: PromotionCriterion) {
      promotionCriteria = promotionCriteria.filter((criterion) => criterion !== row);
      promotionEvidence = promotionEvidence.filter((link) => link.criterion_id !== row.id);
      return changed(204);
   }

   function addPromotionEvidence(criterion: PromotionCriterion, body: Body) {
      const issues = unknownFields(body, ["claim_id"]);
      const claimId = typeof body.claim_id === "string" ? body.claim_id : null;
      if (!claimId) issues.push({ field: "claim_id", reason: "required" });
      if (issues.length || !claimId) return invalid(issues);
      const claim = graph.claims.find((row) => row.id === claimId);
      if (!claim) return notFound();
      if (claim.status === "rejected") return invalid([{ field: "claim_id", reason: "rejected" }]);
      const existing = promotionEvidence.find((row) => row.criterion_id === criterion.id && row.claim_id === claimId);
      if (existing) return json(200, existing);
      if (promotionEvidence.filter((row) => row.criterion_id === criterion.id).length >= 50) return invalid([{ field: "criterion_evidence", reason: "limit" }]);
      const row: PromotionEvidenceLink = { criterion_id: criterion.id, claim_id: claimId, created_at: now() };
      promotionEvidence.push(row);
      return changed(201, row);
   }

   const plainText = (value: string) => value.split(/\s+/).filter(Boolean).join(" ");

   /** Plain-text packet markdown, derived at request time and never stored. */
   function promotionPacket(includeConfidential: boolean) {
      const readiness = promotionReadiness();
      const generatedAt = now();
      const confidentialOmitted = new Set<string>();
      const unconfirmedOmitted = new Set<string>();
      for (const row of readiness.criteria) {
         for (const evidence of row.evidence) {
            if (evidence.claim.status !== "confirmed") unconfirmedOmitted.add(evidence.claim_id);
            else if (evidence.claim.sensitivity === "confidential" && !includeConfidential) confidentialOmitted.add(evidence.claim_id);
         }
      }
      const privacy = includeConfidential
         ? `Privacy: confidential facts are included by explicit request; unconfirmed linked facts are omitted (${unconfirmedOmitted.size}).`
         : `Privacy: confidential facts are excluded (${confidentialOmitted.size} omitted); unconfirmed linked facts are omitted (${unconfirmedOmitted.size}).`;
      const lines = [
         "# Promotion evidence packet",
         `Generated: ${generatedAt}`,
         privacy,
         "This is coverage of user-entered criteria, not a score, performance assessment, recommendation or promotion decision.",
         "",
      ];
      if (!readiness.criteria.length) lines.push("No promotion criteria entered.");
      const grouped = new Map<string, PromotionCriterionReadiness[]>();
      for (const row of readiness.criteria) {
         const rows = grouped.get(row.criterion.level_name) ?? [];
         rows.push(row);
         grouped.set(row.criterion.level_name, rows);
      }
      for (const [level, rows] of grouped) {
         lines.push(`## ${plainText(level)}`, "");
         for (const row of rows) {
            lines.push(
               `### ${plainText(row.criterion.label)}`,
               `Status: ${row.status} — ${row.confirmed_evidence_count} confirmed evidence ${row.confirmed_evidence_count === 1 ? "fact" : "facts"}; ${row.non_counting_evidence_count} linked ${row.non_counting_evidence_count === 1 ? "fact" : "facts"} not counting.`,
            );
            const included = row.evidence.filter((evidence) => evidence.claim.status === "confirmed" && (includeConfidential || evidence.claim.sensitivity !== "confidential"));
            if (!included.length) lines.push("No confirmed evidence facts included.");
            for (const evidence of included) {
               const marker = evidence.claim.sensitivity === "confidential" ? " [confidential]" : "";
               const organization = plainText(evidence.experience.organization);
               lines.push(`- [${evidence.claim.kind}]${marker} ${plainText(evidence.claim.text)} — ${plainText(evidence.experience.title)}${organization ? ` (${organization})` : ""}`);
            }
            lines.push("");
         }
      }
      return {
         format_version: 1 as const,
         generated_at: generatedAt,
         include_confidential: includeConfidential,
         omitted_confidential_count: includeConfidential ? 0 : confidentialOmitted.size,
         omitted_unconfirmed_count: unconfirmedOmitted.size,
         markdown: `${lines.join("\n").trimEnd()}\n`,
      };
   }

   /** Copy-only deterministic suggestions: exact confirmed facts regrouped for each surface; nothing is persisted. */
   function profileSuggestion(body: Body) {
      const issues = unknownFields(body, ["claims", "include_confidential"]);
      const input = Array.isArray(body.claims) ? body.claims : null;
      if (!input || input.length < 1 || input.length > 20) issues.push({ field: "claims", reason: "invalid_value" });
      if (body.include_confidential !== undefined && typeof body.include_confidential !== "boolean") issues.push({ field: "include_confidential", reason: "invalid_value" });
      const ids: string[] = [];
      if (input) {
         input.forEach((row, index) => {
            const requestText = typeof row === "object" && row !== null ? (row as Body).text : null;
            if (
               typeof row !== "object" ||
               row === null ||
               typeof (row as Body).id !== "string" ||
               typeof requestText !== "string" ||
               requestText.length < 1 ||
               requestText.length > 2000 ||
               !CLAIM_KINDS.includes((row as Body).kind as Claim["kind"])
            ) {
               issues.push({ field: `claims.${index}`, reason: "invalid_value" });
               return;
            }
            const id = (row as Body).id as string;
            if (!ids.includes(id)) ids.push(id);
         });
      }
      if (issues.length) return invalid(issues);
      const rows = ids.map((id) => graph.claims.find((claim) => claim.id === id));
      if (rows.some((row) => !row)) return notFound();
      const claims = rows as Claim[];
      if (claims.some((row) => row.status !== "confirmed")) return invalid([{ field: "claims", reason: "not_confirmed" }]);
      if (body.include_confidential !== true && claims.some((row) => row.sensitivity === "confidential")) return invalid([{ field: "claims", reason: "confidential" }]);

      const chosen: Claim[] = [];
      const chosenIds = new Set<string>();
      const choose = (claim: Claim | undefined) => {
         if (claim && !chosenIds.has(claim.id) && chosen.length < 4) {
            chosen.push(claim);
            chosenIds.add(claim.id);
         }
      };
      choose(claims.find((claim) => claim.kind === "action"));
      choose(claims.find((claim) => claim.kind === "result" || claim.kind === "metric"));
      for (const claim of claims) choose(claim);

      const fitting: Array<[number, Claim]> = [];
      let total = 0;
      for (const [index, claim] of chosen.map((claim, index) => [index, claim] as [number, Claim]).sort((a, b) => a[1].text.length - b[1].text.length || a[0] - b[0])) {
         const extra = claim.text.length + (fitting.length ? 2 : 0);
         if (total + extra <= 2000) {
            fitting.push([index, claim]);
            total += extra;
         }
      }
      const packed = fitting.sort((a, b) => a[0] - b[0]).map(([, claim]) => claim);
      const combined = packed.map((claim) => claim.text).join("\n\n");
      const resume = [
         ...(packed.length > 1 && combined ? [{ kind: "summary", text: combined, claim_ids: packed.map((claim) => claim.id) }] : []),
         ...chosen.map((claim) => ({ kind: "bullet", text: claim.text, claim_ids: [claim.id] })),
      ].slice(0, 5);
      const linkedin = [
         ...(combined ? [{ kind: "about", text: combined, claim_ids: packed.map((claim) => claim.id) }] : []),
         ...chosen.map((claim) => ({ kind: "experience", text: claim.text, claim_ids: [claim.id] })),
      ].slice(0, 5);
      const kinds = new Set(claims.map((claim) => claim.kind));
      const missing: string[] = [];
      if (![...kinds].some((kind) => kind === "result" || kind === "metric")) missing.push("add a confirmed result or metric before relying on these suggestions.");
      if (!kinds.has("action")) missing.push("add a confirmed action in your own words so the draft shows what you did.");
      if (claims.length < 2) missing.push("add another confirmed fact so the suggestion has enough context.");
      return json(200, { action: "profile_suggestion", result: { resume, linkedin, missing } });
   }

   /** `POST /imports`: extraction writes only suggested claims; the pasted input text is never stored anywhere. */
   function createImport(body: Body) {
      const issues = unknownFields(body, ["experience_id", "source", "text"]);
      const experienceId = typeof body.experience_id === "string" ? body.experience_id : null;
      const source = oneOf(body, "source", IMPORT_SOURCES, true, issues);
      const pasted = text(body, "text", 20_000, true, issues);
      if (!experienceId) issues.push({ field: "experience_id", reason: "invalid_value" });
      if (importBatches.length >= 100) issues.push({ field: "imports", reason: "limit" });
      if (issues.length || !experienceId || !source || !pasted) return invalid(issues);
      const experience = graph.experiences.find((row) => row.id === experienceId);
      if (!experience) return notFound();
      const extracted = fakeResumeImportText(pasted);
      const t = now();
      const batch: ImportBatch = {
         id: newId("imp"),
         source,
         status: "completed",
         claim_count: extracted.claims.length,
         version: 1,
         created_at: t,
         updated_at: t,
      };
      const rows: Claim[] = extracted.claims.map((claim) => ({
         id: newId("clm"),
         experience_id: experienceId,
         kind: claim.kind,
         text: claim.text,
         status: "suggested",
         provenance: "resume_import",
         sensitivity: "normal",
         confirmed_at: null,
         version: 1,
         source_excerpt: claim.source_excerpt,
      }));
      importBatches.push(batch);
      graph.claims.push(...rows);
      return changed(201, { batch, claims: rows, missing: extracted.missing });
   }

   function deleteImport(importId: string) {
      const before = importBatches.length;
      importBatches = importBatches.filter((row) => row.id !== importId);
      return importBatches.length === before ? notFound() : changed(204);
   }

   function exportDocument() {
      const { experiences, claims, story_experiences, story_claims, story_questions, stories, mappings, missions } = graph;
      const exportedMissions = missions.map((m) => {
         const row: Omit<Mission, "readiness"> & { readiness?: Mission["readiness"] } = { ...m };
         delete row.readiness;
         return row;
      });
      const v2 = { experiences, claims, story_experiences, story_claims, competency_mappings: mappings, story_questions, missions: exportedMissions, claim_revisions: revisions, practice_sessions: practiceSessions, import_batches: importBatches, recall_cards: recallCards, story_rehearsals: rehearsals, check_in_preferences: checkInPreference ? [checkInPreference] : [], ladder_criteria: promotionCriteria, criterion_evidence: promotionEvidence };
      const nonEmpty = Object.values(v2).some((rows) => rows.length);
      return { format_version: nonEmpty ? 2 : 1, exported_at: now(), preference: null, stories, answers: [], links: [], ai_consent: voiceConsent ? [{ document_id: "behavioral-voice", ...voiceConsent }] : [], ...(nonEmpty && { behavioral_v2: v2 }) };
   }

   /** `GET /graph` as the backend sends it, with `stale`, `grounded` and `coverage` from the shared derivations. */
   function graphOut() {
      const rows = toGraphOutRows(graph);
      const mapped = new Map(graph.mappings.filter((m) => m.accepted).map((m) => [mappingKey(m), m]));
      return {
         ...rows,
         stories: rows.stories.map((s) => ({ ...s, stale: isStale(graph, s.story_id), grounded: isGrounded(graph, s.story_id) })),
         missions: rows.missions.map((m) => missionOut(graph, m)),
         coverage: [...mapped.values()].map(({ framework, competency_id }) => {
            const c = { framework, id: competency_id };
            return { framework, competency_id, status: coverageOf(graph, c), story_ids: storiesFor(graph, c).map((x) => x.id) };
         }),
      };
   }

   async function handle(method: string, path: string, body: Body, query: URLSearchParams, rawBody?: unknown, contentType?: string | null): Promise<Response> {
      const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
      const [a, b, c, d, e] = parts;

      if (method === "GET" && a === "graph" && parts.length === 1) return json(200, graphOut());
      if (method === "GET" && a === "stories" && parts.length === 1) {
         const limit = Number(query.get("limit") ?? 50);
         const offset = Number(query.get("offset") ?? 0);
         return json(200, { items: graph.stories.slice(offset, offset + limit), total: graph.stories.length, limit, offset });
      }
      if (method === "GET" && a === "export" && parts.length === 1) return json(200, exportDocument());
      if (method === "POST" && a === "delete-all" && parts.length === 1) {
         if (body.confirm !== "delete-all") return invalid([{ field: "confirm", reason: "invalid_value" }]);
         // P7 counts only for now (WS4 answer Q8); graph rows go in the same transaction.
         const deleted = { stories: graph.stories.length, answers: 0, links: 0, preference: false };
         graph = clone(EMPTY_GRAPH);
         revisions = [];
         practiceSessions = [];
         importBatches = [];
         recallCards = [];
         rehearsals = [];
         checkInPreference = null;
         promotionCriteria = [];
         promotionEvidence = [];
         return changed(200, { deleted });
      }

      if (a === "ai" && method === "POST" && parts.length === 2 && b === "profile-suggestion") {
         const failure = options.aiFailure?.(b);
         return failure ? json(failure.status, failure.body) : profileSuggestion(body);
      }

      if (a === "ai" && method === "POST" && parts.length === 2) {
         const failure = options.aiFailure?.(b);
         if (failure) return json(failure.status, failure.body);
         const result =
            b === "capture"
               ? fakeCapture(body)
               : b === "story-from-claims"
                 ? fakeStoryDraft(body)
                 : b === "map-competencies"
                   ? fakeMapping(body)
                   : b === "mock-debrief"
                     ? mockDebriefForPractice(body)
                     : b === "jd-fit"
                       ? fakeJdFit(body, (competencyId) => {
                            const competency = { framework: "general" as const, id: competencyId };
                            return { status: coverageOf(graph, competency), story_ids: storiesFor(graph, competency).map((story) => story.id) };
                         })
                       : null;
         if (!result) return notFound();
         if (result instanceof Response) return result;
         return "issues" in result ? invalid(result.issues) : json(200, result.ok);
      }

      if (a === "voice-consent") {
         if (parts.length === 1 && method === "GET") return json(200, voiceStatus());
         if (parts.length === 1 && method === "POST") return acceptVoice(body);
         if (parts.length === 2 && b === "withdraw" && method === "POST") return withdrawVoice();
      }


      if (a === "check-in") {
         if (parts.length === 1 && method === "GET") return json(200, checkInResponse());
         if (parts.length === 1 && method === "POST") return createCheckIn(body);
         if (parts.length === 1 && method === "PATCH") return updateCheckIn(body);
         if (parts.length === 1 && method === "DELETE") {
            if (!checkInPreference) return notFound();
            checkInPreference = null;
            return changed(204);
         }
         if (parts.length === 2 && b === "prompt" && method === "POST") return activateCheckIn(body);
         if (parts.length === 2 && b === "skip" && method === "POST") return skipCheckIn(body);
      }

      if (a === "promotion") {
         if (parts.length === 1 && method === "GET") return json(200, promotionReadiness());
         if (parts.length === 2 && b === "criteria" && method === "POST") return createPromotionCriterion(body);
         if (parts.length === 2 && b === "packet" && method === "GET") {
            const include = query.get("include_confidential") ?? "false";
            if (include !== "true" && include !== "false") return invalid([{ field: "include_confidential", reason: "invalid" }]);
            return json(200, promotionPacket(include === "true"));
         }
         if (b !== "criteria") return notFound();
         const criterion = promotionCriteria.find((row) => row.id === c);
         if (!criterion) return notFound();
         if (parts.length === 3 && method === "PATCH") return updatePromotionCriterion(criterion, body);
         if (parts.length === 3 && method === "DELETE") return deletePromotionCriterion(criterion);
         if (parts.length === 4 && d === "evidence" && method === "POST") return addPromotionEvidence(criterion, body);
         if (parts.length === 5 && d === "evidence" && method === "DELETE") {
            const existing = promotionEvidence.find((row) => row.criterion_id === criterion.id && row.claim_id === e);
            if (!existing) return notFound();
            promotionEvidence = promotionEvidence.filter((row) => row !== existing);
            return changed(204);
         }
      }

      if (method === "GET" && a === "recall" && parts.length === 1) return json(200, recallList());

      if (a === "practice-sessions") {
         if (parts.length === 1 && method === "POST") return createPracticeSession(body);
         if (parts.length === 1 && method === "GET") return json(200, practiceSessions.slice(0, 100));
         const row = practiceSessions.find((session) => session.id === b);
         if (!row) return notFound();
         if (parts.length === 3 && c === "transcribe" && method === "POST") return transcribeVoice(row, rawBody, contentType ?? null);
         if (parts.length === 2 && method === "GET") return json(200, row);
         if (parts.length === 2 && method === "PATCH") return updatePracticeSession(row, body);
         if (parts.length === 2 && method === "DELETE") return deletePracticeSession(row);
      }

      if (a === "missions") {
         if (parts.length === 1 && method === "POST") return createMission(body);
         const row = graph.missions.find((m) => m.id === b);
         if (!row) return notFound();
         if (parts.length === 2 && method === "GET") {
            const include = query.get("include_confidential") ?? "false";
            if (include !== "true" && include !== "false") return invalid([{ field: "include_confidential", reason: "invalid" }]);
            return json(200, missionDetail(graph, row, include === "true"));
         }
         if (parts.length === 2 && method === "PATCH") return updateMission(row, body);
         if (parts.length === 2 && method === "DELETE") return deleteMission(row);
      }

      if (a === "imports") {
         if (parts.length === 1 && method === "POST") return createImport(body);
         if (parts.length === 1 && method === "GET") return json(200, importBatches.slice(-100).reverse());
         if (parts.length === 2 && method === "DELETE") return deleteImport(b ?? "");
      }

      if (a === "experiences") {
         if (parts.length === 1 && method === "POST") return createExperience(body);
         const row = graph.experiences.find((x) => x.id === b);
         if (!row) return notFound();
         if (parts.length === 2 && method === "PATCH") return updateExperience(row, body);
         if (parts.length === 2 && method === "DELETE") return deleteExperience(row.id);
         if (parts.length === 3 && c === "claims" && method === "POST") return addClaim(row.id, body);
      }

      if (a === "claims" && parts.length === 3 && method === "POST") {
         const row = graph.claims.find((x) => x.id === b);
         if (!row) return notFound();
         if (c === "decision") return decideClaim(row, body);
         if (c === "correct") return correctClaim(row, body);
         if (c === "undo") return undoClaim(row, body);
      }

      if (a === "stories") {
         if (parts.length === 1 && method === "POST") {
            const issues: Issue[] = [];
            const fields = storyBody(body, false, issues);
            if (issues.length) return invalid(issues);
            const t = now();
            const row: Story = {
               id: newId("sty"),
               title: fields.title ?? "",
               framework: fields.framework ?? "star",
               notes: fields.notes ?? "",
               year: fields.year ?? null,
               fields: fields.fields ?? {},
               tags: fields.tags ?? [],
               answer_ids: [],
               created_at: t,
               updated_at: t,
               version: 1,
            };
            graph.stories.push(row);
            return changed(201, row);
         }
         const story = graph.stories.find((s) => s.id === b);
         if (!story) return notFound();
         if (c === "recall") {
            const card = recallCards.find((row) => row.story_id === story.id);
            if (parts.length === 3 && method === "POST") return createRecallCard(story, body);
            if (!card) return notFound();
            if (parts.length === 3 && method === "DELETE") {
               recallCards = recallCards.filter((row) => row !== card);
               return changed(204);
            }
            if (parts.length === 4 && d === "review" && method === "POST") return reviewRecallCard(card, body);
         }
         if (c === "rehearsal") {
            const rehearsal = rehearsalFor(story.id);
            if (!rehearsal) return notFound();
            if (parts.length === 3 && method === "GET") return json(200, rehearsal);
            if (parts.length === 3 && method === "PATCH") return updateRehearsal(rehearsal, body);
            if (parts.length === 3 && method === "DELETE") {
               rehearsals = rehearsals.filter((row) => row !== rehearsal);
               return changed(204);
            }
         }
         if (parts.length === 2 && method === "PATCH") {
            const v = version(body);
            if (v === null) return invalid([{ field: "version", reason: "required" }]);
            if (v !== story.version) return conflict(story.version);
            const issues: Issue[] = [];
            const fields = storyBody(body, true, issues);
            if (!Object.keys(fields).length) issues.push({ field: "body", reason: "required" });
            if (issues.length) return invalid(issues);
            Object.assign(story, fields, { version: story.version + 1, updated_at: now() });
            return changed(200, story);
         }
         if (parts.length === 2 && method === "DELETE") {
            graph = {
               ...graph,
               stories: graph.stories.filter((s) => s.id !== story.id),
               story_claims: graph.story_claims.filter((l) => l.story_id !== story.id),
               story_experiences: graph.story_experiences.filter((l) => l.story_id !== story.id),
               mappings: graph.mappings.filter((m) => m.story_id !== story.id),
               story_questions: graph.story_questions.filter((q) => q.story_id !== story.id),
            };
            recallCards = recallCards.filter((row) => row.story_id !== story.id);
            rehearsals = rehearsals.filter((row) => row.story_id !== story.id);
            return changed(204);
         }
         if (c === "graph" && parts.length === 3 && method === "PUT") return setStoryGraph(story.id, body);
         if (c === "review" && parts.length === 3 && method === "POST") {
            for (const l of graph.story_claims) {
               if (l.story_id === story.id) l.claim_version = graph.claims.find((x) => x.id === l.claim_id)?.version ?? l.claim_version;
            }
            return changed(204);
         }
         if (c === "mappings") {
            if (parts.length === 3 && method === "POST") return addMapping(story.id, body);
            const row = graph.mappings.find((m) => m.story_id === story.id && m.framework === d && m.competency_id === e);
            if (!row) return notFound();
            if (parts.length === 6 && parts[5] === "accept" && method === "POST") {
               row.accepted = true;
               return changed(200, row);
            }
            if (parts.length === 5 && method === "DELETE") {
               graph.mappings = graph.mappings.filter((m) => m !== row);
               return changed(204);
            }
         }
         if (c === "questions") {
            if (parts.length === 3 && method === "POST") {
               const issues = unknownFields(body, ["content_id", "question_id", "question_snapshot"]);
               const contentId = text(body, "content_id", 200, true, issues);
               const questionId = typeof body.question_id === "string" && COMPETENCY_ID.test(body.question_id) ? body.question_id : null;
               if (!questionId) issues.push({ field: "question_id", reason: "invalid_format" });
               const snapshot = text(body, "question_snapshot", 2000, true, issues);
               if (issues.length || !contentId || !questionId || !snapshot) return invalid(issues);
               const existing = graph.story_questions.find((q) => q.story_id === story.id && q.content_id === contentId && q.question_id === questionId);
               if (existing) return json(201, existing);
               const row = { story_id: story.id, content_id: contentId, question_id: questionId, question_snapshot: snapshot };
               graph.story_questions.push(row);
               return changed(201, row);
            }
            if (parts.length === 5 && method === "DELETE") {
               const before = graph.story_questions.length;
               graph.story_questions = graph.story_questions.filter((q) => !(q.story_id === story.id && q.content_id === d && q.question_id === e));
               return graph.story_questions.length === before ? notFound() : changed(204);
            }
         }
      }
      return notFound();
   }

   const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://fake.local");
      const prefix = "/me/prep";
      if (!url.pathname.startsWith(prefix)) return notFound();
      const headers = new Headers(init?.headers);
      if (!headers.get("Authorization")?.startsWith("Bearer ")) return json(401, { code: "unauthenticated" });
      let body: Body = {};
      if (typeof init?.body === "string") {
         try {
            const parsed: unknown = JSON.parse(init.body);
            if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) body = parsed as Body;
         } catch {
            return invalid([{ field: "body", reason: "invalid_format" }]);
         }
      }
      return handle((init?.method ?? "GET").toUpperCase(), url.pathname.slice(prefix.length), body, url.searchParams, init?.body, headers.get("content-type"));
   };

   return {
      fetch: fakeFetch,
      snapshot: () => clone(graph),
      snapshotImports: () => structuredClone(importBatches),
      snapshotRecall: () => ({ cards: structuredClone(recallCards), rehearsals: structuredClone(rehearsals) }),
      snapshotCheckIn: () => (checkInPreference ? structuredClone(checkInPreference) : null),
   };
}

export type FakeBehavioralApi = ReturnType<typeof createFakeBehavioralApi>;
