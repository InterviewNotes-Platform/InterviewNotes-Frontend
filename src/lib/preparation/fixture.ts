/**
 * The synthetic preparation fixture: one coherent owner picture across every read, built only from the contract
 * shapes. `fixturePreparationRepository` is the screens' data source until the backend ships. The shapes here are
 * synthetic — no catalog titles, problems or learner text from the real corpus.
 */

import type { PreparationRepository } from "./repository";
import type { EvidenceSummary, ExternalCodingProblem, ExternalProblemList, GoalProgress, MistakeList, MockSession, MockSessionList, NextProblems, PreparationPlan, PreparationProfile, PrepMistake, PrepProgress, RecentResource, RevisionScheduleEntry } from "./types";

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


export const FIXTURE_MISTAKES: PrepMistake[] = [
   {
      mistake_id: "3f6a9b2e-0000-4000-8000-fixturemistake",
      title: "Synthetic fixture mistake: cache invalidation ordering",
      detail: "Synthetic fixture detail text describing the ordering mistake and what the correct ordering is.",
      topic_keys: ["caching", "invalidation"],
      resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
      source_kind: "practice_attempt",
      status: "active",
      next_revision_due_at: "2026-12-25T09:00:00Z",
      revision_count: 2,
      created_at: "2026-12-10T08:00:00Z",
      updated_at: "2026-12-22T08:00:00Z",
      version: 3,
   },
   {
      mistake_id: "3f6a9b2e-0001-4000-8000-fixturemistake",
      title: "Synthetic fixture mistake: backpressure propagation",
      detail: "Synthetic fixture detail text describing the missing backpressure propagation in the pipeline design.",
      topic_keys: ["backpressure"],
      resource: null,
      source_kind: "manual",
      status: "active",
      next_revision_due_at: "2026-12-28T09:00:00Z",
      revision_count: 0,
      created_at: "2026-12-21T08:00:00Z",
      updated_at: "2026-12-21T08:00:00Z",
      version: 1,
   },
   {
      mistake_id: "3f6a9b2e-0002-4000-8000-fixturemistake",
      title: "Synthetic fixture mistake: index-only scan assumption",
      detail: "Synthetic fixture detail text describing the wrong assumption about covering indexes.",
      topic_keys: ["databases", "indexing"],
      resource: null,
      source_kind: "final_evaluation",
      status: "resolved",
      next_revision_due_at: null,
      revision_count: 4,
      created_at: "2026-11-15T08:00:00Z",
      updated_at: "2026-12-18T08:00:00Z",
      version: 6,
   },
];

export const FIXTURE_MISTAKE_LIST: MistakeList = { items: FIXTURE_MISTAKES, total: FIXTURE_MISTAKES.length };

export const FIXTURE_REVISION_SCHEDULE: RevisionScheduleEntry[] = [
   { mistake_id: "3f6a9b2e-0000-4000-8000-fixturemistake", title: FIXTURE_MISTAKES[0].title, due_at: "2026-12-25T09:00:00Z", interval_days: 7, overdue: false },
   { mistake_id: "3f6a9b2e-0001-4000-8000-fixturemistake", title: FIXTURE_MISTAKES[1].title, due_at: "2026-12-28T09:00:00Z", interval_days: 1, overdue: false },
];


export const FIXTURE_EXTERNAL_PROBLEMS: ExternalCodingProblem[] = [
   {
      problem_id: "ext-fixture-0001",
      url: "https://example.invalid/synthetic-two-sum-variant",
      title: "Synthetic fixture external problem: two-sum variant",
      platform_label: "Synthetic platform",
      topic_keys: ["arrays", "hashing"],
      notes: null,
      status: "done",
      submission_count: 2,
      assisted_submission_count: 0,
      latest_result: "passed",
      created_at: "2026-12-15T08:00:00Z",
      updated_at: "2026-12-20T08:00:00Z",
      version: 3,
   },
   {
      problem_id: "ext-fixture-0002",
      url: "https://example.invalid/synthetic-lru-cache",
      title: "Synthetic fixture external problem: LRU cache",
      platform_label: "Synthetic platform",
      topic_keys: ["design", "hashing"],
      notes: "Synthetic fixture note: revisit the eviction ordering.",
      status: "active",
      submission_count: 1,
      assisted_submission_count: 1,
      latest_result: "partial",
      created_at: "2026-12-18T08:00:00Z",
      updated_at: "2026-12-23T08:00:00Z",
      version: 2,
   },
   {
      problem_id: "ext-fixture-0003",
      url: "https://example.invalid/synthetic-graph-clone",
      title: null,
      platform_label: null,
      topic_keys: ["graphs"],
      notes: null,
      status: "active",
      submission_count: 0,
      assisted_submission_count: 0,
      latest_result: null,
      created_at: "2026-12-24T08:00:00Z",
      updated_at: "2026-12-24T08:00:00Z",
      version: 1,
   },
];

export const FIXTURE_EXTERNAL_LIST: ExternalProblemList = { items: FIXTURE_EXTERNAL_PROBLEMS, total: FIXTURE_EXTERNAL_PROBLEMS.length };


export const FIXTURE_MOCK_SESSIONS: MockSession[] = [
   {
      mock_id: "mock-fixture-0001",
      category: "system_design",
      mode: "text",
      duration_minutes: 45,
      status: "configured",
      activatable: true,
      mission: null,
      resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
      link: null,
      created_at: "2026-12-24T08:00:00Z",
      updated_at: "2026-12-24T08:00:00Z",
      version: 1,
   },
   {
      mock_id: "mock-fixture-0002",
      category: "behavioral",
      mode: "text",
      duration_minutes: 30,
      status: "completed",
      activatable: true,
      mission: null,
      resource: null,
      link: { kind: "behavioral_session", id: "bhv-fixture-0001", available: true },
      created_at: "2026-12-20T08:00:00Z",
      updated_at: "2026-12-21T09:00:00Z",
      version: 3,
   },
   {
      mock_id: "mock-fixture-0003",
      category: "low_level_design",
      mode: "text",
      duration_minutes: 60,
      status: "configured",
      activatable: false,
      mission: null,
      resource: null,
      link: null,
      created_at: "2026-12-22T08:00:00Z",
      updated_at: "2026-12-22T08:00:00Z",
      version: 1,
   },
];

export const FIXTURE_MOCK_LIST: MockSessionList = { items: FIXTURE_MOCK_SESSIONS, total: FIXTURE_MOCK_SESSIONS.length };

/** The empty variant: a brand-new owner's mock list. */
export const EMPTY_MOCK_LIST: MockSessionList = { items: [], total: 0 };

/** The empty-tracker variant: a brand-new owner's list. */
export const EMPTY_EXTERNAL_LIST: ExternalProblemList = { items: [], total: 0 };

/** The empty-notebook variant: a brand-new owner's list and schedule. */
export const EMPTY_MISTAKE_LIST: MistakeList = { items: [], total: 0 };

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
      listMistakes: async (options) => {
         const items = FIXTURE_MISTAKES.filter((row) => !options?.status || row.status === options.status);
         return overrides.listMistakes ?? { items, total: items.length };
      },
      readRevisionSchedule: async () => overrides.readRevisionSchedule ?? FIXTURE_REVISION_SCHEDULE,
      listExternalProblems: async () => overrides.listExternalProblems ?? FIXTURE_EXTERNAL_LIST,
      listMockSessions: async () => overrides.listMockSessions ?? FIXTURE_MOCK_LIST,
   };
}
