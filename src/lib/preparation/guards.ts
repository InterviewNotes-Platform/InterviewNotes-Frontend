/**
 * Runtime guards for the preparation wire shapes. A body is trusted only as far as these checks; anything
 * outside the contract shape is rejected as a whole rather than partially read, matching the practice client's rule.
 */

import {
   EVIDENCE_INPUT_KINDS,
   MISSING_INPUTS,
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
   type PreparationProfile,
   type PrepProgress,
   type PrepResourceRef,
   type RecentResource,
   type SkillLabelRow,
   type TopicKeyRow,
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
      isStr(value.timezone) &&
      isNum(value.daily_goal_items) &&
      isNum(value.weekly_goal_items) &&
      (value.available_minutes_per_day === null || isNum(value.available_minutes_per_day)) &&
      Array.isArray(value.preferred_categories) &&
      value.preferred_categories.every((category) => PREP_CATEGORIES.includes(category as never)) &&
      isNum(value.version)
   );
}

function isGoalWindow(value: unknown): value is GoalWindow {
   if (!isObj(value)) return false;
   return (
      isNum(value.goal_items) &&
      isNum(value.completed_items) &&
      isObj(value.breakdown) &&
      Object.values(value.breakdown).every(isNum) &&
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
      value.inputs.every(isEvidenceInput) &&
      isNullableStr(value.last_observed_at)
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
      value.skill_labels.every((row): row is SkillLabelRow => isObj(row) && isStr(row.label) && isEvidenceSummary(row)) &&
      Array.isArray(value.topic_keys) &&
      value.topic_keys.every((row): row is TopicKeyRow => isObj(row) && isStr(row.topic_key) && isEvidenceSummary(row)) &&
      Array.isArray(value.missing_inputs) &&
      value.missing_inputs.every((input) => MISSING_INPUTS.includes(input as never))
   );
}

function isReason(value: unknown, extra: string[]): boolean {
   if (!isObj(value) || !isStr(value.code)) return false;
   const known = [...RECOMMENDATION_REASONS, ...extra] as string[];
   if (!known.includes(value.code)) return false;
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
   if (!isStr(value.date) || !Array.isArray(value.items)) return false;
   return value.items.every(
      (item) =>
         isObj(item) &&
         isNum(item.rank) &&
         isPrepResourceRef(item.resource) &&
         isStr(item.title) &&
         (item.category === "system_design" || item.category === "ml_system_design") &&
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
   return isObj(value) && isPrepResourceRef(value.resource) && isNullableStr(value.surface) && isStr(value.viewed_at) && isNullableStr(value.label);
}
