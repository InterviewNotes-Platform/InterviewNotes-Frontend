/**
 * The synthetic preparation fixture: one coherent owner picture across every read, built only from the contract
 * shapes. `fixturePreparationRepository` is the screens' data source until the backend ships. The shapes here are
 * synthetic — no catalog titles, problems or learner text from the real corpus.
 */

import type { PreparationRepository } from "./repository";
import type { EvidenceSummary, GoalProgress, NextProblems, PreparationPlan, PreparationProfile, PrepProgress, RecentResource } from "./types";

const ref = (kind: "catalog_item" | "mistake" | "mock_session", id: string) => ({ kind, id, schema_version: "in.prep-resource/1" as const });

const summary = (overrides: Partial<EvidenceSummary> = {}): EvidenceSummary => ({
   state: "not_enough_evidence",
   observation_count: 0,
   positive_count: 0,
   negative_count: 0,
   unclear_count: 0,
   inputs: [],
   last_observed_at: null,
   ...overrides,
});

export const FIXTURE_PROFILE: PreparationProfile = {
   target_role: "ML platform engineering",
   interview_on: "2027-01-20",
   timezone: "Asia/Calcutta",
   daily_goal_items: 2,
   weekly_goal_items: 9,
   available_minutes_per_day: 45,
   preferred_categories: ["system_design", "coding"],
   version: 4,
};

export const FIXTURE_GOALS: GoalProgress = {
   date: "2026-12-25",
   timezone: "Asia/Calcutta",
   day: {
      goal_items: 2,
      completed_items: 1,
      breakdown: { catalog_item: 1 },
      starts_at: "2026-12-24T18:30:00Z",
      ends_at: "2026-12-25T18:30:00Z",
   },
   week: {
      goal_items: 9,
      completed_items: 5,
      breakdown: { catalog_item: 2, practice_attempt: 2, revision: 1 },
      starts_at: "2026-12-20T18:30:00Z",
      ends_at: "2026-12-27T18:30:00Z",
   },
};

const weakArchitecture = summary({
   state: "weak",
   observation_count: 3,
   positive_count: 1,
   negative_count: 2,
   inputs: [
      { kind: "final_evaluation", observation_count: 2, positive_count: 1, negative_count: 1, unclear_count: 0, self_reported: false, server_execution: "not_applicable" },
      { kind: "practice_self_review", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 0, self_reported: false, server_execution: "not_applicable" },
   ],
   last_observed_at: "2026-12-22T10:00:00Z",
});

export const FIXTURE_PROGRESS: PrepProgress = {
   schema_version: "in.prep-progress/1",
   date: "2026-12-25",
   timezone: "Asia/Calcutta",
   window: { days: 90, starts_at: "2026-09-26T00:00:00Z", ends_at: "2026-12-26T00:00:00Z" },
   activity: {
      catalog_item_completions: 14,
      completed_quiz_attempts: 0,
      submitted_practice_attempts: 5,
      completed_behavioral_sessions: 2,
      revision_completions: 3,
      external_submissions: 4,
   },
   categories: [
      {
         category: "system_design",
         evidence: summary({
            state: "weak",
            observation_count: 4,
            positive_count: 1,
            negative_count: 3,
            inputs: [{ kind: "final_evaluation", observation_count: 4, positive_count: 1, negative_count: 3, unclear_count: 0, self_reported: false, server_execution: "not_applicable" }],
            last_observed_at: "2026-12-22T10:00:00Z",
         }),
         activity: { catalog_item_completions: 8, submitted_practice_attempts: 4, completed_behavioral_sessions: 0, external_submissions: 0 },
         mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
      },
      {
         category: "ml_system_design",
         evidence: summary(),
         activity: { catalog_item_completions: 6, submitted_practice_attempts: 1, completed_behavioral_sessions: 0, external_submissions: 0 },
         mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
      },
      {
         category: "low_level_design",
         evidence: summary(),
         activity: { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, external_submissions: 0 },
         mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
      },
      {
         category: "coding",
         evidence: summary({
            state: "observed_no_weak_signal",
            observation_count: 2,
            positive_count: 2,
            inputs: [{ kind: "external_execution", observation_count: 2, positive_count: 2, negative_count: 0, unclear_count: 0, self_reported: true, server_execution: "not_executed" }],
            last_observed_at: "2026-12-21T15:00:00Z",
         }),
         activity: { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, external_submissions: 4 },
         mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
      },
      {
         category: "behavioral",
         evidence: summary(),
         activity: { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 2, external_submissions: 0 },
         mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
      },
   ],
   skill_labels: [
      { label: "architecture", ...weakArchitecture },
      {
         label: "problem_framing",
         ...summary({
            state: "observed_no_weak_signal",
            observation_count: 2,
            positive_count: 2,
            inputs: [{ kind: "final_evaluation", observation_count: 2, positive_count: 2, negative_count: 0, unclear_count: 0, self_reported: false, server_execution: "not_applicable" }],
            last_observed_at: "2026-12-19T09:00:00Z",
         }),
      },
   ],
   topic_keys: [
      {
         topic_key: "caching",
         ...summary({
            state: "weak",
            observation_count: 2,
            positive_count: 0,
            negative_count: 2,
            inputs: [
               { kind: "mistake", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 0, self_reported: true, server_execution: "not_applicable" },
               { kind: "revision_completion", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 0, self_reported: true, server_execution: "not_applicable" },
            ],
            last_observed_at: "2026-12-23T18:00:00Z",
         }),
      },
   ],
   missing_inputs: [],
};

export const FIXTURE_NEXT_PROBLEMS: NextProblems = {
   schema_version: "in.prep-next-problems/1",
   date: "2026-12-25",
   evidence_state: "evidence_based",
   items: [
      {
         rank: 1,
         resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
         title: "Synthetic fixture problem: rate limiter",
         category: "system_design",
         difficulty: "medium",
         access: "free",
         reasons: [{ code: "weak_dimension_evidence", label: "architecture" }, { code: "unattempted_in_current_track" }],
         evidence_inputs: ["final_evaluation", "practice_self_review"],
      },
      {
         rank: 2,
         resource: ref("catalog_item", "problem.synthetic-embedding-store"),
         title: "Synthetic fixture problem: embedding store",
         category: "ml_system_design",
         difficulty: "medium",
         access: "free",
         reasons: [{ code: "category_balance" }],
         evidence_inputs: [],
      },
   ],
};

export const FIXTURE_PLAN: PreparationPlan = {
   schema_version: "in.prep-plan/1",
   start_date: "2026-12-25",
   days: 1,
   timezone: "Asia/Calcutta",
   inputs: {
      target_role: "ML platform engineering",
      interview_on: "2027-01-20",
      interview_date_source: "profile",
      available_minutes_per_day: 45,
      available_minutes_source: "profile",
      technical_seniority: "senior",
      behavioral_target_level: null,
   },
   missing_inputs: ["behavioral_target_level_preference"],
   days_out: [
      {
         date: "2026-12-25",
         planned_minutes: 45,
         entries: [
            {
               action: "revise_mistake",
               resource: ref("mistake", "3f6a9b2e-0000-4000-8000-fixturemistake"),
               title: "Synthetic fixture mistake: cache invalidation ordering",
               planned_minutes: 20,
               continues: false,
               reasons: [{ code: "mistake_revision_due", mistake_id: "3f6a9b2e-0000-4000-8000-fixturemistake", due_at: "2026-12-25T09:00:00Z" }],
            },
            {
               action: "practice_problem",
               resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
               title: "Synthetic fixture problem: rate limiter",
               planned_minutes: 25,
               continues: true,
               reasons: [{ code: "weak_dimension_evidence", label: "architecture" }],
            },
         ],
      },
   ],
};

export const FIXTURE_RECENT: RecentResource[] = [
   { resource: ref("catalog_item", "lesson.synthetic-backpressure"), surface: "reader", viewed_at: "2026-12-24T16:20:00Z", label: null },
   { resource: ref("catalog_item", "problem.synthetic-rate-limiter"), surface: "reader", viewed_at: "2026-12-23T11:05:00Z", label: null },
];

/** The empty-evidence variant: exactly what a brand-new owner's reads return — every state honest. */
export const EMPTY_PROGRESS: PrepProgress = {
   ...FIXTURE_PROGRESS,
   activity: { catalog_item_completions: 0, completed_quiz_attempts: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, revision_completions: 0, external_submissions: 0 },
   categories: FIXTURE_PROGRESS.categories.map((row) => ({
      ...row,
      evidence: summary(),
      activity: { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, external_submissions: 0 },
   })),
   skill_labels: [],
   topic_keys: [],
   missing_inputs: ["profile_target_role", "profile_interview_date", "profile_available_minutes", "technical_seniority_preference", "behavioral_target_level_preference"],
};

export function fixturePreparationRepository(overrides: Partial<{ [K in keyof PreparationRepository]: Awaited<ReturnType<PreparationRepository[K]>> }> = {}): PreparationRepository {
   return {
      readProfile: async () => overrides.readProfile ?? FIXTURE_PROFILE,
      readGoalProgress: async () => overrides.readGoalProgress ?? FIXTURE_GOALS,
      readProgress: async () => overrides.readProgress ?? FIXTURE_PROGRESS,
      readNextProblems: async () => overrides.readNextProblems ?? FIXTURE_NEXT_PROBLEMS,
      readPlan: async () => overrides.readPlan ?? FIXTURE_PLAN,
      readRecentResources: async () => overrides.readRecentResources ?? FIXTURE_RECENT,
   };
}
