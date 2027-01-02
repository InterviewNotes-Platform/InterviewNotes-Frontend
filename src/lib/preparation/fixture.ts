/**
 * The synthetic preparation fixture: one JSON answer per read, shaped exactly as the backend's contract responses
 * (the shape the backend tests of the derived-reads slice assert), for an active learner and for a new one.
 * The fixture may only be used by tests and the harness — never by a page or a component — so a wrong shape fails
 * in the tests, not in the browser. Everything here is synthetic: no catalog titles, problems or learner text
 * from the real corpus.
 */

import { flashcardDueOn, flashcardIntervalDays, nextFlashcardStep, type FlashcardCardOut, type FlashcardDeck, type FlashcardDueItem, type FlashcardScheduling } from "./flashcards";
import { PreparationReadError } from "./real-client";
import type { PreparationRepository } from "./repository";
import type { ConversationPlan, EvidenceSummary, InterviewJournalEntry, ExternalProblemList, GoalProgress, MistakeList, MixedMock, MockInterviewContent, MockInterviewSummary, MockLookbackKind, MockLookbackLine, MockRoundState, MockSession, MockSessionList, NextProblems, PreparationConfidence, PreparationDraft, PreparationPlan, PreparationProfile, PreparationResourceView, PrepMistake, PrepProgress, RecentResourceList, RevisionCompletion, RevisionScheduleList, RevisionOutcome, SkillEvidenceAttempt, SkillEvidenceRead, SkillEvidenceSkill } from "./types";

const ref = (kind: "catalog_item" | "mistake" | "mock_session", id: string) => ({ kind, id, schema_version: "in.prep-resource/1" as const });

const summary = (overrides: Partial<EvidenceSummary> = {}): EvidenceSummary => ({
   state: "not_enough_evidence",
   observation_count: 0,
   positive_count: 0,
   negative_count: 0,
   unclear_count: 0,
   inputs: [],
   ...overrides,
});

const BREAKDOWN_ZERO = { catalog_item_completion: 0, quiz_attempt: 0, practice_attempt: 0, mistake_revision: 0, external_solution: 0, mock_session: 0 };

/* ------------------------------------------------------------------ active learner */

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
      breakdown: { ...BREAKDOWN_ZERO, catalog_item_completion: 1 },
      completion_events: [{ kind: "catalog_item_completion", completed_at: "2026-12-25T08:15:00Z" }],
      completion_events_total: 1,
      completion_events_truncated: false,
      starts_at: "2026-12-24T18:30:00Z",
      ends_at: "2026-12-25T18:30:00Z",
   },
   week: {
      goal_items: 9,
      completed_items: 5,
      breakdown: { ...BREAKDOWN_ZERO, catalog_item_completion: 2, practice_attempt: 2, mistake_revision: 1 },
      completion_events: [
         { kind: "catalog_item_completion", completed_at: "2026-12-22T08:15:00Z" },
         { kind: "practice_attempt", completed_at: "2026-12-23T09:20:00Z" },
         { kind: "practice_attempt", completed_at: "2026-12-24T16:40:00Z" },
         { kind: "mistake_revision", completed_at: "2026-12-25T07:30:00Z" },
         { kind: "catalog_item_completion", completed_at: "2026-12-25T08:15:00Z" },
      ],
      completion_events_total: 5,
      completion_events_truncated: false,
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
      { label: "architecture", ...weakArchitecture, last_observed_at: "2026-12-22T10:00:00Z" },
      {
         label: "problem_framing",
         ...summary({
            state: "observed_no_weak_signal",
            observation_count: 2,
            positive_count: 2,
            inputs: [{ kind: "final_evaluation", observation_count: 2, positive_count: 2, negative_count: 0, unclear_count: 0, self_reported: false, server_execution: "not_applicable" }],
         }),
         last_observed_at: "2026-12-19T09:00:00Z",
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
         }),
         last_observed_at: "2026-12-23T18:00:00Z",
      },
   ],
   missing_inputs: [],
};

export const FIXTURE_NEXT_PROBLEMS: NextProblems = {
   schema_version: "in.prep-next-problems/1",
   date: "2026-12-25",
   evidence_state: "evidence_based",
   has_practice_attempt: true,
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
         resource: ref("catalog_item", "problem.synthetic-notification-fanout"),
         title: "Synthetic fixture problem: notification fanout",
         category: "system_design",
         difficulty: "medium",
         access: "free",
         reasons: [{ code: "category_balance" }],
         evidence_inputs: [],
      },
      {
         rank: 3,
         resource: ref("catalog_item", "problem.synthetic-ml-feature-store"),
         title: "Synthetic fixture problem: feature store",
         category: "ml_system_design",
         difficulty: "hard",
         access: "premium",
         reasons: [{ code: "interview_date_proximity" }],
         evidence_inputs: [],
      },
      {
         rank: 4,
         resource: ref("catalog_item", "problem.synthetic-lru-cache"),
         title: "Synthetic fixture problem: LRU cache",
         // The backend's own low-level-design flag lets next-problems return this category (integrator review 8104847773).
         category: "low_level_design",
         difficulty: "medium",
         access: "free",
         reasons: [{ code: "unattempted_in_current_track" }],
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
               resource: ref("mistake", "5f9a0a2e-0000-4000-8000-000000000001"),
               title: "Synthetic fixture mistake: cache invalidation",
               planned_minutes: 10,
               continues: false,
               reasons: [{ code: "mistake_revision_due", due_at: "2026-12-25T09:00:00Z" }],
            },
            {
               action: "practice_problem",
               resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
               title: "Synthetic fixture problem: rate limiter",
               planned_minutes: 35,
               continues: true,
               reasons: [{ code: "weak_dimension_evidence", label: "architecture" }],
            },
         ],
      },
   ],
};

export const FIXTURE_RECENT: RecentResourceList = {
   total: 2,
   items: [
      { resource: ref("catalog_item", "problem.synthetic-rate-limiter"), surface: "reader", display_label: "Synthetic fixture problem: rate limiter", viewed_at: "2026-12-24T19:00:00Z" },
      { resource: ref("catalog_item", "lesson.synthetic-caching-intro"), surface: "reader", display_label: null, viewed_at: "2026-12-23T08:30:00Z" },
   ],
};

export const FIXTURE_MISTAKES: PrepMistake[] = [
   {
      id: "5f9a0a2e-0000-4000-8000-000000000001",
      title: "Synthetic fixture mistake: cache invalidation",
      detail: "Synthetic detail text: invalidated by key instead of by versioned namespace.",
      topic_keys: ["caching"],
      resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
      source_kind: "practice_attempt",
      status: "active",
      revision_step: 1,
      next_revision_due_at: "2026-12-25T09:00:00Z",
      resolved_at: null,
      created_at: "2026-12-10T10:00:00Z",
      updated_at: "2026-12-22T10:00:00Z",
      version: 3,
   },
   {
      id: "5f9a0a2e-0000-4000-8000-000000000002",
      title: "Synthetic fixture mistake: backpressure",
      detail: "Synthetic detail text: no backpressure in the fanout design.",
      topic_keys: ["scaling", "latency"],
      resource: null,
      source_kind: "manual",
      status: "active",
      revision_step: 0,
      next_revision_due_at: "2026-12-28T09:00:00Z",
      resolved_at: null,
      created_at: "2026-12-18T10:00:00Z",
      updated_at: "2026-12-18T10:00:00Z",
      version: 1,
   },
   {
      id: "5f9a0a2e-0000-4000-8000-000000000003",
      title: "Synthetic fixture mistake: index choice",
      detail: "Synthetic detail text: missing composite index in the retrieval design.",
      topic_keys: ["databases"],
      resource: null,
      source_kind: "other",
      status: "resolved",
      revision_step: 4,
      next_revision_due_at: null,
      resolved_at: "2026-12-20T10:00:00Z",
      created_at: "2026-11-30T10:00:00Z",
      updated_at: "2026-12-20T10:00:00Z",
      version: 6,
   },
];

export const FIXTURE_MISTAKE_LIST: MistakeList = { items: FIXTURE_MISTAKES, total: FIXTURE_MISTAKES.length };

export const FIXTURE_REVISION_SCHEDULE: RevisionScheduleList = {
   total: 2,
   items: [
      {
         mistake_id: "5f9a0a2e-0000-4000-8000-000000000001",
         title: "Synthetic fixture mistake: cache invalidation",
         topic_keys: ["caching"],
         resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
         due_at: "2026-12-25T09:00:00Z",
         interval_days: 3,
         version: 3,
      },
      {
         mistake_id: "5f9a0a2e-0000-4000-8000-000000000002",
         title: "Synthetic fixture mistake: backpressure",
         topic_keys: ["scaling", "latency"],
         resource: null,
         due_at: "2026-12-28T09:00:00Z",
         interval_days: 1,
         version: 1,
      },
   ],
};

export const FIXTURE_EXTERNAL_LIST: ExternalProblemList = {
   total: 2,
   items: [
      {
         id: "6a1b0c3d-0000-4000-8000-000000000001",
         url: "https://example.invalid/problems/synthetic-lru",
         title: "Synthetic fixture external problem: LRU cache",
         platform_label: "Synthetic platform",
         topic_keys: ["caching", "data-structures"],
         notes: "",
         status: "solved",
         created_at: "2026-12-15T10:00:00Z",
         updated_at: "2026-12-21T10:00:00Z",
         version: 2,
      },
      {
         id: "6a1b0c3d-0000-4000-8000-000000000002",
         url: "https://example.invalid/problems/synthetic-rate-limiter",
         title: null,
         platform_label: "Synthetic platform",
         topic_keys: ["distributed-systems"],
         notes: "",
         status: "active",
         created_at: "2026-12-20T10:00:00Z",
         updated_at: "2026-12-20T10:00:00Z",
         version: 1,
      },
   ],
};

export const FIXTURE_MOCK_LIST: MockSessionList = {
   total: 3,
   options: [
      { category: "system_design", activatable: true, modes: ["text"] },
      { category: "ml_system_design", activatable: true, modes: ["text"] },
      { category: "low_level_design", activatable: false, modes: [] },
      { category: "coding", activatable: false, modes: [] },
      { category: "behavioral", activatable: true, modes: ["text"] },
   ],
   items: [
      {
         id: "7c2d0e4f-0000-4000-8000-000000000001",
         category: "system_design",
         mode: "text",
         duration_minutes: 45,
         status: "completed",
         mission_id: null,
         mission_title: null,
         resource: ref("catalog_item", "problem.synthetic-rate-limiter"),
         resource_title: "Synthetic fixture problem: rate limiter",
         ended_reason: "completed",
         difficulty_input: { source: "preference", value: "senior" },
         link: { kind: "technical_practice_attempt", id: "synthetic-attempt-1", created_at: "2026-12-21T11:00:00Z", available: true },
         created_at: "2026-12-21T10:30:00Z",
         updated_at: "2026-12-21T12:00:00Z",
         activated_at: "2026-12-21T11:00:00Z",
         completed_at: "2026-12-21T12:00:00Z",
         abandoned_at: null,
         version: 3,
      },
      {
         id: "7c2d0e4f-0000-4000-8000-000000000002",
         category: "behavioral",
         mode: "text",
         duration_minutes: 30,
         status: "configured",
         mission_id: null,
         mission_title: null,
         resource: null,
         resource_title: null,
         ended_reason: null,
         difficulty_input: { source: "default", value: null },
         link: null,
         created_at: "2026-12-24T10:00:00Z",
         updated_at: "2026-12-24T10:00:00Z",
         activated_at: null,
         completed_at: null,
         abandoned_at: null,
         version: 1,
      },
      {
         id: "7c2d0e4f-0000-4000-8000-000000000003",
         category: "coding",
         mode: "text",
         duration_minutes: 30,
         status: "configured",
         mission_id: null,
         mission_title: null,
         resource: null,
         resource_title: null,
         ended_reason: null,
         difficulty_input: { source: "default", value: null },
         link: null,
         created_at: "2026-12-24T10:00:00Z",
         updated_at: "2026-12-24T10:00:00Z",
         activated_at: null,
         completed_at: null,
         abandoned_at: null,
         version: 1,
      },
   ],
};

export const EMPTY_MOCK_LIST: MockSessionList = {
   items: [],
   total: 0,
   options: FIXTURE_MOCK_LIST.options,
};

export const EMPTY_EXTERNAL_LIST: ExternalProblemList = { items: [], total: 0 };

/* ------------------------------------------------------------------ new learner */

/** The same reads as the backend answers them for a learner who has done nothing yet. */
/**
 * The new learner's progress: every category unknown, every input missing — unknown is never a failure of the
 * person. Exported because several tests need exactly this answer.
 */
export const EMPTY_PROGRESS: PrepProgress = {
   schema_version: "in.prep-progress/1",
   date: "2026-12-25",
   timezone: "UTC",
   window: { days: 90, starts_at: "2026-09-26T00:00:00Z", ends_at: "2026-12-26T00:00:00Z" },
   activity: { catalog_item_completions: 0, completed_quiz_attempts: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, revision_completions: 0, external_submissions: 0 },
   categories: (["system_design", "ml_system_design", "low_level_design", "coding", "behavioral"] as const).map((category) => ({
      category,
      evidence: summary(),
      activity: { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, external_submissions: 0 },
      mock_sessions: { configured: 0, active: 0, completed: 0, abandoned: 0 },
   })),
   skill_labels: [],
   topic_keys: [],
   missing_inputs: ["profile_target_role", "profile_interview_date", "profile_available_minutes", "technical_seniority_preference", "behavioral_target_level_preference"],
};

export const NEW_LEARNER = {
   profile: {
      target_role: null,
      interview_on: null,
      timezone: null,
      daily_goal_items: null,
      weekly_goal_items: null,
      available_minutes_per_day: null,
      preferred_categories: [],
      version: 0,
   } satisfies PreparationProfile,
   goals: {
      date: "2026-12-25",
      timezone: "UTC",
      day: { goal_items: null, completed_items: 0, breakdown: { ...BREAKDOWN_ZERO }, completion_events: [], completion_events_total: 0, completion_events_truncated: false, starts_at: "2026-12-24T00:00:00Z", ends_at: "2026-12-25T00:00:00Z" },
      week: { goal_items: null, completed_items: 0, breakdown: { ...BREAKDOWN_ZERO }, completion_events: [], completion_events_total: 0, completion_events_truncated: false, starts_at: "2026-12-21T00:00:00Z", ends_at: "2026-12-28T00:00:00Z" },
   } satisfies GoalProgress,
   recent: { items: [], total: 0 } satisfies RecentResourceList,
   mistakes: { items: [], total: 0 } satisfies MistakeList,
   revisionSchedule: { items: [], total: 0 } satisfies RevisionScheduleList,
   externalProblems: EMPTY_EXTERNAL_LIST,
   mockSessions: { items: [], total: 0, options: FIXTURE_MOCK_LIST.options } satisfies MockSessionList,
   progress: EMPTY_PROGRESS,
   nextProblems: { schema_version: "in.prep-next-problems/1", date: "2026-12-25", evidence_state: "not_enough_evidence", has_practice_attempt: false, items: [] } satisfies NextProblems,
   plan: {
      schema_version: "in.prep-plan/1",
      start_date: "2026-12-25",
      days: 1,
      timezone: "UTC",
      inputs: {
         target_role: null,
         interview_on: null,
         interview_date_source: "missing",
         available_minutes_per_day: 45,
         available_minutes_source: "default",
         technical_seniority: null,
         behavioral_target_level: null,
      },
      missing_inputs: ["profile_target_role", "profile_interview_date", "profile_available_minutes", "technical_seniority_preference", "behavioral_target_level_preference"],
      days_out: [{ date: "2026-12-25", planned_minutes: 0, entries: [] }],
   } satisfies PreparationPlan,
};


/* ------------------------------------------------------------------ B1 skill evidence */

const skillEvidenceHelp = { authored_hints: 1, model_nudges: 1, interviewer_replies: 1, stage_checks: 1, clarification_reveals: 0, adaptive_followups: 0 };

function skillEvidenceAttempt(overrides: Partial<SkillEvidenceAttempt>) {
   return {
      attempt_id: "11111111-1111-4111-8111-111111111111",
      content_id: "problem.synthetic-library-loan",
      problem_title: "Synthetic fixture problem: library loan service",
      written_feedback_id: "44444444-4444-4444-8444-444444444444",
      rubric_version: "synthetic-rubric-1",
      category: "system_design" as const,
      mode: "ai" as const,
      practice_format: "guided" as const,
      created_at: "2026-12-20T09:00:00Z",
      submitted_at: "2026-12-21T09:20:00Z",
      evidence: { ai_final_evaluation: null, self_review: null },
      ...overrides,
   };
}

const SKILL_LABELS = [
   "problem_framing",
   "estimation_and_scale",
   "architecture",
   "data_and_storage",
   "ml_formulation",
   "evaluation_and_metrics",
   "reliability_and_operations",
   "trade_off_reasoning",
   "communication_and_structure",
   "object_modeling",
   "interface_design",
   "algorithmic_reasoning",
   "correctness_reasoning",
   "verification_reasoning",
   "implementation_quality",
] as const;

export const FIXTURE_SKILL_EVIDENCE: SkillEvidenceRead = {
   schema_version: "in.prep-skill-evidence/1",
   attempts_per_skill_series: 3,
   ai_evidence_state: "available",
   ai_evidence_reason: null,
   skills: SKILL_LABELS.map((label): SkillEvidenceSkill => {
      if (label === "architecture") {
         return {
            skill_label: label,
            state: "evidence",
            series: [
               {
                  target_seniority: "senior",
                  attempts: [
                     skillEvidenceAttempt({
                        attempt_id: "11111111-1111-4111-8111-111111111111",
                        submitted_at: "2026-12-21T09:20:00Z",
                        evidence: {
                           ai_final_evaluation: {
                              source: "ai_final_evaluation",
                              feedback_id: "44444444-4444-4444-8444-444444444444",
                              generation: 1,
                              completeness: "complete",
                              created_at: "2026-12-21T09:25:00Z",
                              units: [
                                 {
                                    dimension_id: "rubric-architecture",
                                    display_label: "Splitting the system",
                                    evidence_stage: "design",
                                    status: "assessed",
                                    level: "partly_shown",
                                    support: "both",
                                    help_used: skillEvidenceHelp,
                                    change_from_previous_visible: "same",
                                    change_reason: null,
                                 },
                              ],
                           },
                           self_review: {
                              source: "self_review",
                              updated_at: "2026-12-21T10:00:00Z",
                              units: [
                                 {
                                    dimension_id: "rubric-architecture",
                                    display_label: "Splitting the system",
                                    evidence_stage: "design",
                                    mark: "partly",
                                    present: true,
                                    help_used: skillEvidenceHelp,
                                    change_from_previous_visible: "same",
                                    change_reason: null,
                                 },
                              ],
                           },
                        },
                     }),
                     skillEvidenceAttempt({
                        attempt_id: "22222222-2222-4222-8222-222222222222",
                        created_at: "2026-12-08T09:00:00Z",
                        submitted_at: "2026-12-09T09:20:00Z",
                        evidence: {
                           ai_final_evaluation: {
                              source: "ai_final_evaluation",
                              feedback_id: "55555555-5555-4555-8555-555555555555",
                              generation: 1,
                              completeness: "complete",
                              created_at: "2026-12-09T09:25:00Z",
                              units: [
                                 {
                                    dimension_id: "rubric-architecture",
                                    display_label: "Splitting the system",
                                    evidence_stage: "design",
                                    status: "assessed",
                                    level: "not_yet_shown",
                                    support: "before_help",
                                    help_used: skillEvidenceHelp,
                                    change_from_previous_visible: null,
                                    change_reason: null,
                                 },
                              ],
                           },
                           self_review: {
                              source: "self_review",
                              updated_at: "2026-12-09T10:00:00Z",
                              units: [
                                 {
                                    dimension_id: "rubric-architecture",
                                    display_label: "Splitting the system",
                                    evidence_stage: "design",
                                    mark: "partly",
                                    present: true,
                                    help_used: null,
                                    change_from_previous_visible: null,
                                    change_reason: null,
                                 },
                              ],
                           },
                        },
                     }),
                  ],
               },
            ],
         };
      }
      if (label === "problem_framing") {
         return {
            skill_label: label,
            state: "evidence",
            series: [
               {
                  target_seniority: "senior",
                  attempts: [
                     skillEvidenceAttempt({
                        evidence: {
                           ai_final_evaluation: null,
                           self_review: {
                              source: "self_review",
                              updated_at: "2026-12-21T10:00:00Z",
                              units: [
                                 {
                                    dimension_id: "rubric-framing",
                                    display_label: "Scoping the ask",
                                    evidence_stage: "frame",
                                    mark: "met",
                                    present: true,
                                    help_used: null,
                                    change_from_previous_visible: null,
                                    change_reason: null,
                                 },
                              ],
                           },
                        },
                     }),
                  ],
               },
            ],
         };
      }
      return { skill_label: label, state: "no_evidence_yet", series: [] };
   }),
   excluded_attempt_counts: { pinned_problem_unreadable: 0, no_readable_units: 0, outside_display_window: 0 },
};

/* ------------------------------------------------------------------ mock interviews (synthetic) */

/** The fixture's synthetic written guidance: invented wording for an invented rehearsal, never the reviewed
    content — the public repository carries no approved guidance text. The five presets mirror the contract's
    five-preset shape with synthetic identities so screens can be built against the serving contract. */
export const FIXTURE_MOCK_INTERVIEW_CONTENT: MockInterviewContent = {
   schema_version: "in.prep-mock-interview-content/1",
   artifact_schema_version: "in.mock-interview-round-content/1",
   artifact_content_commit: "synthetic-fixture-commit",
   round_type_guidance: [
      {
         round_type: "dsa_coding",
         time_use_steps: [
            "Synthetic step: say what the synthetic input and output are before anything else.",
            "Synthetic step: name one simple correct way first, then one faster way.",
            "Synthetic step: test with one ordinary case and one edge case.",
         ],
         optional_followups: ["Synthetic follow-up: which assumption would you test first if it could be wrong?"],
         looking_back_prompts: {
            went_well: ["Synthetic prompt: which check caught a real mistake?"],
            to_fix: ["Synthetic prompt: which edge case stayed untested?"],
            try_next_time: ["Synthetic prompt: where will you reserve testing time next time?"],
         },
      },
      {
         round_type: "system_design",
         time_use_steps: ["Synthetic step: agree what the synthetic service must do before drawing.", "Synthetic step: draw the main path first."],
         optional_followups: ["Synthetic follow-up: which synthetic part would you reconsider first, and why?"],
         looking_back_prompts: {
            went_well: ["Synthetic prompt: which decision did you defend well?"],
            to_fix: ["Synthetic prompt: which decision would you revisit first?"],
            try_next_time: ["Synthetic prompt: what will you say aloud earlier next time?"],
         },
      },
      {
         round_type: "low_level_design",
         time_use_steps: ["Synthetic step: name the synthetic objects and who owns what."],
         optional_followups: ["Synthetic follow-up: which responsibility sits in the wrong place?"],
         looking_back_prompts: {
            went_well: ["Synthetic prompt: where was ownership clearest?"],
            to_fix: ["Synthetic prompt: which responsibility drifted?"],
            try_next_time: ["Synthetic prompt: what will you name first next time?"],
         },
      },
      {
         round_type: "behavioral",
         time_use_steps: ["Synthetic step: pick one synthetic story and say the situation in one breath."],
         optional_followups: [],
         looking_back_prompts: {
            went_well: ["Synthetic prompt: where was the outcome clearest?"],
            to_fix: ["Synthetic prompt: where did the story lose its thread?"],
            try_next_time: ["Synthetic prompt: what will you prepare before the next round?"],
         },
      },
   ],
   ready_mocks: [
      {
         id: "synthetic-focused-coding",
         title: "Synthetic focused coding rehearsal",
         purpose: "Synthetic purpose: one coding round.",
         total_minutes: 45,
         rounds: [{ round_type: "dsa_coding", minutes: 45, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-005" } }],
      },
      {
         id: "synthetic-dedicated-design",
         title: "Synthetic dedicated system design rehearsal",
         purpose: "Synthetic purpose: one design round.",
         total_minutes: 60,
         rounds: [{ round_type: "system_design", minutes: 60, question_reference: { kind: "catalog_item", id: "problem.synthetic-rate-limiter" } }],
      },
      {
         id: "synthetic-object-and-service",
         title: "Synthetic object and service design",
         purpose: "Synthetic purpose: objects, then a service.",
         total_minutes: 105,
         rounds: [
            { round_type: "low_level_design", minutes: 45, question_reference: { kind: "catalog_item", id: "problem.synthetic-library-loan" } },
            { round_type: "system_design", minutes: 60, question_reference: { kind: "catalog_item", id: "problem.synthetic-rate-limiter" } },
         ],
      },
      {
         id: "synthetic-coding-objects-story",
         title: "Synthetic coding, objects and a story",
         purpose: "Synthetic purpose: code, objects, then one story.",
         total_minutes: 105,
         rounds: [
            { round_type: "dsa_coding", minutes: 45, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-017" } },
            { round_type: "low_level_design", minutes: 45, question_reference: { kind: "catalog_item", id: "problem.synthetic-library-loan" } },
            { round_type: "behavioral", minutes: 15, question_reference: null },
         ],
      },
      {
         id: "synthetic-full-mixed",
         title: "Synthetic full mixed rehearsal",
         purpose: "Synthetic purpose: one of everything.",
         total_minutes: 165,
         rounds: [
            { round_type: "dsa_coding", minutes: 45, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-052" } },
            { round_type: "low_level_design", minutes: 45, question_reference: { kind: "catalog_item", id: "problem.synthetic-library-loan" } },
            { round_type: "system_design", minutes: 60, question_reference: { kind: "catalog_item", id: "problem.synthetic-rate-limiter" } },
            { round_type: "behavioral", minutes: 15, question_reference: null },
         ],
      },
   ],
};

/** One parent row as the fixture stores it: the detail-read fields plus the per-round activation fact the
    wire derives states from. */
type FixtureMixedMock = {
   id: string;
   title: string | null;
   created_at: string;
   updated_at: string;
   started_at: string | null;
   abandoned_at: string | null;
   version: number;
   rounds: Array<{
      position: number;
      mock_session_id: string;
      category: MockSession["category"];
      duration_minutes: number;
      activated_at: string | null;
      completed_at: string | null;
      abandoned_at: string | null;
      skipped_at: string | null;
   }>;
};

function roundStateOf(parent: FixtureMixedMock, round: FixtureMixedMock["rounds"][number]): MockRoundState {
   if (round.completed_at) return "completed";
   if (round.skipped_at) return "skipped";
   if (round.abandoned_at) return "abandoned";
   if (round.activated_at) return "active";
   if (parent.abandoned_at) return "unstarted";
   return "pending";
}

function mixedMockOut(parent: FixtureMixedMock): MixedMock {
   const ended = parent.abandoned_at !== null;
   const rounds = parent.rounds.map((round) => ({
      position: round.position,
      mock_session_id: round.mock_session_id,
      category: round.category,
      duration_minutes: round.duration_minutes,
      state: roundStateOf(parent, round),
      available: true,
      skipped_at: round.skipped_at,
   }));
   const terminal = (state: MockRoundState) => state === "completed" || state === "abandoned" || state === "skipped" || state === "unstarted";
   const state: MixedMock["state"] = ended ? "abandoned" : rounds.every((round) => terminal(round.state)) ? "completed" : parent.started_at ? "active" : "configured";
   const planned = parent.rounds.reduce((sum, round) => sum + round.duration_minutes, 0);
   const active = rounds.find((round) => round.state === "active");
   return {
      id: parent.id,
      title: parent.title,
      state,
      current_position: active?.position ?? null,
      rounds,
      timing: {
         planned_duration_minutes: planned,
         started_at: parent.started_at,
         expires_at: null,
         remaining_ms: null,
         expired: false,
      },
      created_at: parent.created_at,
      updated_at: parent.updated_at,
      abandoned_at: parent.abandoned_at,
      version: parent.version,
   };
}

let fixtureMockSequence = 100;
function fixtureMockId(): string {
   fixtureMockSequence += 1;
   return `7c2d0e4f-0000-4000-8000-${String(fixtureMockSequence).padStart(12, "0")}`;
}

/* ------------------------------------------------------------------ repository */


/**
 * The fixture-backed repository, for tests and the harness only. `persona` picks the learner picture; the active
 * learner is the default because most tests exercise populated screens.
 */
export function fixturePreparationRepository(persona: "active" | "new" = "active"): PreparationRepository {
   const isNew = persona === "new";
   // In-memory owner scheduling rows for the fixture flashcards: one map per repository, so tests never leak
   // a review into each other. The fixture seeds one due row for the active learner so the due read has content.
   const rows: Record<string, FixtureRow> = isNew
      ? {}
      : { "synthetic-seed/synthetic-queue-part": { item_id: "synthetic-seed", card_id: "synthetic-queue-part", step: 2, due_on: "2026-12-24", version: 1 } };
   const profile = { ...(isNew ? NEW_LEARNER.profile : FIXTURE_PROFILE) };
   const baseGoals = isNew ? NEW_LEARNER.goals : FIXTURE_GOALS;
   const goals = {
      ...baseGoals,
      day: { ...baseGoals.day, breakdown: { ...baseGoals.day.breakdown }, completion_events: baseGoals.day.completion_events.map((event) => ({ ...event })) },
      week: { ...baseGoals.week, breakdown: { ...baseGoals.week.breakdown }, completion_events: baseGoals.week.completion_events.map((event) => ({ ...event })) },
   };
   const mistakeRows: PrepMistake[] = (isNew ? NEW_LEARNER.mistakes.items : FIXTURE_MISTAKES).map((mistake) => ({ ...mistake, topic_keys: [...mistake.topic_keys] }));
   const mixedMockRows: FixtureMixedMock[] = [];
   const lookbackRows: MockLookbackLine[] = [];
   // Mock-session state is mutable in the fixture because the round lifecycle writes to it; one copy per
   // repository, so tests never leak a completion into each other.
   const mockSessionRows: MockSession[] = (isNew ? [] : FIXTURE_MOCK_LIST.items).map((item) => ({ ...item, link: item.link ? { ...item.link } : null, difficulty_input: { ...item.difficulty_input } }));
   const confidenceRows: PreparationConfidence[] = [];
   /* Latest-visit rows recorded through the seam, keyed by kind+id exactly like the server: a repeated view
      refreshes the one row, and the recent read merges them newest-first with the base list. */
   const viewRows = new Map<string, PreparationResourceView>();
   let viewClock = 0;
   const journalRows: InterviewJournalEntry[] = isNew
      ? []
      : [
           {
              id: "7c3d1a00-0000-4000-8000-000000000001",
              title: "System design, sample company",
              stage: "system_design",
              company: "Sample company",
              role: null,
              mission_id: null,
              mission_title: null,
              interview_on: "2026-12-29",
              format: "remote_video",
              outcome: "pending",
              sensitivity: "normal",
              tags: [],
              reflection: "Synthetic reflection text.",
              questions_recalled: "Synthetic question one.",
              lessons: "Synthetic lesson.",
              next_actions: "",
              created_at: "2026-12-29T10:00:00Z",
              updated_at: "2026-12-29T10:00:00Z",
              version: 1,
           },
        ];
   const planRows: ConversationPlan[] = isNew
      ? []
      : [
           {
              id: "7c3d1a00-0000-4000-8000-000000000002",
              title: "A conversation that is coming up",
              kind: "manager_update",
              goal: "Synthetic goal for the conversation.",
              audience: "Hiring manager",
              mission_id: null,
              mission_title: null,
              planned_on: "2027-01-04",
              opening: "",
              key_points: "Synthetic key points.",
              objections_responses: "",
              desired_commitment: "",
              audience_concerns: "",
              context: "",
              outcome_reflection: "",
              status: "preparing",
              sensitivity: "normal",
              created_at: "2026-12-28T10:00:00Z",
              updated_at: "2026-12-28T10:00:00Z",
              version: 1,
           },
        ];
   const draftRows = new Map<string, PreparationDraft>();
   let draftClock = 0;
   let writeCounter = 0;
   const dueAfter = (iso: string, days: number) => new Date(Date.parse(iso) + days * 86_400_000).toISOString().replace(".000Z", "Z");
   const scheduleItems = () => ({
      items: mistakeRows
         .filter((mistake) => mistake.status === "active" && mistake.next_revision_due_at !== null)
         .map((mistake) => ({
            mistake_id: mistake.id,
            title: mistake.title,
            topic_keys: [...mistake.topic_keys],
            resource: mistake.resource,
            due_at: mistake.next_revision_due_at as string,
            interval_days: [1, 3, 7, 14, 30][mistake.revision_step] ?? 30,
            version: mistake.version,
         }))
         .sort((a, b) => (a.due_at === b.due_at ? a.mistake_id.localeCompare(b.mistake_id) : a.due_at < b.due_at ? -1 : 1)),
      total: 0,
   });
   const readSchedule = () => {
      const list = scheduleItems();
      return { ...list, total: list.items.length };
   };
   const removeMatchingDraft = (draftKey: string, sourceVersion: number | undefined) => {
      if (sourceVersion !== undefined && draftRows.get(draftKey)?.version === sourceVersion) draftRows.delete(draftKey);
   };
   return {
      readProfile: async () => ({ ...profile, preferred_categories: [...profile.preferred_categories] }),
      updateProfile: async (patch) => {
         if (patch.version !== profile.version) throw new Error("version_conflict");
         if ("daily_goal_items" in patch) {
            profile.daily_goal_items = patch.daily_goal_items ?? null;
            goals.day.goal_items = profile.daily_goal_items;
         }
         if ("weekly_goal_items" in patch) {
            profile.weekly_goal_items = patch.weekly_goal_items ?? null;
            goals.week.goal_items = profile.weekly_goal_items;
         }
         if ("timezone" in patch && patch.timezone !== undefined) {
            profile.timezone = patch.timezone;
            goals.timezone = patch.timezone;
         }
         profile.version += 1;
         return { ...profile, preferred_categories: [...profile.preferred_categories] };
      },
      readGoalProgress: async () => goals,
      readProgress: async () => (isNew ? NEW_LEARNER.progress : FIXTURE_PROGRESS),
      readSkillEvidence: async () => (isNew ? { ...FIXTURE_SKILL_EVIDENCE, ai_evidence_state: "excluded" as const, ai_evidence_reason: "capability_off_or_not_accepted" as const, skills: FIXTURE_SKILL_EVIDENCE.skills.map((skill) => ({ ...skill, state: "no_evidence_yet" as const, series: [] })) } : FIXTURE_SKILL_EVIDENCE),
      readNextProblems: async (options) => {
         const source = isNew ? NEW_LEARNER.nextProblems : FIXTURE_NEXT_PROBLEMS;
         return { ...source, items: typeof options?.limit === "number" ? source.items.slice(0, options.limit) : source.items };
      },
      readPlan: async () => (isNew ? NEW_LEARNER.plan : FIXTURE_PLAN),
      readRecentResources: async () => {
         const base = isNew ? NEW_LEARNER.recent : FIXTURE_RECENT;
         const merged = new Map<string, RecentResourceList["items"][number]>();
         for (const item of base.items) merged.set(`${item.resource.kind}:${item.resource.id}`, { ...item, resource: { ...item.resource } });
         for (const row of viewRows.values()) {
            merged.set(`${row.resource.kind}:${row.resource.id}`, { resource: { ...row.resource }, surface: row.surface, display_label: row.display_label, viewed_at: row.last_viewed_at });
         }
         const items = [...merged.values()].sort((a, b) => b.viewed_at.localeCompare(a.viewed_at));
         return { items, total: items.length };
      },
      recordResourceView: async (input) => {
         const key = `${input.resource.kind}:${input.resource.id}`;
         viewClock += 1;
         const stamp = `2026-12-25T12:${String(viewClock % 60).padStart(2, "0")}:00Z`;
         const existing = viewRows.get(key);
         const row: PreparationResourceView = {
            resource: { ...input.resource },
            surface: input.surface ?? null,
            display_label: input.display_label ?? null,
            first_viewed_at: existing?.first_viewed_at ?? stamp,
            last_viewed_at: stamp,
            version: (existing?.version ?? 0) + 1,
         };
         viewRows.set(key, row);
         return { ...row, resource: { ...row.resource } };
      },
      listMistakes: async (options) => {
         const filtered = options?.status ? mistakeRows.filter((mistake) => mistake.status === options.status) : mistakeRows;
         const start = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         const items = filtered.slice(start, start + limit).map((mistake) => ({ ...mistake, topic_keys: [...mistake.topic_keys] }));
         return { items, total: filtered.length };
      },
      readMistake: async (mistakeId) => {
         const mistake = mistakeRows.find((row) => row.id === mistakeId);
         if (!mistake) throw new Error("not_found");
         return { ...mistake, topic_keys: [...mistake.topic_keys] };
      },
      createMistake: async (input) => {
         writeCounter += 1;
         const id = `5f9a0a2e-0000-4000-8000-${String(writeCounter + 100).padStart(12, "0")}`;
         const active = input.status !== "resolved";
         const mistake: PrepMistake = {
            id,
            title: input.title,
            detail: input.detail ?? "",
            topic_keys: [...(input.topic_keys ?? [])],
            resource: input.resource ?? null,
            source_kind: input.source_kind ?? "manual",
            status: active ? "active" : "resolved",
            revision_step: 0,
            next_revision_due_at: active ? "2026-12-26T10:00:00Z" : null,
            resolved_at: active ? null : "2026-12-25T10:00:00Z",
            created_at: "2026-12-25T10:00:00Z",
            updated_at: "2026-12-25T10:00:00Z",
            version: 1,
         };
         mistakeRows.unshift(mistake);
         removeMatchingDraft("mistake:new", input.source_draft_version);
         return { ...mistake, topic_keys: [...mistake.topic_keys] };
      },
      patchMistake: async (mistakeId, patch) => {
         const mistake = mistakeRows.find((row) => row.id === mistakeId);
         if (!mistake || mistake.version !== patch.version) throw new Error("version_conflict");
         if (patch.title !== undefined) mistake.title = patch.title;
         if (patch.detail !== undefined) mistake.detail = patch.detail;
         if (patch.topic_keys !== undefined) mistake.topic_keys = [...patch.topic_keys];
         if (patch.resource !== undefined) mistake.resource = patch.resource;
         if (patch.source_kind !== undefined) mistake.source_kind = patch.source_kind;
         if (patch.status !== undefined && patch.status !== mistake.status) {
            mistake.status = patch.status;
            if (patch.status === "resolved") {
               mistake.next_revision_due_at = null;
               mistake.resolved_at = "2026-12-25T11:00:00Z";
            } else {
               mistake.revision_step = 0;
               mistake.next_revision_due_at = "2026-12-26T11:00:00Z";
               mistake.resolved_at = null;
            }
         }
         mistake.version += 1;
         mistake.updated_at = "2026-12-25T11:00:00Z";
         removeMatchingDraft(`mistake:${mistakeId}`, patch.source_draft_version);
         return { ...mistake, topic_keys: [...mistake.topic_keys] };
      },
      deleteMistake: async (mistakeId, version) => {
         const index = mistakeRows.findIndex((row) => row.id === mistakeId);
         if (index < 0 || mistakeRows[index].version !== version) throw new Error("version_conflict");
         mistakeRows.splice(index, 1);
      },
      listConfidence: async (options) => {
         const filtered = confidenceRows.filter((row) => {
            if (options?.topicKey !== undefined) return row.topic_key === options.topicKey.trim().toLowerCase();
            if (options?.resourceKind !== undefined && options?.resourceId !== undefined) return row.resource?.kind === options.resourceKind && row.resource.id === options.resourceId;
            return true;
         });
         const start = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         return { items: filtered.slice(start, start + limit).map((row) => ({ ...row, resource: row.resource ? { ...row.resource } : null })), total: filtered.length };
      },
      createConfidence: async (input) => {
         const duplicate = confidenceRows.some((row) => (input.topic_key !== undefined ? row.topic_key === input.topic_key.trim().toLowerCase() : row.resource !== null && input.resource !== undefined && row.resource.kind === input.resource.kind && row.resource.id === input.resource.id));
         if (duplicate) throw new Error("confidence_target_exists");
         writeCounter += 1;
         const row: PreparationConfidence = {
            id: `6a1b2c3d-0000-4000-8000-${String(writeCounter + 100).padStart(12, "0")}`,
            topic_key: input.topic_key?.trim().toLowerCase() ?? null,
            resource: input.resource ? { ...input.resource } : null,
            level: input.level,
            provenance: input.provenance ?? "manual",
            note: input.note ?? null,
            created_at: "2026-12-25T10:00:00Z",
            updated_at: "2026-12-25T10:00:00Z",
            version: 1,
         };
         confidenceRows.push(row);
         return { ...row, resource: row.resource ? { ...row.resource } : null };
      },
      patchConfidence: async (confidenceId, patch) => {
         const row = confidenceRows.find((item) => item.id === confidenceId);
         if (!row || row.version !== patch.version) throw new Error("version_conflict");
         if (patch.level !== undefined) row.level = patch.level;
         if (patch.note !== undefined) row.note = patch.note;
         row.version += 1;
         row.updated_at = "2026-12-25T11:00:00Z";
         return { ...row, resource: row.resource ? { ...row.resource } : null };
      },
      listJournalEntries: async (options) => {
         const filtered = journalRows.filter((row) => (options?.stage !== undefined ? row.stage === options.stage : true) && (options?.outcome !== undefined ? row.outcome === options.outcome : true));
         const start = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         return { items: filtered.slice(start, start + limit).map((row) => ({ ...row, tags: [...row.tags] })), total: filtered.length };
      },
      readJournalEntry: async (entryId) => {
         const row = journalRows.find((item) => item.id === entryId);
         if (!row) throw new PreparationReadError("read failed: 404", { code: "not_found", status: 404 });
         return { ...row, tags: [...row.tags] };
      },
      createJournalEntry: async (input) => {
         writeCounter += 1;
         const row: InterviewJournalEntry = {
            id: `7c3d1a00-0000-4000-8000-${String(writeCounter + 200).padStart(12, "0")}`,
            title: input.title,
            stage: input.stage,
            company: input.company ?? null,
            role: input.role ?? null,
            interview_on: input.interview_on ?? null,
            format: input.format ?? "unknown",
            outcome: input.outcome ?? "unknown",
            sensitivity: input.sensitivity ?? "normal",
            tags: [...(input.tags ?? [])],
            reflection: input.reflection ?? "",
            questions_recalled: input.questions_recalled ?? "",
            lessons: input.lessons ?? "",
            next_actions: input.next_actions ?? "",
            mission_id: input.mission_id ?? null,
            mission_title: null,
            created_at: "2026-12-25T10:00:00Z",
            updated_at: "2026-12-25T10:00:00Z",
            version: 1,
         };
         journalRows.unshift(row);
         removeMatchingDraft("interview-journal:new", input.source_draft_version);
         return { ...row, tags: [...row.tags] };
      },
      patchJournalEntry: async (entryId, patch) => {
         const row = journalRows.find((item) => item.id === entryId);
         if (!row || row.version !== patch.version) throw new PreparationReadError("write failed: 409", { conflict: true, code: "version_conflict", status: 409 });
         if (patch.title !== undefined) row.title = patch.title;
         if (patch.stage !== undefined) row.stage = patch.stage;
         if (patch.company !== undefined) row.company = patch.company;
         if (patch.role !== undefined) row.role = patch.role;
         if (patch.interview_on !== undefined) row.interview_on = patch.interview_on;
         if (patch.format !== undefined) row.format = patch.format;
         if (patch.outcome !== undefined) row.outcome = patch.outcome;
         if (patch.sensitivity !== undefined) row.sensitivity = patch.sensitivity;
         if (patch.tags !== undefined) row.tags = [...patch.tags];
         if (patch.reflection !== undefined) row.reflection = patch.reflection;
         if (patch.questions_recalled !== undefined) row.questions_recalled = patch.questions_recalled;
         if (patch.lessons !== undefined) row.lessons = patch.lessons;
         if (patch.next_actions !== undefined) row.next_actions = patch.next_actions;
         if (patch.mission_id !== undefined) row.mission_id = patch.mission_id;
         row.version += 1;
         row.updated_at = "2026-12-25T11:00:00Z";
         removeMatchingDraft(`interview-journal:${entryId}`, patch.source_draft_version);
         return { ...row, tags: [...row.tags] };
      },
      deleteJournalEntry: async (entryId, version) => {
         const index = journalRows.findIndex((item) => item.id === entryId);
         if (index < 0 || journalRows[index].version !== version) throw new PreparationReadError("delete failed: 409", { conflict: true, code: "version_conflict", status: 409 });
         journalRows.splice(index, 1);
      },
      listConversationPlans: async (options) => {
         const filtered = planRows.filter((row) => (options?.status !== undefined ? row.status === options.status : true));
         const start = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         return { items: filtered.slice(start, start + limit).map((row) => ({ ...row })), total: filtered.length };
      },
      readConversationPlan: async (planId) => {
         const row = planRows.find((item) => item.id === planId);
         if (!row) throw new PreparationReadError("read failed: 404", { code: "not_found", status: 404 });
         return { ...row };
      },
      createConversationPlan: async (input) => {
         writeCounter += 1;
         const row: ConversationPlan = {
            id: `7c3d1a00-0000-4000-8000-${String(writeCounter + 300).padStart(12, "0")}`,
            title: input.title,
            kind: input.kind,
            goal: input.goal,
            audience: input.audience ?? null,
            mission_id: input.mission_id ?? null,
            mission_title: null,
            planned_on: input.planned_on ?? null,
            opening: input.opening ?? "",
            key_points: input.key_points ?? "",
            objections_responses: input.objections_responses ?? "",
            desired_commitment: input.desired_commitment ?? "",
            audience_concerns: input.audience_concerns ?? "",
            context: input.context ?? "",
            outcome_reflection: input.outcome_reflection ?? "",
            status: input.status ?? "preparing",
            sensitivity: input.sensitivity ?? "normal",
            created_at: "2026-12-25T10:00:00Z",
            updated_at: "2026-12-25T10:00:00Z",
            version: 1,
         };
         planRows.unshift(row);
         removeMatchingDraft("conversation-plan:new", input.source_draft_version);
         return { ...row };
      },
      patchConversationPlan: async (planId, patch) => {
         const row = planRows.find((item) => item.id === planId);
         if (!row || row.version !== patch.version) throw new PreparationReadError("write failed: 409", { conflict: true, code: "version_conflict", status: 409 });
         if (patch.title !== undefined) row.title = patch.title;
         if (patch.kind !== undefined) row.kind = patch.kind;
         if (patch.goal !== undefined) row.goal = patch.goal;
         if (patch.audience !== undefined) row.audience = patch.audience;
         if (patch.planned_on !== undefined) row.planned_on = patch.planned_on;
         if (patch.opening !== undefined) row.opening = patch.opening;
         if (patch.key_points !== undefined) row.key_points = patch.key_points;
         if (patch.objections_responses !== undefined) row.objections_responses = patch.objections_responses;
         if (patch.desired_commitment !== undefined) row.desired_commitment = patch.desired_commitment;
         if (patch.audience_concerns !== undefined) row.audience_concerns = patch.audience_concerns;
         if (patch.context !== undefined) row.context = patch.context;
         if (patch.outcome_reflection !== undefined) row.outcome_reflection = patch.outcome_reflection;
         if (patch.status !== undefined) row.status = patch.status;
         if (patch.sensitivity !== undefined) row.sensitivity = patch.sensitivity;
         if (patch.mission_id !== undefined) row.mission_id = patch.mission_id;
         row.version += 1;
         row.updated_at = "2026-12-25T11:00:00Z";
         removeMatchingDraft(`conversation-plan:${planId}`, patch.source_draft_version);
         return { ...row };
      },
      deleteConversationPlan: async (planId, version) => {
         const index = planRows.findIndex((item) => item.id === planId);
         if (index < 0 || planRows[index].version !== version) throw new PreparationReadError("delete failed: 409", { conflict: true, code: "version_conflict", status: 409 });
         planRows.splice(index, 1);
      },
      readDraft: async (draftKey) => {
         const row = draftRows.get(draftKey);
         if (!row) throw new PreparationReadError("read failed: 404", { code: "not_found", status: 404 });
         return { ...row, payload: { ...row.payload } };
      },
      putDraft: async (draftKey, input) => {
         const existing = draftRows.get(draftKey);
         if ((existing?.version ?? 0) !== input.version) {
            if (existing) throw new PreparationReadError("write failed: 409", { conflict: true, code: "version_conflict", status: 409 });
            throw new PreparationReadError("write failed: 404", { code: "not_found", status: 404 });
         }
         draftClock += 1;
         const now = "2026-12-25T10:00:00Z";
         const row: PreparationDraft = {
            draft_key: draftKey,
            schema_version: input.schema_version,
            payload: { ...input.payload },
            display_metadata: input.display_metadata ?? null,
            recovery_metadata: input.recovery_metadata ?? null,
            client_created_at: input.client_created_at ?? null,
            client_updated_at: input.client_updated_at ?? null,
            created_at: existing?.created_at ?? now,
            updated_at: now,
            expires_at: "2027-01-24T10:00:00Z",
            version: 1000 + draftClock,
         };
         draftRows.set(draftKey, row);
         return { ...row, payload: { ...row.payload } };
      },
      deleteDraft: async (draftKey, version) => {
         if (draftRows.get(draftKey)?.version !== version) throw new PreparationReadError("delete failed: 409", { conflict: true, code: "version_conflict", status: 409 });
         draftRows.delete(draftKey);
      },
      completeRevision: async (mistakeId, input) => {
         const mistake = mistakeRows.find((row) => row.id === mistakeId && row.status === "active");
         if (!mistake) throw new Error("not_found");
         const nextStep = input.outcome === "unsuccessful" || input.confidence === 1 || input.confidence === 2 ? 0 : input.confidence === 4 || input.confidence === 5 ? Math.min(mistake.revision_step + 1, 4) : mistake.revision_step;
         const intervalDays = [1, 3, 7, 14, 30][nextStep];
         mistake.revision_step = nextStep;
         mistake.version += 1;
         mistake.updated_at = "2026-12-25T12:00:00Z";
         mistake.next_revision_due_at = dueAfter("2026-12-25T12:00:00Z", intervalDays);
         for (const window of [goals.day, goals.week]) {
            window.completed_items += 1;
            window.breakdown.mistake_revision += 1;
            window.completion_events.push({ kind: "mistake_revision", completed_at: "2026-12-25T12:00:00Z" });
            window.completion_events_total += 1;
         }
         writeCounter += 1;
         const completion: RevisionCompletion = {
            id: `8a1b2c3d-0000-4000-8000-${String(writeCounter + 100).padStart(12, "0")}`,
            mistake_id: mistakeId,
            outcome: input.outcome as RevisionOutcome,
            confidence: input.confidence ?? null,
            completed_at: "2026-12-25T12:00:00Z",
            interval_days: intervalDays,
            next_revision_due_at: mistake.next_revision_due_at,
            mistake_version: mistake.version,
         };
         return completion;
      },
      readRevisionSchedule: async () => readSchedule(),
      listExternalProblems: async () => (isNew ? NEW_LEARNER.externalProblems : FIXTURE_EXTERNAL_LIST),
      listMockSessions: async () => ({
         items: mockSessionRows.map((row) => ({ ...row })),
         total: mockSessionRows.length,
         options: FIXTURE_MOCK_LIST.options,
      }),
      listMockInterviews: async (options) => {
         const mixed: MockInterviewSummary[] = mixedMockRows.map((parent) => {
            const out = mixedMockOut(parent);
            return {
               kind: "mixed",
               id: out.id,
               title: out.title,
               state: out.state,
               created_at: out.created_at,
               updated_at: out.updated_at,
               ended_early: out.abandoned_at !== null,
               rounds: out.rounds.map((round) => ({ position: round.position, category: round.category, state: round.state, duration_minutes: round.duration_minutes })),
            };
         });
         const childIds = new Set(mixedMockRows.flatMap((parent) => parent.rounds.map((round) => round.mock_session_id)));
         const singles: MockInterviewSummary[] = mockSessionRows
            .filter((row) => !childIds.has(row.id))
            .map((row) => ({
               kind: "single" as const,
               id: row.id,
               title: null,
               state: row.status === "active" ? ("active" as const) : row.status === "completed" ? ("completed" as const) : row.status === "abandoned" ? ("abandoned" as const) : ("configured" as const),
               created_at: row.created_at,
               updated_at: row.updated_at,
               ended_early: false,
               rounds: [
                  {
                     position: 1,
                     category: row.category,
                     state: row.status === "active" ? ("active" as const) : row.status === "completed" ? ("completed" as const) : row.status === "abandoned" ? ("abandoned" as const) : ("pending" as const),
                     duration_minutes: row.duration_minutes,
                  },
               ],
            }));
         const items = [...mixed, ...singles].sort((a, b) => (a.created_at === b.created_at ? b.id.localeCompare(a.id) : a.created_at < b.created_at ? 1 : -1));
         const offset = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         return { items: items.slice(offset, offset + limit), total: items.length, options: FIXTURE_MOCK_LIST.options };
      },
      readMockInterviewContent: async () => FIXTURE_MOCK_INTERVIEW_CONTENT,
      readMockSession: async (mockSessionId) => {
         const row = mockSessionRows.find((candidate) => candidate.id === mockSessionId);
         if (!row) throw new Error("not_found");
         return { ...row };
      },
      deleteMockSession: async (mockSessionId, version) => {
         const index = mockSessionRows.findIndex((candidate) => candidate.id === mockSessionId);
         if (index < 0) throw new Error("not_found");
         if (mockSessionRows[index].version !== version) throw new Error("version_conflict");
         mockSessionRows.splice(index, 1);
      },
      readMixedMock: async (mixedMockId) => {
         const parent = mixedMockRows.find((row) => row.id === mixedMockId);
         if (!parent) throw new Error("not_found");
         return mixedMockOut(parent);
      },
      createMockInterview: async (input) => {
         if (input.rounds.length < 1 || input.rounds.length > 8) throw new Error("validation_error");
         const now = "2026-12-25T12:00:00Z";
         const parent: FixtureMixedMock = {
            id: fixtureMockId(),
            title: input.title,
            created_at: now,
            updated_at: now,
            started_at: null,
            abandoned_at: null,
            version: 1,
            rounds: input.rounds.map((round, index) => {
               if (round.duration_minutes < 5 || round.duration_minutes > 240) throw new Error("validation_error");
               return {
                  position: index + 1,
                  mock_session_id: fixtureMockId(),
                  category: round.category,
                  duration_minutes: round.duration_minutes,
                  activated_at: null,
                  completed_at: null,
                  abandoned_at: null,
                  skipped_at: null,
               };
            }),
         };
         mixedMockRows.push(parent);
         return mixedMockOut(parent);
      },
      endMockInterview: async (mixedMockId) => {
         const parent = mixedMockRows.find((row) => row.id === mixedMockId);
         if (!parent) throw new Error("not_found");
         if (!parent.abandoned_at) {
            const now = "2026-12-25T13:00:00Z";
            parent.abandoned_at = now;
            parent.updated_at = now;
            parent.version += 1;
            for (const round of parent.rounds) {
               if (round.activated_at && !round.completed_at && !round.skipped_at && !round.abandoned_at) round.abandoned_at = now;
            }
         }
         return mixedMockOut(parent);
      },
      deleteMockInterview: async (mixedMockId, version) => {
         const index = mixedMockRows.findIndex((row) => row.id === mixedMockId);
         if (index < 0) throw new Error("not_found");
         if (mixedMockRows[index].version !== version) throw new Error("version_conflict");
         mixedMockRows.splice(index, 1);
         for (let i = lookbackRows.length - 1; i >= 0; i -= 1) {
            if (lookbackRows[i].mixed_mock_id === mixedMockId) lookbackRows.splice(i, 1);
         }
      },
      skipMockRound: async (mixedMockId, position) => {
         const parent = mixedMockRows.find((row) => row.id === mixedMockId);
         if (!parent) throw new Error("not_found");
         const round = parent.rounds.find((entry) => entry.position === position);
         if (!round) throw new Error("not_found");
         if (round.activated_at || round.completed_at || round.abandoned_at) throw new Error("invalid_transition");
         if (!round.skipped_at) {
            round.skipped_at = "2026-12-25T13:00:00Z";
            parent.version += 1;
            parent.updated_at = round.skipped_at;
         }
         return mixedMockOut(parent);
      },
      completeMockSession: async (mockSessionId) => {
         const parentRound = mixedMockRows.flatMap((parent) => parent.rounds).find((round) => round.mock_session_id === mockSessionId);
         if (parentRound) {
            if (!parentRound.activated_at || parentRound.completed_at) throw new Error("invalid_transition");
            parentRound.completed_at = "2026-12-25T13:00:00Z";
            const session = mockSessionRows.find((row) => row.id === mockSessionId);
            if (session) {
               session.status = "completed";
               session.completed_at = parentRound.completed_at;
               session.version += 1;
               return { ...session };
            }
            throw new Error("not_found");
         }
         const session = mockSessionRows.find((row) => row.id === mockSessionId);
         if (!session) throw new Error("not_found");
         if (session.status !== "active") throw new Error("invalid_transition");
         session.status = "completed";
         session.completed_at = "2026-12-25T13:00:00Z";
         session.version += 1;
         return { ...session };
      },
      stopMockSession: async (mockSessionId) => {
         const parentRound = mixedMockRows.flatMap((parent) => parent.rounds).find((round) => round.mock_session_id === mockSessionId);
         if (parentRound && !parentRound.abandoned_at) {
            parentRound.abandoned_at = "2026-12-25T13:00:00Z";
         }
         const session = mockSessionRows.find((row) => row.id === mockSessionId);
         if (session) {
            if (session.status !== "completed" && session.status !== "abandoned") {
               session.status = "abandoned";
               session.abandoned_at = "2026-12-25T13:00:00Z";
               session.version += 1;
            }
            return { ...session };
         }
         throw new Error("not_found");
      },
      readMockRoundDrawing: async (attemptId) => {
         if (attemptId !== "synthetic-attempt-1") throw new Error("not_found");
         return {
            attempt_id: attemptId,
            captured_at: "2026-12-21T11:45:00Z",
            capture_reason: "mock_round_end",
            graph: {
               schema: "in.arch-graph/1",
               nodes: [
                  { id: "n_0000000000000000000000000A", type: "service", subtype: null, label: "Web service", explanation: "", boundary: null },
                  { id: "n_0000000000000000000000000C", type: "database", subtype: null, label: "Primary store", explanation: "", boundary: null },
               ],
               edges: [{ id: "e_0000000000000000000000000B", from: "n_0000000000000000000000000A", to: "n_0000000000000000000000000C", kind: "request", tag: "", explanation: "" }],
               boundaries: [],
            },
            layout: { schema: "in.arch-layout/1", nodes: { n_0000000000000000000000000A: { x: 40, y: 60, w: 160, h: 80 }, n_0000000000000000000000000C: { x: 320, y: 60, w: 160, h: 80 } }, edges: {} },
            tombstones: [],
            graph_hash: "synthetic-graph-hash",
            topology_hash: "synthetic-topology-hash",
         };
      },
      continueMockRoundDrawing: async (attemptId) => {
         if (attemptId !== "synthetic-attempt-1") throw new Error("not_found");
         return {
            copied_from_attempt_id: attemptId,
            attempt: { id: "synthetic-attempt-continued" } as never,
         };
      },
      listMockLookbackLines: async (options) => {
         let rows = [...lookbackRows];
         if (options?.kind) rows = rows.filter((row) => row.kind === options.kind);
         if (options?.ticked !== undefined) rows = rows.filter((row) => row.ticked === options.ticked);
         if (options?.mixedMockId) rows = rows.filter((row) => row.mixed_mock_id === options.mixedMockId);
         if (options?.mockSessionId) rows = rows.filter((row) => row.mock_session_id === options.mockSessionId);
         rows.sort((a, b) => (a.created_at === b.created_at ? b.id.localeCompare(a.id) : a.created_at < b.created_at ? 1 : -1));
         const offset = options?.offset ?? 0;
         const limit = options?.limit ?? 25;
         return { items: rows.slice(offset, offset + limit).map((row) => ({ ...row })), total: rows.length };
      },
      createMockLookbackLine: async (input) => {
         if (!input.text.trim() || input.text.length > 200) throw new Error("validation_error");
         const parentRound = mixedMockRows.flatMap((parent) => parent.rounds.map((round) => ({ parent, round }))).find((entry) => entry.round.mock_session_id === input.mock_session_id);
         const session = mockSessionRows.find((row) => row.id === input.mock_session_id);
         const ran = parentRound ? parentRound.round.completed_at !== null || (parentRound.round.abandoned_at !== null && parentRound.round.activated_at !== null) : session ? session.status === "completed" || (session.status === "abandoned" && session.activated_at !== null) : false;
         if (!ran) throw new Error("validation_error");
         const forRound = lookbackRows.filter((row) => row.mock_session_id === input.mock_session_id);
         if (forRound.length >= 50 || lookbackRows.length >= 1000) throw new Error("preparation_limit_reached");
         const now = "2026-12-25T14:00:00Z";
         const line: MockLookbackLine = {
            id: fixtureMockId(),
            mock_session_id: input.mock_session_id,
            mixed_mock_id: parentRound?.parent.id ?? null,
            round_position: parentRound?.round.position ?? null,
            kind: input.kind as MockLookbackKind,
            text: input.text.trim(),
            ticked: false,
            created_at: now,
            updated_at: now,
            version: 1,
         };
         lookbackRows.push(line);
         return { ...line };
      },
      patchMockLookbackLine: async (lineId, patch) => {
         const line = lookbackRows.find((row) => row.id === lineId);
         if (!line) throw new Error("not_found");
         if (line.version !== patch.version) throw new Error("version_conflict");
         line.ticked = patch.ticked;
         line.version += 1;
         line.updated_at = "2026-12-25T14:30:00Z";
         return { ...line };
      },
      deleteMockLookbackLine: async (lineId, version) => {
         const index = lookbackRows.findIndex((row) => row.id === lineId);
         if (index < 0) throw new Error("not_found");
         if (lookbackRows[index].version !== version) throw new Error("version_conflict");
         lookbackRows.splice(index, 1);
      },

      readFlashcardDeck: async (itemId) => flashcardDeckFor(itemId, rows, isNew),
      readFlashcardsDue: async (date) => {
         const today = date ?? "2026-12-25";
         const items: FlashcardDueItem[] = Object.values(rows)
            .filter((row) => row.due_on <= today)
            .map((row) => {
               const text = flashcardText(row.card_id);
               return { item_id: row.item_id, ...text, step: row.step, due_on: row.due_on, version: row.version };
            })
            .sort((a, b) => (a.due_on === b.due_on ? a.card_id.localeCompare(b.card_id) : a.due_on < b.due_on ? -1 : 1));
         return { schema_version: "in.prep-flashcard-due/1", items, total: items.length };
      },
      // The write answers 204 with no body: saved is the mutation alone, so there is nothing to return.
      reviewFlashcard: async (itemId, cardId, outcome, expectedVersion) => {
         const key = `${itemId}/${cardId}`;
         const existing = rows[key];
         if ((existing?.version ?? 0) !== expectedVersion) {
            throw new Error("version_conflict");
         }
         const step = nextFlashcardStep(existing?.step ?? 0, outcome);
         rows[key] = {
            item_id: itemId,
            card_id: cardId,
            step,
            due_on: flashcardDueOn("2026-12-25", flashcardIntervalDays(step)),
            version: (existing?.version ?? 0) + 1,
         };
      },
   };
}

/* ------------------------------------------------------------------ flashcards (synthetic) */

/**
 * The synthetic deck: three cards over imaginary sections, for whatever item the harness asks about — the
 * fixture never carries real catalogue text, so the fronts and backs speak of a synthetic design. `rows` is
 * the in-memory scheduling state of the fixture-backed repository: owner scheduling rows live server-side in
 * the contract, and the browser never stores them (X4), so the fixture keeps them in memory only.
 */
type FixtureRow = FlashcardScheduling & { item_id: string; card_id: string };

const FIXTURE_CARD_TEXT: ReadonlyArray<Pick<FlashcardCardOut, "card_id" | "kind" | "front" | "back" | "source">> = [
   {
      card_id: "synthetic-queue-part",
      kind: "why_part_exists",
      front: "Why does the synthetic design place a queue before the worker fleet?",
      back: "Because the synthetic traffic arrives in bursts, and the queue absorbs the burst so the fleet can scale at its own pace.",
      source: { section_id: "synthetic-parts", paragraph_index: 2, paragraph_sha256: "synthetic-parts-p2-sha256" },
   },
   {
      card_id: "synthetic-read-heavy",
      kind: "condition_favors_option",
      front: "Which condition favours the synthetic read-through option?",
      back: "A synthetic workload that reads the same keys many times for every write.",
      source: { section_id: "synthetic-trade-offs", paragraph_index: 1, paragraph_sha256: "synthetic-trade-offs-p1-sha256" },
   },
   {
      card_id: "synthetic-first-failure",
      kind: "what_fails_first",
      front: "Which part of the synthetic design fails first under a sudden spike?",
      back: "The synthetic single writer, because every write funnels through it before any replication.",
      source: { section_id: "synthetic-trade-offs", paragraph_index: 3, paragraph_sha256: "synthetic-trade-offs-p3-sha256" },
   },
];

function flashcardText(cardId: string) {
   return FIXTURE_CARD_TEXT.find((card) => card.card_id === cardId) ?? FIXTURE_CARD_TEXT[0];
}

function flashcardDeckFor(itemId: string, rows: Record<string, FixtureRow>, isNew: boolean): FlashcardDeck {
   return {
      schema_version: "in.prep-flashcard-deck/1",
      item_id: itemId,
      total: FIXTURE_CARD_TEXT.length,
      items: FIXTURE_CARD_TEXT.map((text) => {
         const key = `${itemId}/${text.card_id}`;
         const row = rows[key];
         return { ...text, state: row && !isNew ? { step: row.step, due_on: row.due_on, version: row.version } : null };
      }),
      locked_card_count: isNew ? 0 : 2,
   };
}
