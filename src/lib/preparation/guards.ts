/**
 * Runtime guards for the preparation wire shapes. A body is trusted only as far as these checks; anything
 * outside the contract shape is rejected as a whole rather than partially read, matching the practice client's rule.
 */

import { FLASHCARD_KINDS, FLASHCARD_OUTCOMES, type FlashcardCardOut, type FlashcardDeck, type FlashcardDueItem, type FlashcardDueRead, type FlashcardScheduling } from "./flashcards";
import {
   EVIDENCE_INPUT_KINDS,
   MISSING_INPUTS,
   MIXED_MOCK_STATES,
   MOCK_LOOKBACK_KINDS,
   MOCK_ROUND_STATES,
   MOCK_ROUND_TYPES,
   PLAN_ACTIONS,
   PREP_CATEGORIES,
   RECOMMENDATION_REASONS,
   type CategoryProgressRow,
   type EvidenceInput,
   type EvidenceSummary,
   type GoalProgress,
   type GoalWindow,
   type NextProblems,
   type PlanEntryOut,
   type PreparationPlan,
   type ExternalProblemList,
   type MistakeList,
   type MixedMock,
   type MockInterviewContent,
   type MockInterviewList,
   type MockInterviewRoundGuidance,
   type MockLookbackLine,
   type MockLookbackLineList,
   type MockQuestionReference,
   type MockRoundState,
   type MockSession,
   type MockSessionList,
   type PreparationProfile,
   type PreparationResourceView,
   type PrepMistake,
   type PrepProgress,
   type PrepResourceRef,
   type RecentResource,
   type RecentResourceList,
   type RevisionCompletion,
   type RevisionScheduleList,
   REVISION_OUTCOMES,
   type SkillEvidenceRead,
   type SkillLabelRow,
   type TopicKeyRow,
   COMPLETION_KINDS,
   type PreparationConfidence,
   type PreparationConfidenceList,
   type PreparationDraft,
   MISTAKE_SOURCE_KINDS,
   JOURNAL_STAGES,
   JOURNAL_FORMATS,
   JOURNAL_OUTCOMES,
   JOURNAL_SENSITIVITIES,
   PLAN_KINDS,
   PLAN_STATUSES,
   type InterviewJournalEntry,
   type InterviewJournalEntryList,
   type ConversationPlan,
   type ConversationPlanList,
   MOCK_MODES,
   MOCK_STATUSES,
} from "./types";

const PLAN_EXTRA = ["due_revision_before_interview", "goal_progress_shortfall", "profile_incomplete_default", "not_enough_evidence"];
const RESOURCE_KINDS = ["catalog_item", "practice_attempt", "quiz_attempt", "external_coding_problem", "mock_session", "note", "mistake", "plan_item"];
const EVIDENCE_STATES = ["weak", "observed_no_weak_signal", "not_enough_evidence"];

const isObj = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);
const isStr = (value: unknown): value is string => typeof value === "string";
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isNullableStr = (value: unknown) => value === null || isStr(value);
const isBool = (value: unknown) => typeof value === "boolean";

export function isPrepResourceRef(value: unknown): value is PrepResourceRef {
   return isObj(value) && RESOURCE_KINDS.includes(value.kind as string) && isStr(value.id) && value.schema_version === "in.prep-resource/1";
}

export function isPreparationProfile(value: unknown): value is PreparationProfile {
   if (!isObj(value)) return false;
   return (
      isNullableStr(value.target_role) &&
      isNullableStr(value.interview_on) &&
      isNullableStr(value.timezone) &&
      (value.daily_goal_items === null || isNum(value.daily_goal_items)) &&
      (value.weekly_goal_items === null || isNum(value.weekly_goal_items)) &&
      (value.available_minutes_per_day === null || isNum(value.available_minutes_per_day)) &&
      Array.isArray(value.preferred_categories) &&
      value.preferred_categories.every((category) => typeof category === "string") &&
      isNum(value.version)
   );
}

function isGoalWindow(value: unknown): value is GoalWindow {
   if (!isObj(value)) return false;
   return (
      (value.goal_items === null || isNum(value.goal_items)) &&
      isNum(value.completed_items) &&
      isObj(value.breakdown) &&
      COMPLETION_KINDS.every((kind) => isNum(value.breakdown ? (value.breakdown as Record<string, unknown>)[kind] : undefined)) &&
      Array.isArray(value.completion_events) &&
      value.completion_events.every((event) => isObj(event) && COMPLETION_KINDS.includes(event.kind as never) && isStr(event.completed_at)) &&
      isNum(value.completion_events_total) &&
      isBool(value.completion_events_truncated) &&
      isStr(value.starts_at) &&
      isStr(value.ends_at)
   );
}

export function isGoalProgress(value: unknown): value is GoalProgress {
   return isObj(value) && isStr(value.date) && isStr(value.timezone) && isGoalWindow(value.day) && isGoalWindow(value.week);
}

function isEvidenceInput(value: unknown): value is EvidenceInput {
   if (!isObj(value)) return false;
   return (
      EVIDENCE_INPUT_KINDS.includes(value.kind as never) &&
      isNum(value.observation_count) &&
      isNum(value.positive_count) &&
      isNum(value.negative_count) &&
      isNum(value.unclear_count) &&
      isBool(value.self_reported) &&
      (value.server_execution === "not_executed" || value.server_execution === "not_applicable")
   );
}

function isEvidenceSummary(value: unknown): value is EvidenceSummary {
   if (!isObj(value)) return false;
   return (
      EVIDENCE_STATES.includes(value.state as string) &&
      isNum(value.observation_count) &&
      isNum(value.positive_count) &&
      isNum(value.negative_count) &&
      isNum(value.unclear_count) &&
      Array.isArray(value.inputs) &&
      value.inputs.every(isEvidenceInput)
   );
}

function isCategoryRow(value: unknown): value is CategoryProgressRow {
   if (!isObj(value) || !PREP_CATEGORIES.includes(value.category as never) || !isEvidenceSummary(value.evidence) || !isObj(value.activity) || !isObj(value.mock_sessions)) return false;
   const activity = value.activity;
   const mock = value.mock_sessions;
   return (
      isNum(activity.catalog_item_completions) &&
      isNum(activity.submitted_practice_attempts) &&
      isNum(activity.completed_behavioral_sessions) &&
      isNum(activity.external_submissions) &&
      isNum(mock.configured) &&
      isNum(mock.active) &&
      isNum(mock.completed) &&
      isNum(mock.abandoned)
   );
}

export function isPrepProgress(value: unknown): value is PrepProgress {
   if (!isObj(value) || value.schema_version !== "in.prep-progress/1" || !isObj(value.window) || !isObj(value.activity)) return false;
   const activity = value.activity;
   return (
      isStr(value.date) &&
      isStr(value.timezone) &&
      value.window.days === 90 &&
      isStr(value.window.starts_at) &&
      isStr(value.window.ends_at) &&
      isNum(activity.catalog_item_completions) &&
      isNum(activity.completed_quiz_attempts) &&
      isNum(activity.submitted_practice_attempts) &&
      isNum(activity.completed_behavioral_sessions) &&
      isNum(activity.revision_completions) &&
      isNum(activity.external_submissions) &&
      Array.isArray(value.categories) &&
      value.categories.every(isCategoryRow) &&
      Array.isArray(value.skill_labels) &&
      value.skill_labels.every((row): row is SkillLabelRow => isObj(row) && isStr(row.label) && isNullableStr((row as { last_observed_at?: unknown }).last_observed_at) && isEvidenceSummary(row)) &&
      Array.isArray(value.topic_keys) &&
      value.topic_keys.every((row): row is TopicKeyRow => isObj(row) && isStr(row.topic_key) && isNullableStr((row as { last_observed_at?: unknown }).last_observed_at) && isEvidenceSummary(row)) &&
      Array.isArray(value.missing_inputs) &&
      value.missing_inputs.every((input) => MISSING_INPUTS.includes(input as never))
   );
}

function isReason(value: unknown, extra: string[]): boolean {
   if (!isObj(value) || !isStr(value.code)) return false;
   const known = [...RECOMMENDATION_REASONS, ...extra] as string[];
   if (!known.includes(value.code)) return false;
   if (value.code === "weak_dimension_evidence" && (!isStr(value.label) || value.label.length === 0)) return false;
   return (
      (value.label === undefined || isStr(value.label)) &&
      (value.topic_key === undefined || isStr(value.topic_key)) &&
      (value.mistake_id === undefined || isStr(value.mistake_id)) &&
      (value.due_at === undefined || isStr(value.due_at))
   );
}

export function isNextProblems(value: unknown): value is NextProblems {
   if (!isObj(value) || value.schema_version !== "in.prep-next-problems/1") return false;
   if (value.evidence_state !== "evidence_based" && value.evidence_state !== "not_enough_evidence") return false;
   if (!isStr(value.date) || !isBool(value.has_practice_attempt) || !Array.isArray(value.items)) return false;
   return value.items.every(
      (item, index) =>
         isObj(item) &&
         item.rank === index + 1 &&
         isPrepResourceRef(item.resource) &&
         isStr(item.title) &&
         isStr(item.category) &&
         isNullableStr(item.difficulty) &&
         isStr(item.access) &&
         Array.isArray(item.reasons) &&
         item.reasons.every((reason) => isReason(reason, [])) &&
         Array.isArray(item.evidence_inputs) &&
         item.evidence_inputs.every((kind) => EVIDENCE_INPUT_KINDS.includes(kind as never))
   );
}

function isPlanEntry(value: unknown): value is PlanEntryOut {
   if (!isObj(value)) return false;
   return (
      PLAN_ACTIONS.includes(value.action as never) &&
      (value.resource === null || isPrepResourceRef(value.resource)) &&
      isNullableStr(value.title) &&
      isNum(value.planned_minutes) &&
      isBool(value.continues) &&
      Array.isArray(value.reasons) &&
      value.reasons.every((reason) => isReason(reason, PLAN_EXTRA))
   );
}

export function isPreparationPlan(value: unknown): value is PreparationPlan {
   if (!isObj(value) || value.schema_version !== "in.prep-plan/1" || !isObj(value.inputs)) return false;
   const inputs = value.inputs;
   return (
      isStr(value.start_date) &&
      isNum(value.days) &&
      isStr(value.timezone) &&
      isNullableStr(inputs.target_role) &&
      isNullableStr(inputs.interview_on) &&
      (inputs.interview_date_source === "profile" || inputs.interview_date_source === "mission" || inputs.interview_date_source === "missing") &&
      isNum(inputs.available_minutes_per_day) &&
      (inputs.available_minutes_source === "profile" || inputs.available_minutes_source === "default") &&
      isNullableStr(inputs.technical_seniority) &&
      isNullableStr(inputs.behavioral_target_level) &&
      Array.isArray(value.missing_inputs) &&
      value.missing_inputs.every((input) => MISSING_INPUTS.includes(input as never)) &&
      Array.isArray(value.days_out) &&
      value.days_out.every(
         (day) => isObj(day) && isStr(day.date) && isNum(day.planned_minutes) && Array.isArray(day.entries) && day.entries.every(isPlanEntry)
      )
   );
}

export function isRecentResource(value: unknown): value is RecentResource {
   return isObj(value) && isPrepResourceRef(value.resource) && isNullableStr(value.surface) && isStr(value.viewed_at) && isNullableStr(value.display_label);
}

export function isRecentResourceList(value: unknown): value is RecentResourceList {
   return isObj(value) && Array.isArray(value.items) && value.items.every(isRecentResource) && isNum(value.total);
}

export function isPreparationResourceView(value: unknown): value is PreparationResourceView {
   return (
      isObj(value) &&
      isPrepResourceRef(value.resource) &&
      isNullableStr(value.surface) &&
      isNullableStr(value.display_label) &&
      isStr(value.first_viewed_at) &&
      isStr(value.last_viewed_at) &&
      isNum(value.version)
   );
}

/* The guards below close the four reads the first iteration missed: mistakes, the revision schedule, external
   problems and mock sessions. Same rule as everywhere else: a wrong shape rejects the whole answer. */

export function isPrepMistake(item: unknown): item is PrepMistake {
   return (
      isObj(item) &&
      isStr(item.id) &&
      isStr(item.title) &&
      isStr(item.detail) &&
      Array.isArray(item.topic_keys) &&
      item.topic_keys.every(isStr) &&
      (item.resource === null || isPrepResourceRef(item.resource)) &&
      MISTAKE_SOURCE_KINDS.includes(item.source_kind as never) &&
      (item.status === "active" || item.status === "resolved") &&
      isNum(item.revision_step) &&
      isNullableStr(item.next_revision_due_at) &&
      isNullableStr(item.resolved_at) &&
      isStr(item.created_at) &&
      isStr(item.updated_at) &&
      isNum(item.version)
   );
}

export function isMistakeList(value: unknown): value is MistakeList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(isPrepMistake);
}

export function isPreparationConfidence(value: unknown): value is PreparationConfidence {
   return (
      isObj(value) &&
      isStr(value.id) &&
      isNullableStr(value.topic_key) &&
      (value.resource === null || isPrepResourceRef(value.resource)) &&
      isNum(value.level) &&
      value.level >= 1 &&
      value.level <= 5 &&
      isStr(value.provenance) &&
      isNullableStr(value.note) &&
      isStr(value.created_at) &&
      isStr(value.updated_at) &&
      isNum(value.version)
   );
}

export function isPreparationConfidenceList(value: unknown): value is PreparationConfidenceList {
   return isObj(value) && Array.isArray(value.items) && isNum(value.total) && value.items.every(isPreparationConfidence);
}

const isUnknownObject = (value: unknown): value is Record<string, unknown> => isObj(value);

export function isPreparationDraft(value: unknown): value is PreparationDraft {
   return (
      isObj(value) &&
      isStr(value.draft_key) &&
      isStr(value.schema_version) &&
      isUnknownObject(value.payload) &&
      (value.display_metadata === null || isUnknownObject(value.display_metadata)) &&
      (value.recovery_metadata === null || isUnknownObject(value.recovery_metadata)) &&
      isNullableStr(value.client_created_at) &&
      isNullableStr(value.client_updated_at) &&
      isStr(value.created_at) &&
      isStr(value.updated_at) &&
      isStr(value.expires_at) &&
      isNum(value.version)
   );
}

export function isRevisionCompletion(value: unknown): value is RevisionCompletion {
   return (
      isObj(value) &&
      isStr(value.id) &&
      isStr(value.mistake_id) &&
      REVISION_OUTCOMES.includes(value.outcome as never) &&
      (value.confidence === null || (isNum(value.confidence) && value.confidence >= 1 && value.confidence <= 5)) &&
      isStr(value.completed_at) &&
      isNum(value.interval_days) &&
      isStr(value.next_revision_due_at) &&
      isNum(value.mistake_version)
   );
}

export function isRevisionScheduleList(value: unknown): value is RevisionScheduleList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(
      (item) =>
         isObj(item) &&
         isStr(item.mistake_id) &&
         isStr(item.title) &&
         Array.isArray(item.topic_keys) &&
         item.topic_keys.every(isStr) &&
         (item.resource === null || isPrepResourceRef(item.resource)) &&
         isStr(item.due_at) &&
         isNum(item.interval_days) &&
         isNum(item.version)
   );
}

export function isExternalProblemList(value: unknown): value is ExternalProblemList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(
      (item) =>
         isObj(item) &&
         isStr(item.id) &&
         isStr(item.url) &&
         isNullableStr(item.title) &&
         isNullableStr(item.platform_label) &&
         Array.isArray(item.topic_keys) &&
         item.topic_keys.every(isStr) &&
         isStr(item.notes) &&
         (item.status === "active" || item.status === "solved" || item.status === "abandoned") &&
         isStr(item.created_at) &&
         isStr(item.updated_at) &&
         isNum(item.version)
   );
}

export function isMockSession(item: unknown): item is MockSession {
   if (!isObj(item)) return false;
   const link = item.link;
   const linkValid =
      link === null ||
      (isObj(link) &&
         (link.kind === "technical_practice_attempt" || link.kind === "behavioral_practice_session" || link.kind === "external_coding_problem") &&
         isStr(link.id) &&
         isStr(link.created_at) &&
         isBool(link.available));
   const difficulty = item.difficulty_input;
   return (
         isStr(item.id) &&
         PREP_CATEGORIES.includes(item.category as never) &&
         MOCK_MODES.includes(item.mode as never) &&
         isNum(item.duration_minutes) &&
         MOCK_STATUSES.includes(item.status as never) &&
         isNullableStr(item.mission_id) &&
         isNullableStr(item.mission_title) &&
         (item.resource === null || isPrepResourceRef(item.resource)) &&
         isNullableStr(item.resource_title) &&
         isNullableStr(item.ended_reason) &&
         isObj(difficulty) &&
         isStr(difficulty.source) &&
         isNullableStr(difficulty.value) &&
         linkValid &&
         isStr(item.created_at) &&
         isStr(item.updated_at) &&
         isNullableStr(item.activated_at) &&
         isNullableStr(item.completed_at) &&
         isNullableStr(item.abandoned_at) &&
         isNum(item.version)
   );
}

export function isMockSessionList(value: unknown): value is MockSessionList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total) || !Array.isArray(value.options)) return false;
   const optionsValid = value.options.every(
      (option) => isObj(option) && PREP_CATEGORIES.includes(option.category as never) && isBool(option.activatable) && Array.isArray(option.modes) && option.modes.every((mode) => MOCK_MODES.includes(mode as never))
   );
   if (!optionsValid) return false;
   return value.items.every(isMockSession);
}

function isFlashcardScheduling(value: unknown): value is FlashcardScheduling {
   if (!isObj(value)) return false;
   return isNum(value.step) && isStr(value.due_on) && isNum(value.version);
}

function isFlashcardSource(value: unknown): boolean {
   if (!isObj(value)) return false;
   return (value.section_id === null || isStr(value.section_id)) && isNum(value.paragraph_index) && isStr(value.paragraph_sha256);
}

/** `PreparationFlashcardCardOut` exactly: the deck read's card — no item id (the read is the scope), no title. */
export function isFlashcardCardOut(value: unknown): value is FlashcardCardOut {
   if (!isObj(value)) return false;
   return (
      isStr(value.card_id) &&
      FLASHCARD_KINDS.includes(value.kind as never) &&
      isStr(value.front) &&
      isStr(value.back) &&
      isFlashcardSource(value.source) &&
      (value.state === null || value.state === undefined || isFlashcardScheduling(value.state))
   );
}

/** `PreparationFlashcardDeckOut` exactly, `in.prep-flashcard-deck/1`. */
export function isFlashcardDeck(value: unknown): value is FlashcardDeck {
   if (!isObj(value)) return false;
   return (
      value.schema_version === "in.prep-flashcard-deck/1" &&
      isStr(value.item_id) &&
      isNum(value.total) &&
      isNum(value.locked_card_count) &&
      Array.isArray(value.items) &&
      value.items.every(isFlashcardCardOut)
   );
}

/** `PreparationFlashcardDueItemOut` exactly: the flat row, scheduling beside the card. */
export function isFlashcardDueItem(value: unknown): value is FlashcardDueItem {
   if (!isObj(value)) return false;
   return (
      isStr(value.item_id) &&
      isStr(value.card_id) &&
      FLASHCARD_KINDS.includes(value.kind as never) &&
      isStr(value.front) &&
      isStr(value.back) &&
      isFlashcardSource(value.source) &&
      isNum(value.step) &&
      isStr(value.due_on) &&
      isNum(value.version)
   );
}

/** `PreparationFlashcardDueListOut` exactly, `in.prep-flashcard-due/1`. */
export function isFlashcardDueRead(value: unknown): value is FlashcardDueRead {
   if (!isObj(value)) return false;
   return value.schema_version === "in.prep-flashcard-due/1" && Array.isArray(value.items) && value.items.every(isFlashcardDueItem) && isNum(value.total);
}

export function isFlashcardOutcome(value: unknown): value is (typeof FLASHCARD_OUTCOMES)[number] {
   return isStr(value) && (FLASHCARD_OUTCOMES as readonly string[]).includes(value);
}



/* B1 read 1: a wrong shape rejects the whole private read; malformed evidence never becomes a partial trend. */
const SKILL_TRANSITIONS = ["stronger", "same", "weaker", "unclear", "not_comparable"];
const SKILL_CHANGE_REASONS = ["different_problem", "rubric_version_missing", "rubric_changed", "evaluator_changed"];
const SKILL_SUPPORTS = ["not_shown", "no_help_used", "before_help", "after_help", "both", "not_known"];
const SKILL_STAGES = ["frame", "requirements", "design", "ml_reasoning", "evaluate_and_scale", "depth_and_trade_offs", "follow_ups", "object_model", "interfaces_and_contracts", "behavior_and_state", "verification"];
const SKILL_SENIORITIES = ["junior", "mid", "senior", "staff", "principal"];
const nullable = (check: (value: unknown) => boolean) => (value: unknown) => value === null || check(value);
const one = (values: string[]) => (value: unknown) => typeof value === "string" && values.includes(value);

function isSkillHelp(value: unknown): boolean {
   return (
      isObj(value) &&
      isNum(value.authored_hints) &&
      isNum(value.model_nudges) &&
      isNum(value.interviewer_replies) &&
      isNum(value.stage_checks) &&
      isNum(value.clarification_reveals) &&
      isNum(value.adaptive_followups)
   );
}

function isSkillUnitBase(value: unknown): boolean {
   return (
      isObj(value) &&
      isStr(value.dimension_id) &&
      isStr(value.display_label) &&
      nullable(one(SKILL_STAGES))(value.evidence_stage) &&
      nullable(isSkillHelp)(value.help_used) &&
      nullable(one(SKILL_TRANSITIONS))(value.change_from_previous_visible) &&
      nullable(one(SKILL_CHANGE_REASONS))(value.change_reason)
   );
}

function isSkillFinalUnit(value: unknown): boolean {
   return (
      isSkillUnitBase(value) &&
      isObj(value) &&
      one(["assessed", "ambiguous", "unassessable"])(value.status) &&
      nullable(one(["not_yet_shown", "partly_shown", "clearly_shown"]))(value.level) &&
      one(SKILL_SUPPORTS)(value.support)
   );
}

function isSkillSelfUnit(value: unknown): boolean {
   return isSkillUnitBase(value) && isObj(value) && one(["met", "partly", "not_yet"])(value.mark) && isBool(value.present);
}

function isSkillFinalFamily(value: unknown): boolean {
   return (
      isObj(value) &&
      value.source === "ai_final_evaluation" &&
      isStr(value.feedback_id) &&
      isNum(value.generation) &&
      one(["complete", "partial"])(value.completeness) &&
      isStr(value.created_at) &&
      Array.isArray(value.units) &&
      value.units.every(isSkillFinalUnit)
   );
}

function isSkillSelfFamily(value: unknown): boolean {
   return isObj(value) && value.source === "self_review" && isStr(value.updated_at) && Array.isArray(value.units) && value.units.every(isSkillSelfUnit);
}

function isSkillAttempt(value: unknown): boolean {
   return (
      isObj(value) &&
      isStr(value.attempt_id) &&
      isStr(value.content_id) &&
      nullable(isStr)(value.problem_title) &&
      nullable(isStr)(value.written_feedback_id) &&
      nullable(isStr)(value.rubric_version) &&
      one(["system_design", "ml_system_design", "low_level_design"])(value.category) &&
      one(["self", "ai"])(value.mode) &&
      one(["guided", "interview"])(value.practice_format) &&
      isStr(value.created_at) &&
      nullable(isStr)(value.submitted_at) &&
      isObj(value.evidence) &&
      nullable(isSkillFinalFamily)(value.evidence.ai_final_evaluation) &&
      nullable(isSkillSelfFamily)(value.evidence.self_review)
   );
}

export function isSkillEvidenceRead(value: unknown): value is SkillEvidenceRead {
   return (
      isObj(value) &&
      value.schema_version === "in.prep-skill-evidence/1" &&
      value.attempts_per_skill_series === 3 &&
      one(["available", "excluded"])(value.ai_evidence_state) &&
      nullable((reason) => reason === "capability_off_or_not_accepted")(value.ai_evidence_reason) &&
      Array.isArray(value.skills) &&
      value.skills.every(
         (skill) =>
            isObj(skill) &&
            isStr(skill.skill_label) &&
            one(["evidence", "no_evidence_yet"])(skill.state) &&
            Array.isArray(skill.series) &&
            skill.series.every((series) => isObj(series) && one(SKILL_SENIORITIES)(series.target_seniority) && Array.isArray(series.attempts) && series.attempts.every(isSkillAttempt))
      ) &&
      isObj(value.excluded_attempt_counts) &&
      isNum(value.excluded_attempt_counts.pinned_problem_unreadable) &&
      isNum(value.excluded_attempt_counts.no_readable_units) &&
      isNum(value.excluded_attempt_counts.outside_display_window)
   );
}

/* ------------------------------------------- journal + conversation plans */

const journalRowBase = (item: Record<string, unknown>): boolean =>
   isStr(item.id) &&
   isStr(item.title) &&
   isNullableStr(item.mission_id) &&
   isNullableStr(item.mission_title) &&
   isStr(item.created_at) &&
   isStr(item.updated_at) &&
   isNum(item.version) &&
   JOURNAL_SENSITIVITIES.includes(item.sensitivity as never);

export function isInterviewJournalEntry(item: unknown): item is InterviewJournalEntry {
   return (
      isObj(item) &&
      journalRowBase(item) &&
      JOURNAL_STAGES.includes(item.stage as never) &&
      isNullableStr(item.company) &&
      isNullableStr(item.role) &&
      isNullableStr(item.interview_on) &&
      JOURNAL_FORMATS.includes(item.format as never) &&
      JOURNAL_OUTCOMES.includes(item.outcome as never) &&
      Array.isArray(item.tags) &&
      item.tags.every(isStr) &&
      isStr(item.reflection) &&
      isStr(item.questions_recalled) &&
      isStr(item.lessons) &&
      isStr(item.next_actions)
   );
}

export function isInterviewJournalEntryList(value: unknown): value is InterviewJournalEntryList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(isInterviewJournalEntry);
}

export function isConversationPlan(item: unknown): item is ConversationPlan {
   return (
      isObj(item) &&
      journalRowBase(item) &&
      PLAN_KINDS.includes(item.kind as never) &&
      isStr(item.goal) &&
      isNullableStr(item.audience) &&
      isNullableStr(item.planned_on) &&
      isStr(item.opening) &&
      isStr(item.key_points) &&
      isStr(item.objections_responses) &&
      isStr(item.desired_commitment) &&
      isStr(item.audience_concerns) &&
      isStr(item.context) &&
      isStr(item.outcome_reflection) &&
      PLAN_STATUSES.includes(item.status as never)
   );
}

export function isConversationPlanList(value: unknown): value is ConversationPlanList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(isConversationPlan);
}

/* ===== Mock interviews (mock-rounds contract amendment) ===== */

function isMockQuestionReference(value: unknown): value is MockQuestionReference {
   if (!isObj(value)) return false;
   if (value.kind === "dsa_bank_question" || value.kind === "catalog_item") return isStr(value.id) && Object.keys(value).length === 2;
   if (value.kind === "behavioral_question") return isStr(value.content_id) && isStr(value.question_id) && Object.keys(value).length === 3;
   return false;
}

function isMockInterviewRoundGuidance(value: unknown): value is MockInterviewRoundGuidance {
   if (!isObj(value) || !MOCK_ROUND_TYPES.includes(value.round_type as never)) return false;
   if (!Array.isArray(value.time_use_steps) || !value.time_use_steps.every(isStr)) return false;
   if (!Array.isArray(value.optional_followups) || !value.optional_followups.every(isStr)) return false;
   const prompts = value.looking_back_prompts;
   if (!isObj(prompts)) return false;
   return MOCK_LOOKBACK_KINDS.every((kind) => Array.isArray(prompts[kind]) && (prompts[kind] as unknown[]).every(isStr));
}

export function isMockInterviewContent(value: unknown): value is MockInterviewContent {
   if (!isObj(value)) return false;
   if (value.schema_version !== "in.prep-mock-interview-content/1" || value.artifact_schema_version !== "in.mock-interview-round-content/1") return false;
   if (!isStr(value.artifact_content_commit)) return false;
   if (!Array.isArray(value.round_type_guidance) || !value.round_type_guidance.every(isMockInterviewRoundGuidance)) return false;
   if (!Array.isArray(value.ready_mocks)) return false;
   return value.ready_mocks.every((mock) => {
      if (!isObj(mock)) return false;
      if (!isStr(mock.id) || !isStr(mock.title) || !isStr(mock.purpose) || !isNum(mock.total_minutes)) return false;
      if (!Array.isArray(mock.rounds) || mock.rounds.length < 1 || mock.rounds.length > 8) return false;
      return mock.rounds.every(
         (round) =>
            isObj(round) &&
            MOCK_ROUND_TYPES.includes(round.round_type as never) &&
            isNum(round.minutes) &&
            (round.question_reference === null || isMockQuestionReference(round.question_reference))
      );
   });
}

function isMockRoundState(value: unknown): value is MockRoundState {
   return MOCK_ROUND_STATES.includes(value as never);
}

export function isMixedMock(value: unknown): value is MixedMock {
   if (!isObj(value)) return false;
   if (!isStr(value.id) || !MIXED_MOCK_STATES.includes(value.state as never)) return false;
   if (!(value.title === null || isStr(value.title))) return false;
   if (!(value.current_position === null || isNum(value.current_position))) return false;
   if (!Array.isArray(value.rounds)) return false;
   const roundsValid = value.rounds.every(
      (round) =>
         isObj(round) &&
         isNum(round.position) &&
         isStr(round.mock_session_id) &&
         PREP_CATEGORIES.includes(round.category as never) &&
         isNum(round.duration_minutes) &&
         isMockRoundState(round.state) &&
         isBool(round.available) &&
         (round.skipped_at === null || isStr(round.skipped_at))
   );
   if (!roundsValid) return false;
   const timing = value.timing;
   if (
      !isObj(timing) ||
      !isNum(timing.planned_duration_minutes) ||
      !(timing.started_at === null || isStr(timing.started_at)) ||
      !(timing.expires_at === null || isStr(timing.expires_at)) ||
      !(timing.remaining_ms === null || isNum(timing.remaining_ms)) ||
      !isBool(timing.expired)
   )
      return false;
   return isStr(value.created_at) && isStr(value.updated_at) && (value.abandoned_at === null || isStr(value.abandoned_at)) && isNum(value.version);
}

export function isMockInterviewList(value: unknown): value is MockInterviewList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total) || !Array.isArray(value.options)) return false;
   const optionsValid = value.options.every(
      (option) => isObj(option) && PREP_CATEGORIES.includes(option.category as never) && isBool(option.activatable) && Array.isArray(option.modes) && option.modes.every((mode) => MOCK_MODES.includes(mode as never))
   );
   if (!optionsValid) return false;
   return value.items.every((item) => {
      if (!isObj(item)) return false;
      if (item.kind !== "mixed" && item.kind !== "single") return false;
      if (!isStr(item.id) || !MIXED_MOCK_STATES.includes(item.state as never) || !isBool(item.ended_early)) return false;
      if (!(item.title === null || isStr(item.title))) return false;
      if (!isStr(item.created_at) || !isStr(item.updated_at)) return false;
      if (!Array.isArray(item.rounds) || item.rounds.length < 1) return false;
      return item.rounds.every(
         (round) => isObj(round) && isNum(round.position) && PREP_CATEGORIES.includes(round.category as never) && isMockRoundState(round.state) && isNum(round.duration_minutes)
      );
   });
}

export function isMockLookbackLine(value: unknown): value is MockLookbackLine {
   if (!isObj(value)) return false;
   return (
      isStr(value.id) &&
      isStr(value.mock_session_id) &&
      (value.mixed_mock_id === null || isStr(value.mixed_mock_id)) &&
      (value.round_position === null || isNum(value.round_position)) &&
      MOCK_LOOKBACK_KINDS.includes(value.kind as never) &&
      isStr(value.text) &&
      isBool(value.ticked) &&
      isStr(value.created_at) &&
      isStr(value.updated_at) &&
      isNum(value.version)
   );
}

export function isMockLookbackLineList(value: unknown): value is MockLookbackLineList {
   if (!isObj(value) || !Array.isArray(value.items) || !isNum(value.total)) return false;
   return value.items.every(isMockLookbackLine);
}

/* ===== mock round stopped drawings (§12) ===== */

const isGraphV1Shape = (value: unknown): boolean =>
   isObj(value) && value.schema === "in.arch-graph/1" && Array.isArray(value.nodes) && Array.isArray(value.edges) && Array.isArray(value.boundaries) && [value.nodes, value.edges, value.boundaries].every((list) => (list as unknown[]).every(isObj));

export function isMockRoundDrawingRead(value: unknown): value is import("./types").MockRoundDrawingRead {
   if (!isObj(value)) return false;
   return (
      isStr(value.attempt_id) &&
      isStr(value.captured_at) &&
      value.capture_reason === "mock_round_end" &&
      isGraphV1Shape(value.graph) &&
      (value.layout === null || isObj(value.layout)) &&
      Array.isArray(value.tombstones) &&
      isStr(value.graph_hash) &&
      isStr(value.topology_hash)
   );
}

export function isMockRoundDrawingContinueResult(value: unknown): value is import("./types").MockRoundDrawingContinueResult {
   if (!isObj(value)) return false;
   return isStr(value.copied_from_attempt_id) && isObj(value.attempt) && isStr(value.attempt.id);
}
