import { isRecord, isStory } from "@/lib/prep/guards";

import {
   CLAIM_KINDS,
   CLAIM_STATUSES,
   EXPERIENCE_KINDS,
   FRAMEWORKS,
   PROVENANCES,
   SENSITIVITIES,
   type Claim,
   type CompetencyMapping,
   type DeleteAllResult,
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
const isMonth = (v: unknown): v is string => isString(v) && MONTH.test(v);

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
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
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
      isNullableString(v.source_excerpt) &&
      isNullableString(v.confirmed_at) &&
      (v.status === "confirmed") === (v.confirmed_at !== null) &&
      isNullableString(v.ai_usage_event_id) &&
      isVersion(v.version) &&
      isString(v.created_at) &&
      isString(v.updated_at)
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
      isArrayOf(isStoryQuestion)(v.story_questions)
   );
}

export function isMappingList(v: unknown): v is CompetencyMapping[] {
   return isArrayOf(isMapping)(v);
}

export function isDeleteAllResult(v: unknown): v is DeleteAllResult {
   return isRecord(v) && isRecord(v.deleted) && Object.values(v.deleted).every((n) => typeof n === "number" || typeof n === "boolean");
}

export { isStory };
