import { isRecord, isStory } from "@/lib/prep/guards";

import {
   CLAIM_KINDS,
   CLAIM_STATUSES,
   EXPERIENCE_KINDS,
   FRAMEWORKS,
   IMPORT_SOURCES,
   REHEARSAL_STATUSES,
   MISSION_STATUSES,
   PROVENANCES,
   SENSITIVITIES,
   type Claim,
   type CompetencyMapping,
   type CoverageOut,
   type GraphOut,
   type GraphOutStory,
   type ImportBatch,
   type ImportCreated,
   type Mission,
   type MissionDetail,
   type MissionReadiness,
   type PracticeSession,
   type PracticeTurn,
   type CheckInPreference,
   type CheckInPromptWrite,
   type CheckInState,
   type PromotionCriterion,
   type PromotionEvidenceLink,
   type PromotionPacket,
   type PromotionReadiness,
   type ProfileSuggestionResponse,
   type RecallCard,
   type RecallOut,
   type RecallWriteOut,
   type StoryRehearsal,
   type VoiceConsentStatus,
   type Experience,
   type Graph,
   type StoryClaim,
   type StoryExperience,
   type StoryQuestion,
} from "./types";

const isString = (v: unknown): v is string => typeof v === "string";
const isNullableString = (v: unknown): v is string | null => v === null || isString(v);
const isVersion = (v: unknown): v is number => typeof v === "number" && Number.isInteger(v) && v >= 1;
const oneOf =
   <T extends string>(values: readonly T[]) =>
   (v: unknown): v is T =>
      isString(v) && (values as readonly string[]).includes(v);
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DATE = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const isMonth = (v: unknown): v is string => isString(v) && MONTH.test(v);
const isDate = (v: unknown): v is string => isString(v) && DATE.test(v);

export function isExperience(v: unknown): v is Experience {
   return (
      isRecord(v) &&
      isString(v.id) &&
      oneOf(EXPERIENCE_KINDS)(v.kind) &&
      isString(v.title) &&
      isString(v.organization) &&
      isMonth(v.started_on) &&
      (v.ended_on === null || isMonth(v.ended_on)) &&
      isString(v.summary) &&
      (v.status === "active" || v.status === "archived") &&
      isVersion(v.version)
   );
}

/** Also enforces BV2-I1/I2 on read: a confirmed claim has `confirmed_at`, any other status has none. */
export function isClaim(v: unknown): v is Claim {
   return (
      isRecord(v) &&
      isString(v.id) &&
      isString(v.experience_id) &&
      oneOf(CLAIM_KINDS)(v.kind) &&
      isString(v.text) &&
      oneOf(CLAIM_STATUSES)(v.status) &&
      oneOf(PROVENANCES)(v.provenance) &&
      oneOf(SENSITIVITIES)(v.sensitivity) &&
      isNullableString(v.confirmed_at) &&
      (v.status === "confirmed") === (v.confirmed_at !== null) &&
      isVersion(v.version) &&
      (v.source_excerpt === undefined || isNullableString(v.source_excerpt))
   );
}

const isStoryExperience = (v: unknown): v is StoryExperience => isRecord(v) && isString(v.story_id) && isString(v.experience_id);
const isStoryClaim = (v: unknown): v is StoryClaim =>
   isRecord(v) && isString(v.story_id) && isString(v.claim_id) && isVersion(v.claim_version) && typeof v.position === "number";
export function isMapping(v: unknown): v is CompetencyMapping {
   return (
      isRecord(v) &&
      isString(v.story_id) &&
      oneOf(FRAMEWORKS)(v.framework) &&
      isString(v.competency_id) &&
      (v.strength === "primary" || v.strength === "supporting") &&
      (v.origin === "user" || v.origin === "suggested") &&
      typeof v.accepted === "boolean"
   );
}
const isStoryQuestion = (v: unknown): v is StoryQuestion =>
   isRecord(v) && isString(v.story_id) && isString(v.content_id) && isString(v.question_id) && isString(v.question_snapshot);

const isReadiness = (v: unknown): v is MissionReadiness =>
   isRecord(v) &&
   isString(v.competency_id) &&
   (v.status === "covered" || v.status === "thin" || v.status === "gap") &&
   Array.isArray(v.story_ids) &&
   v.story_ids.every(isString);

export function isImportBatch(v: unknown): v is ImportBatch {
   return (
      isRecord(v) &&
      isString(v.id) &&
      oneOf(IMPORT_SOURCES)(v.source) &&
      (v.status === "processing" || v.status === "completed" || v.status === "failed") &&
      typeof v.claim_count === "number" &&
      Number.isInteger(v.claim_count) &&
      v.claim_count >= 0 &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

export function isImportCreated(v: unknown): v is ImportCreated {
   return isRecord(v) && isImportBatch(v.batch) && Array.isArray(v.claims) && v.claims.every(isClaim) && Array.isArray(v.missing) && v.missing.every(isString);
}

export function isStoryRehearsal(v: unknown): v is StoryRehearsal {
   return (
      isRecord(v) &&
      isString(v.id) &&
      isString(v.story_id) &&
      oneOf(REHEARSAL_STATUSES)(v.status) &&
      isNullableString(v.last_rehearsed_at) &&
      typeof v.rehearsal_count === "number" &&
      Number.isInteger(v.rehearsal_count) &&
      v.rehearsal_count >= 0 &&
      (v.rehearsal_count === 0) === (v.last_rehearsed_at === null) &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

export function isRecallCard(v: unknown): v is RecallCard {
   return (
      isRecord(v) &&
      isString(v.id) &&
      isString(v.story_id) &&
      isDate(v.due_on) &&
      typeof v.interval_days === "number" &&
      Number.isInteger(v.interval_days) &&
      v.interval_days >= 1 &&
      v.interval_days <= 365 &&
      typeof v.ease === "number" &&
      v.ease >= 1.3 &&
      v.ease <= 3.3 &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

function isRecallPrompt(v: unknown) {
   if (!isRecord(v) || !isString(v.text)) return false;
   if (v.kind === "story") return true;
   return v.kind === "question" && isString(v.content_id) && isString(v.question_id);
}

export function isRecallOut(v: unknown): v is RecallOut {
   return (
      isRecord(v) &&
      isRecallCard(v.card) &&
      (v.rehearsal === null || (isStoryRehearsal(v.rehearsal) && v.rehearsal.story_id === v.card.story_id)) &&
      isRecord(v.story) &&
      isString(v.story.id) &&
      isString(v.story.title) &&
      isString(v.story.framework) &&
      v.story.id === v.card.story_id &&
      Array.isArray(v.prompts) &&
      v.prompts.length > 0 &&
      v.prompts.every(isRecallPrompt)
   );
}

export function isRecallWriteOut(v: unknown): v is RecallWriteOut {
   return isRecord(v) && isRecallCard(v.card) && isStoryRehearsal(v.rehearsal);
}


export function isCheckInPreference(v: unknown): v is CheckInPreference {
   return (
      isRecord(v) &&
      isString(v.id) &&
      (v.cadence === "off" || v.cadence === "weekly") &&
      typeof v.weekday === "number" &&
      Number.isInteger(v.weekday) &&
      v.weekday >= 0 &&
      v.weekday <= 6 &&
      isNullableString(v.last_prompted_at) &&
      isNullableString(v.snoozed_until) &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

function isCheckInPrompt(v: unknown) {
   return isRecord(v) && (v.experience_id === null || isString(v.experience_id)) && isString(v.text) && v.text.length > 0;
}

export function isCheckInState(v: unknown): v is CheckInState {
   return (
      isRecord(v) &&
      (v.preference === null || isCheckInPreference(v.preference)) &&
      typeof v.due === "boolean" &&
      typeof v.active === "boolean" &&
      (v.prompt === null || isCheckInPrompt(v.prompt)) &&
      (v.active ? v.prompt !== null : v.prompt === null)
   );
}

export function isCheckInPromptWrite(v: unknown): v is CheckInPromptWrite {
   return isRecord(v) && isCheckInPreference(v.preference) && isCheckInPrompt(v.prompt);
}


export function isPromotionCriterion(v: unknown): v is PromotionCriterion {
   return (
      isRecord(v) &&
      isString(v.id) &&
      isString(v.label) &&
      isString(v.level_name) &&
      typeof v.position === "number" &&
      Number.isInteger(v.position) &&
      v.position >= 0 &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

export function isPromotionEvidenceLink(v: unknown): v is PromotionEvidenceLink {
   return isRecord(v) && isString(v.criterion_id) && isString(v.claim_id) && isString(v.created_at);
}

function isPromotionEvidence(v: unknown) {
   if (!isRecord(v)) return false;
   const claim = v.claim;
   const experience = v.experience;
   return (
      isPromotionEvidenceLink(v) &&
      isClaim(claim) &&
      isRecord(experience) &&
      isString(experience.id) &&
      isString(experience.title) &&
      isString(experience.organization)
   );
}

function isCoverageStatus(v: unknown) {
   return v === "covered" || v === "thin" || v === "gap";
}

export function isPromotionReadiness(v: unknown): v is PromotionReadiness {
   return (
      isRecord(v) &&
      Array.isArray(v.criteria) &&
      v.criteria.every(
         (row) =>
            isRecord(row) &&
            isPromotionCriterion(row.criterion) &&
            isCoverageStatus(row.status) &&
            typeof row.confirmed_evidence_count === "number" &&
            Number.isInteger(row.confirmed_evidence_count) &&
            row.confirmed_evidence_count >= 0 &&
            typeof row.non_counting_evidence_count === "number" &&
            Number.isInteger(row.non_counting_evidence_count) &&
            row.non_counting_evidence_count >= 0 &&
            Array.isArray(row.evidence) &&
            row.evidence.every(isPromotionEvidence),
      ) &&
      isRecord(v.summary) &&
      typeof v.summary.total === "number" && Number.isInteger(v.summary.total) && v.summary.total >= 0 &&
      typeof v.summary.covered === "number" && Number.isInteger(v.summary.covered) && v.summary.covered >= 0 &&
      typeof v.summary.thin === "number" && Number.isInteger(v.summary.thin) && v.summary.thin >= 0 &&
      typeof v.summary.gap === "number" && Number.isInteger(v.summary.gap) && v.summary.gap >= 0
   );
}

export function isPromotionPacket(v: unknown): v is PromotionPacket {
   return (
      isRecord(v) &&
      v.format_version === 1 &&
      isString(v.generated_at) &&
      typeof v.include_confidential === "boolean" &&
      typeof v.omitted_confidential_count === "number" &&
      Number.isInteger(v.omitted_confidential_count) &&
      v.omitted_confidential_count >= 0 &&
      typeof v.omitted_unconfirmed_count === "number" &&
      Number.isInteger(v.omitted_unconfirmed_count) &&
      v.omitted_unconfirmed_count >= 0 &&
      isString(v.markdown)
   );
}

function isProfileSuggestion(v: unknown) {
   return (
      isRecord(v) &&
      (v.kind === "summary" || v.kind === "bullet" || v.kind === "about" || v.kind === "experience") &&
      isString(v.text) &&
      v.text.length > 0 &&
      v.text.length <= 2000 &&
      Array.isArray(v.claim_ids) &&
      v.claim_ids.length > 0 &&
      v.claim_ids.length <= 20 &&
      v.claim_ids.every(isString)
   );
}

export function isProfileSuggestionResponse(v: unknown): v is ProfileSuggestionResponse {
   return (
      isRecord(v) &&
      v.action === "profile_suggestion" &&
      isRecord(v.result) &&
      Array.isArray(v.result.resume) &&
      v.result.resume.length <= 5 &&
      v.result.resume.every((item) => isProfileSuggestion(item) && (item.kind === "summary" || item.kind === "bullet")) &&
      Array.isArray(v.result.linkedin) &&
      v.result.linkedin.length <= 5 &&
      v.result.linkedin.every((item) => isProfileSuggestion(item) && (item.kind === "about" || item.kind === "experience")) &&
      Array.isArray(v.result.missing) &&
      v.result.missing.length <= 10 &&
      v.result.missing.every((item) => isString(item) && item.length <= 500)
   );
}

export function isMission(v: unknown): v is Mission {
   return (
      isRecord(v) &&
      isString(v.id) &&
      isString(v.company) &&
      isString(v.role) &&
      (v.interview_on === null || isDate(v.interview_on)) &&
      oneOf(FRAMEWORKS)(v.framework) &&
      Array.isArray(v.competency_ids) &&
      v.competency_ids.every(isString) &&
      oneOf(MISSION_STATUSES)(v.status) &&
      isVersion(v.version) &&
      Array.isArray(v.readiness) &&
      v.readiness.every(isReadiness)
   );
}

/** `GET /missions/{id}` detail. The fact/kind text is user content, so only shape is checked here. */
export function isMissionDetail(v: unknown): v is MissionDetail {
   if (!isRecord(v) || !isMission(v.mission) || !Array.isArray(v.plan) || !isRecord(v.prep_sheet)) return false;
   const sheet = v.prep_sheet;
   return (
      v.plan.every(
         (p) =>
            isRecord(p) &&
            isString(p.competency_id) &&
            (p.action === "capture_story" || p.action === "strengthen" || p.action === "review_stale") &&
            Array.isArray(p.story_ids) &&
            p.story_ids.every(isString),
      ) &&
      typeof sheet.include_confidential === "boolean" &&
      typeof sheet.redacted_count === "number" &&
      Array.isArray(sheet.competencies) &&
      sheet.competencies.every(
         (c) =>
            isRecord(c) &&
            isString(c.competency_id) &&
            (c.status === "covered" || c.status === "thin" || c.status === "gap") &&
            Array.isArray(c.stories) &&
            c.stories.every(
               (s) =>
                  isRecord(s) &&
                  isString(s.story_id) &&
                  isString(s.title) &&
                  Array.isArray(s.facts) &&
                  s.facts.every((f) => isRecord(f) && isString(f.claim_id) && isString(f.kind) && isString(f.text)),
            ),
      )
   );
}

const isPracticeTurn = (v: unknown): v is PracticeTurn =>
   isRecord(v) &&
   (v.content_id === undefined || v.content_id === null || (isString(v.content_id) && v.content_id.length > 0 && v.content_id.length <= 80)) &&
   (v.question_id === undefined || v.question_id === null || (isString(v.question_id) && v.question_id.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(v.question_id))) &&
   ((v.content_id ?? null) === null) === ((v.question_id ?? null) === null) &&
   isString(v.prompt_snapshot) &&
   v.prompt_snapshot.length > 0 &&
   v.prompt_snapshot.length <= 2000 &&
   isString(v.transcript) &&
   v.transcript.length > 0 &&
   v.transcript.length <= 10000;

const isFeedback = (v: unknown): v is string[] => Array.isArray(v) && v.length <= 10 && v.every((x) => isString(x) && x.length > 0 && x.length <= 500);

/** `PracticeSessionOut`; like every personal-data row it carries no `user_id`. */
export function isPracticeSession(v: unknown): v is PracticeSession {
   return (
      isRecord(v) &&
      isString(v.id) &&
      (v.mission_id === null || isString(v.mission_id)) &&
      (v.mode === "text" || v.mode === "voice") &&
      Array.isArray(v.turns) &&
      v.turns.length <= 10 &&
      v.turns.every(isPracticeTurn) &&
      (v.debrief === null || (isRecord(v.debrief) && isFeedback(v.debrief.strengths) && isFeedback(v.debrief.missing) && (v.debrief.turns_covered === undefined || (typeof v.debrief.turns_covered === "number" && Number.isInteger(v.debrief.turns_covered) && v.debrief.turns_covered >= 0 && v.debrief.turns_covered <= 10)))) &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
   );
}

export function isVoiceConsentStatus(v: unknown): v is VoiceConsentStatus {
   return (
      isRecord(v) &&
      v.document_id === "behavioral-voice" &&
      (v.required_version === null || isString(v.required_version)) &&
      typeof v.accepted === "boolean" &&
      (v.accepted_at === null || isString(v.accepted_at)) &&
      (v.withdrawn_at === null || isString(v.withdrawn_at)) &&
      typeof v.voice_available === "boolean"
   );
}

const isArrayOf =
   <T>(guard: (v: unknown) => v is T) =>
   (v: unknown): v is T[] =>
      Array.isArray(v) && v.every(guard);

export function isGraph(v: unknown): v is Graph {
   return (
      isRecord(v) &&
      isArrayOf(isExperience)(v.experiences) &&
      isArrayOf(isClaim)(v.claims) &&
      isArrayOf(isStory)(v.stories) &&
      isArrayOf(isStoryExperience)(v.story_experiences) &&
      isArrayOf(isStoryClaim)(v.story_claims) &&
      isArrayOf(isMapping)(v.mappings) &&
      isArrayOf(isStoryQuestion)(v.story_questions) &&
      isArrayOf(isMission)(v.missions)
   );
}

/** Graphs saved or served before company plans existed have no `missions` row collection. */
export function withLegacyMissions(v: unknown): unknown {
   return isRecord(v) && v.missions === undefined ? { ...v, missions: [] } : v;
}

const isMappingOut = (v: unknown) => isRecord(v) && isMapping({ ...v, story_id: "" });
const isQuestionOut = (v: unknown) => isRecord(v) && isStoryQuestion({ ...v, story_id: "" });
const isPins = (v: unknown): v is Record<string, number> => isRecord(v) && Object.values(v).every(isVersion);

function isGraphOutStory(v: unknown): v is GraphOutStory {
   return (
      isRecord(v) &&
      isString(v.story_id) &&
      isString(v.title) &&
      Array.isArray(v.experience_ids) &&
      v.experience_ids.every(isString) &&
      isPins(v.claim_pins) &&
      typeof v.stale === "boolean" &&
      typeof v.grounded === "boolean" &&
      Array.isArray(v.mappings) &&
      v.mappings.every(isMappingOut) &&
      Array.isArray(v.questions) &&
      v.questions.every(isQuestionOut)
   );
}

const isCoverageOut = (v: unknown): v is CoverageOut =>
   isRecord(v) &&
   oneOf(FRAMEWORKS)(v.framework) &&
   isString(v.competency_id) &&
   (v.status === "covered" || v.status === "thin" || v.status === "gap") &&
   Array.isArray(v.story_ids) &&
   v.story_ids.every(isString);

/** `GET /me/prep/graph`: every claim must sit under the experience it names. */
export function isGraphOut(v: unknown): v is GraphOut {
   return (
      isRecord(v) &&
      Array.isArray(v.experiences) &&
      v.experiences.every((e) => {
         const claims = isRecord(e) ? e.claims : undefined;
         return isExperience(e) && Array.isArray(claims) && claims.every((c) => isClaim(c) && c.experience_id === e.id);
      }) &&
      isArrayOf(isGraphOutStory)(v.stories) &&
      isArrayOf(isCoverageOut)(v.coverage) &&
      isArrayOf(isMission)(v.missions)
   );
}

export { isStory };
