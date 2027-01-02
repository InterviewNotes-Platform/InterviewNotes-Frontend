/**
 * The wire shapes of the merged expanded-preparation contract (specs#494, merged 2026-12-25 as 57ff696bdc),
 * `/me/prep/preparation/*`. Every screen reads these shapes through the repository seam, so contract drift fails
 * in tests rather than in the browser. Nothing here is a score, grade or model of the person:
 * missing evidence is unknown, never mastery or failure, and the evidence vocabulary is exactly the contract's.
 */

/** The closed mock-category vocabulary, in contract order. */
export const PREP_CATEGORIES = ["system_design", "ml_system_design", "low_level_design", "coding", "behavioral"] as const;
export type PrepCategory = (typeof PREP_CATEGORIES)[number];

/** A structured resource reference: identifiers only, never titles, private content or learner work text. */
export type PrepResourceRef = {
   kind: "catalog_item" | "practice_attempt" | "quiz_attempt" | "external_coding_problem" | "mock_session" | "note" | "mistake" | "plan_item";
   id: string;
   schema_version: "in.prep-resource/1";
};

/** `GET/PATCH /me/prep/preparation/profile`. */
export type PreparationProfile = {
   target_role: string | null;
   /** Learner-entered preparation state, `YYYY-MM-DD`; never synchronized with a Behavioral mission's date. */
   interview_on: string | null;
   /** IANA name; the server rejects malformed or unknown values. Null until the learner sets it. */
   timezone: string | null;
   daily_goal_items: number | null;
   weekly_goal_items: number | null;
   /** A planning budget only — never a measured goal. */
   available_minutes_per_day: number | null;
   /** The backend types these as strings with a format rule, not a closed list: unknown values must not fail the read. The screens show only the ones they know. */
   preferred_categories: string[];
   version: number;
};

/** The goal-only profile patch the existing Today cards support. Null clears the goal; omission leaves it unchanged. */
export type PreparationGoalPatch = {
   daily_goal_items?: number | null;
   weekly_goal_items?: number | null;
   /** Included on the first goal save when the browser can supply an IANA timezone; never replaces a stored one. */
   timezone?: string;
   version: number;
};

/** The completion kinds one measured unit can be, as the backend names them in the goal breakdown. Reading time never counts. */
export const COMPLETION_KINDS = ["catalog_item_completion", "quiz_attempt", "practice_attempt", "mistake_revision", "external_solution", "mock_session"] as const;
export type CompletionKind = (typeof COMPLETION_KINDS)[number];

/** The goal breakdown: one fixed object, every kind present (the backend defaults a kind to zero). */
export type GoalBreakdown = Record<CompletionKind, number>;

/** One counted completion in a goal window: the ordered display fact, never a score or streak. */
export type GoalCompletionEvent = {
   kind: CompletionKind;
   completed_at: string;
};

/** One day or week window of `GET /me/prep/preparation/progress/goals`. */
export type GoalWindow = {
   /** Null when the learner has set no goal — the screen invites setting one, never "of null". */
   goal_items: number | null;
   completed_items: number;
   breakdown: GoalBreakdown;
   /** The newest at most 500 counted units in ascending time order, with the fixed kind order breaking ties. */
   completion_events: GoalCompletionEvent[];
   completion_events_total: number;
   completion_events_truncated: boolean;
   starts_at: string;
   ends_at: string;
};

export type GoalProgress = {
   date: string;
   timezone: string;
   day: GoalWindow;
   week: GoalWindow;
};

/**
 * The exact evidence-state rule (§3 of the derived contract): `weak` needs at least two independent
 * positive/negative observations in the trailing 90 days with at least one negative; `observed_no_weak_signal`
 * is the same minimum with none negative; everything else — no rows, one row, only unclear rows — is exactly
 * `not_enough_evidence`. There is deliberately no mastery or strength vocabulary.
 */
export type EvidenceState = "weak" | "observed_no_weak_signal" | "not_enough_evidence";

/** The closed evidence-input kinds. `ambiguous`/`unrun`/assisted-pass rows count only as unclear. */
export const EVIDENCE_INPUT_KINDS = ["final_evaluation", "practice_self_review", "mistake", "revision_completion", "external_execution"] as const;
export type EvidenceInputKind = (typeof EVIDENCE_INPUT_KINDS)[number];

export type EvidenceInput = {
   kind: EvidenceInputKind;
   observation_count: number;
   positive_count: number;
   negative_count: number;
   unclear_count: number;
   /** True for mistake, revision-completion and external-execution rows; false for evaluation and self-review. */
   self_reported: boolean;
   /** `not_executed` for external execution — the server never runs learner code — else `not_applicable`. */
   server_execution: "not_executed" | "not_applicable";
};

/** The shared evidence summary shape of skill-label and topic-key rows. */
export type EvidenceSummary = {
   state: EvidenceState;
   /** Positive plus negative; unclear rows never count toward the two-observation minimum. */
   observation_count: number;
   positive_count: number;
   negative_count: number;
   unclear_count: number;
   inputs: EvidenceInput[];
};

export type CategoryProgressRow = {
   category: PrepCategory;
   evidence: EvidenceSummary;
   activity: {
      catalog_item_completions: number;
      submitted_practice_attempts: number;
      completed_behavioral_sessions: number;
      external_submissions: number;
   };
   mock_sessions: { configured: number; active: number; completed: number; abandoned: number };
};

export type SkillLabelRow = EvidenceSummary & {
   /** The authored skill label resolved from the attempt's pinned Problem version — never a Problem-local block name. */
   label: string;
   /** Only the per-label and per-topic rows carry the recency timestamp; the category row does not. */
   last_observed_at: string | null;
};

export type TopicKeyRow = EvidenceSummary & {
   /** An owner-entered lowercase slug — never presented as a canonical catalog taxonomy. */
   topic_key: string;
   last_observed_at: string | null;
};

/** The closed v1 missing-input values (sorted in responses). */
export const MISSING_INPUTS = [
   "profile_target_role",
   "profile_interview_date",
   "profile_available_minutes",
   "technical_seniority_preference",
   "behavioral_target_level_preference",
] as const;
export type MissingInput = (typeof MISSING_INPUTS)[number];

/** `GET /me/prep/preparation/progress` — schema `in.prep-progress/1`. */
export type PrepProgress = {
   schema_version: "in.prep-progress/1";
   date: string;
   timezone: string;
   window: { days: 90; starts_at: string; ends_at: string };
   activity: {
      catalog_item_completions: number;
      completed_quiz_attempts: number;
      submitted_practice_attempts: number;
      completed_behavioral_sessions: number;
      revision_completions: number;
      external_submissions: number;
   };
   /** Every category appears exactly once, in contract order, even with no evidence. */
   categories: CategoryProgressRow[];
   skill_labels: SkillLabelRow[];
   topic_keys: TopicKeyRow[];
   missing_inputs: MissingInput[];
};

/** The closed recommendation-reason vocabulary; a reason object carries machine-readable fields only. */
export const RECOMMENDATION_REASONS = [
   "unattempted_in_current_track",
   "weak_dimension_evidence",
   "mistake_revision_due",
   "category_balance",
   "interview_date_proximity",
   "low_self_reported_confidence",
   // The derived-read rulings (specs#498): the fallbacks that keep every row machine-readable.
   "in_progress",
   "not_enough_evidence",
] as const;
export type RecommendationReasonCode = (typeof RECOMMENDATION_REASONS)[number];

export type RecommendationReason = {
   code: RecommendationReasonCode;
   label?: string;
   topic_key?: string;
   mistake_id?: string;
   due_at?: string;
};

export type NextProblemItem = {
   /** Contiguous from 1 in returned order. */
   rank: number;
   resource: PrepResourceRef;
   title: string;
   /** The three current product categories; additive future values remain exact machine text. */
   category: "system_design" | "ml_system_design" | "low_level_design" | (string & {});
   difficulty: string | null;
   access: string;
   reasons: RecommendationReason[];
   /** The sorted closed set of input kinds behind weak-dimension or mistake reasons; empty when neither applies. */
   evidence_inputs: EvidenceInputKind[];
};

/** `GET /me/prep/preparation/recommendations/next-problems` — schema `in.prep-next-problems/1`. Never an upsell surface. */
export type NextProblems = {
   schema_version: "in.prep-next-problems/1";
   date: string;
   /** `evidence_based` when at least one row carries weak-dimension or mistake-revision evidence, else exactly this. */
   evidence_state: "evidence_based" | "not_enough_evidence";
   /** Whether this learner has any practice attempt at all; presentation-only, never evidence or ranking. */
   has_practice_attempt: boolean;
   items: NextProblemItem[];
};

/** The closed plan-action vocabulary; `review_note` is reserved and never generated in v1. */
export const PLAN_ACTIONS = ["revise_mistake", "practice_problem", "complete_catalog_item", "external_coding", "mock_session", "review_note", "confidence_check"] as const;
export type PlanAction = (typeof PLAN_ACTIONS)[number];

/** Plan reasons reuse the recommendation codes plus these. */
export const PLAN_EXTRA_REASONS = ["due_revision_before_interview", "goal_progress_shortfall", "profile_incomplete_default", "not_enough_evidence"] as const;
export type PlanReasonCode = RecommendationReasonCode | (typeof PLAN_EXTRA_REASONS)[number];

export type PlanReason = {
   code: PlanReasonCode;
   label?: string;
   topic_key?: string;
   mistake_id?: string;
   due_at?: string;
};

export type PlanEntryOut = {
   action: PlanAction;
   resource: PrepResourceRef | null;
   /** Filled at response time from the current visible target; null when unavailable — never stored, never evidence. */
   title: string | null;
   planned_minutes: number;
   /** False for a full entry; true only for a shortened practice/mock continuation. */
   continues: boolean;
   reasons: PlanReason[];
};

export type PlanDay = {
   date: string;
   planned_minutes: number;
   entries: PlanEntryOut[];
};

/** `GET /me/prep/preparation/plan` — schema `in.prep-plan/1`, derived at read time, never stored truth. */
export type PreparationPlan = {
   schema_version: "in.prep-plan/1";
   start_date: string;
   days: number;
   timezone: string;
   inputs: {
      target_role: string | null;
      interview_on: string | null;
      interview_date_source: "profile" | "mission" | "missing";
      available_minutes_per_day: number;
      available_minutes_source: "profile" | "default";
      technical_seniority: string | null;
      behavioral_target_level: string | null;
   };
   missing_inputs: MissingInput[];
   days_out: PlanDay[];
};

/** One row of `GET /me/prep/preparation/recent-resources`: references, surface, timestamps, owner-stored labels only. */
export type RecentResource = {
   resource: PrepResourceRef;
   surface: string | null;
   display_label: string | null;
   viewed_at: string;
};

/** `GET /me/prep/preparation/recent-resources` — `{items,total}` like every list read. */
export type RecentResourceList = {
   items: RecentResource[];
   total: number;
};

/** `POST /me/prep/preparation/resource-views` body: the reference, an optional surface, an optional owner-side label. */
export type ResourceViewInput = {
   resource: PrepResourceRef;
   surface?: string | null;
   display_label?: string | null;
};

/** The answer to a recorded view — one latest-visit row, versioned like every preparation row. */
export type PreparationResourceView = {
   resource: PrepResourceRef;
   surface: string | null;
   display_label: string | null;
   first_viewed_at: string;
   last_viewed_at: string;
   version: number;
};

/** The closed mistake source kinds, as the backend admits them. */
export const MISTAKE_SOURCE_KINDS = ["manual", "quiz_attempt", "practice_attempt", "external_coding_problem", "mock_session", "other"] as const;
export type MistakeSourceKind = (typeof MISTAKE_SOURCE_KINDS)[number];

/** One mistake notebook row. Detail/topic keys are owner-entered text; never merged with skill labels. */
export type PrepMistake = {
   id: string;
   title: string;
   detail: string;
   /** Owner-entered lowercase slugs — never presented as a canonical catalog taxonomy. */
   topic_keys: string[];
   resource: PrepResourceRef | null;
   source_kind: MistakeSourceKind;
   status: "active" | "resolved";
   /** The deterministic spacing step reached (0–4 for 1, 3, 7, 14, 30 days). */
   revision_step: number;
   /** The next due revision, null once resolved or deleted. */
   next_revision_due_at: string | null;
   resolved_at: string | null;
   created_at: string;
   updated_at: string;
   version: number;
};

export type PreparationConfidence = {
   id: string;
   topic_key: string | null;
   resource: PrepResourceRef | null;
   level: number;
   provenance: string;
   note: string | null;
   created_at: string;
   updated_at: string;
   version: number;
};

export type PreparationConfidenceList = {
   items: PreparationConfidence[];
   total: number;
};

export type ConfidenceCreateInput = {
   topic_key?: string;
   resource?: PrepResourceRef;
   level: 1 | 2 | 3 | 4 | 5;
   provenance?: "manual";
   note?: string | null;
};

export type ConfidencePatchInput = {
   level?: 1 | 2 | 3 | 4 | 5;
   note?: string | null;
   version: number;
};

export type PreparationDraft = {
   draft_key: string;
   schema_version: string;
   payload: Record<string, unknown>;
   display_metadata: Record<string, unknown> | null;
   recovery_metadata: Record<string, unknown> | null;
   client_created_at: string | null;
   client_updated_at: string | null;
   created_at: string;
   updated_at: string;
   expires_at: string;
   version: number;
};

export type PreparationDraftPutInput = {
   schema_version: "in.prep-draft/1" | "in.prep-journal-draft/1" | "in.prep-conversation-plan-draft/1" | "in.prep-mistake-draft/1";
   payload: Record<string, unknown>;
   display_metadata?: Record<string, unknown> | null;
   recovery_metadata?: Record<string, unknown> | null;
   client_created_at?: string | null;
   client_updated_at?: string | null;
   version: number;
};

export type MistakeDraftPayload = {
   base_version: number | null;
   title?: string;
   detail?: string;
   topic_keys?: string[];
   status?: "active" | "resolved";
   resource?: PrepResourceRef | null;
   source_kind?: MistakeSourceKind;
};

/** A mistake write. The resource is optional owner annotation context; the composer never copies hidden work into it. */
export type MistakeCreateInput = {
   title: string;
   detail?: string;
   topic_keys?: string[];
   resource?: PrepResourceRef | null;
   source_kind?: MistakeSourceKind;
   status?: "active" | "resolved";
   source_draft_version?: number;
};

/** The versioned mistake patch. Every field except `version` is optional, but at least one real change must be sent. */
export type MistakePatchInput = {
   title?: string;
   detail?: string;
   topic_keys?: string[];
   resource?: PrepResourceRef | null;
   source_kind?: MistakeSourceKind;
   status?: "active" | "resolved";
   source_draft_version?: number;
   version: number;
};

export const REVISION_OUTCOMES = ["successful", "unsuccessful"] as const;
export type RevisionOutcome = (typeof REVISION_OUTCOMES)[number];

export type RevisionCompletionInput = {
   outcome: RevisionOutcome;
   /** Optional self-reported 1–5 confidence after this revision; it is scheduling input, never a score. */
   confidence?: number;
};

export type RevisionCompletion = {
   id: string;
   mistake_id: string;
   outcome: RevisionOutcome;
   confidence: number | null;
   completed_at: string;
   interval_days: number;
   next_revision_due_at: string;
   mistake_version: number;
};

/** `GET /me/prep/preparation/mistakes` — newest first by creation, `{items,total}`. */
export type MistakeList = {
   items: PrepMistake[];
   total: number;
};

/** One row of `GET /me/prep/preparation/revision-schedule`: deterministic v1 spacing (1, 3, 7, 14, 30 days). */
export type RevisionScheduleEntry = {
   mistake_id: string;
   title: string;
   topic_keys: string[];
   resource: PrepResourceRef | null;
   due_at: string;
   /** The schedule step this revision belongs to, in days. */
   interval_days: number;
   version: number;
};

/** The revision-schedule read is `{items,total}`; lateness is computed from `due_at`, never stored. */
export type RevisionScheduleList = {
   items: RevisionScheduleEntry[];
   total: number;
};

/** The closed external-execution self-report results (§11). Every one is self-reported; the server never runs learner code. */
export const EXTERNAL_RESULTS = ["unrun", "passed", "failed", "partial"] as const;
export type ExternalResult = (typeof EXTERNAL_RESULTS)[number];

/** The closed assistance kinds (§11). Assisted work is reported separately from independent work. */
export const ASSISTANCE_KINDS = ["hint", "editorial", "solution_view", "ai_assistance", "discussion", "other"] as const;
export type AssistanceKind = (typeof ASSISTANCE_KINDS)[number];

/** One external coding-problem row. The URL is owner-entered; the server never crawls, validates or fetches it. The list row carries no submission counts or result — those come only from the submissions read of one problem. */
export type ExternalCodingProblem = {
   id: string;
   url: string;
   title: string | null;
   platform_label: string | null;
   topic_keys: string[];
   notes: string;
   status: "active" | "solved" | "abandoned";
   created_at: string;
   updated_at: string;
   version: number;
};

/** `GET /me/prep/preparation/external-coding/problems` — newest first, `{items,total}`. */
export type ExternalProblemList = {
   items: ExternalCodingProblem[];
   total: number;
};

/** The mock-session modes (§12). Voice is separately gated; where not enabled it is not offered. */
export const MOCK_MODES = ["text", "voice"] as const;
export type MockMode = (typeof MOCK_MODES)[number];

/** The closed wrapper statuses; an abandoned wrapper is never counted as completed. */
export const MOCK_STATUSES = ["configured", "active", "completed", "abandoned"] as const;
export type MockStatus = (typeof MOCK_STATUSES)[number];

/**
 * One mock-session wrapper (§12). The wrapper copies no practice text: transcripts, answers, diagrams and
 * provider output live only in the authoritative attempt or Behavioral session it links to. `activatable`
 * is false where no authoritative session type exists yet — low-level design and coding in v1.
 */
export type MockSession = {
   id: string;
   category: PrepCategory;
   mode: MockMode;
   duration_minutes: number;
   status: MockStatus;
   mission_id: string | null;
   /** Response-time hydration, never stored truth. */
   mission_title: string | null;
   resource: PrepResourceRef | null;
   resource_title: string | null;
   ended_reason: string | null;
   difficulty_input: { source: string; value: string | null };
   /** The linked authoritative record, once created from the mock; `available` false crosses deletion boundaries without distinction. */
   link: { kind: "technical_practice_attempt" | "behavioral_practice_session" | "external_coding_problem"; id: string; created_at: string; available: boolean } | null;
   /** `in.mock-question-reference/1` on the owner-scoped round detail; null until the round's question is resolved. */
   question_reference?: MockQuestionReference | null;
   created_at: string;
   updated_at: string;
   activated_at: string | null;
   completed_at: string | null;
   abandoned_at: string | null;
   version: number;
};

/** Per-category activation options, carried on the list read: low-level design and coding cannot activate in v1. */
export type MockCategoryOption = {
   category: PrepCategory;
   activatable: boolean;
   modes: MockMode[];
};

/** `GET /me/prep/preparation/mock-sessions` — newest first. */
export type MockSessionList = {
   items: MockSession[];
   total: number;
   options: MockCategoryOption[];
};


/* B1 review-and-progress read 1 (`in.prep-skill-evidence/1`): server-derived evidence by the authored closed
   skill label. It is drilldown evidence only — never a score, mastery state or merged family. */
export type SkillEvidenceTransition = "stronger" | "same" | "weaker" | "unclear" | "not_comparable";
export type SkillEvidenceChangeReason = "different_problem" | "rubric_version_missing" | "rubric_changed" | "evaluator_changed";
export type SkillEvidenceSupport = "not_shown" | "no_help_used" | "before_help" | "after_help" | "both" | "not_known";
export type SkillEvidenceStage =
   | "frame"
   | "requirements"
   | "design"
   | "ml_reasoning"
   | "evaluate_and_scale"
   | "depth_and_trade_offs"
   | "follow_ups"
   | "object_model"
   | "interfaces_and_contracts"
   | "behavior_and_state"
   | "verification";

export type SkillEvidenceHelp = {
   authored_hints: number;
   model_nudges: number;
   interviewer_replies: number;
   stage_checks: number;
   clarification_reveals: number;
   adaptive_followups: number;
};

export type SkillEvidenceFinalUnit = {
   dimension_id: string;
   display_label: string;
   evidence_stage: SkillEvidenceStage | null;
   status: "assessed" | "ambiguous" | "unassessable";
   /** Wire metadata retained for clients of the underlying contract; B1 does not render AI levels while AI grading is off. */
   level: "not_yet_shown" | "partly_shown" | "clearly_shown" | null;
   support: SkillEvidenceSupport;
   help_used: SkillEvidenceHelp | null;
   change_from_previous_visible: SkillEvidenceTransition | null;
   change_reason: SkillEvidenceChangeReason | null;
};

export type SkillEvidenceSelfReviewUnit = {
   dimension_id: string;
   display_label: string;
   evidence_stage: SkillEvidenceStage | null;
   mark: "met" | "partly" | "not_yet";
   present: boolean;
   help_used: SkillEvidenceHelp | null;
   change_from_previous_visible: SkillEvidenceTransition | null;
   change_reason: SkillEvidenceChangeReason | null;
};

export type SkillEvidenceFinalFamily = {
   source: "ai_final_evaluation";
   feedback_id: string;
   generation: number;
   completeness: "complete" | "partial";
   created_at: string;
   units: SkillEvidenceFinalUnit[];
};

export type SkillEvidenceSelfReviewFamily = {
   source: "self_review";
   updated_at: string;
   units: SkillEvidenceSelfReviewUnit[];
};

export type SkillEvidenceAttempt = {
   attempt_id: string;
   content_id: string;
   problem_title: string | null;
   written_feedback_id: string | null;
   rubric_version: string | null;
   category: "system_design" | "ml_system_design" | "low_level_design";
   mode: "self" | "ai";
   practice_format: "guided" | "interview";
   created_at: string;
   submitted_at: string | null;
   evidence: {
      ai_final_evaluation: SkillEvidenceFinalFamily | null;
      self_review: SkillEvidenceSelfReviewFamily | null;
   };
};

export type SkillEvidenceSeries = {
   target_seniority: "junior" | "mid" | "senior" | "staff" | "principal";
   attempts: SkillEvidenceAttempt[];
};

export type SkillEvidenceSkill = {
   skill_label: string;
   state: "evidence" | "no_evidence_yet";
   series: SkillEvidenceSeries[];
};

export type SkillEvidenceRead = {
   schema_version: "in.prep-skill-evidence/1";
   attempts_per_skill_series: 3;
   ai_evidence_state: "available" | "excluded";
   ai_evidence_reason: "capability_off_or_not_accepted" | null;
   skills: SkillEvidenceSkill[];
   excluded_attempt_counts: {
      pinned_problem_unreadable: number;
      no_readable_units: number;
      outside_display_window: number;
   };
};

/* ------------------------------------------------- interview journal + conversation plans (D4.6) */

export const JOURNAL_STAGES = [
   "recruiter_screen",
   "coding",
   "system_design",
   "low_level_design",
   "behavioral",
   "hiring_manager",
   "case_or_take_home",
   "onsite_loop",
   "executive",
   "other",
] as const;
export type JournalStage = (typeof JOURNAL_STAGES)[number];

export const JOURNAL_FORMATS = ["remote_video", "phone", "onsite", "written_async", "unknown"] as const;
export type JournalFormat = (typeof JOURNAL_FORMATS)[number];

/** Learner-entered, never measured: the system neither knows nor verifies what a company decided (contract §11). */
export const JOURNAL_OUTCOMES = ["unknown", "pending", "advanced", "rejected", "offer", "withdrawn"] as const;
export type JournalOutcome = (typeof JOURNAL_OUTCOMES)[number];

/** `confidential` only means the learner asked the entry to be marked; the screen explains what that does, nothing more (§11). */
export const JOURNAL_SENSITIVITIES = ["normal", "confidential"] as const;
export type JournalSensitivity = (typeof JOURNAL_SENSITIVITIES)[number];

export type InterviewJournalEntry = {
   id: string;
   title: string;
   stage: JournalStage;
   company: string | null;
   role: string | null;
   mission_id: string | null;
   /** Read-time resolution of the weak mission reference; null when the mission is gone (contract §4 rule 4). */
   mission_title: string | null;
   interview_on: string | null;
   format: JournalFormat;
   outcome: JournalOutcome;
   sensitivity: JournalSensitivity;
   tags: string[];
   reflection: string;
   questions_recalled: string;
   lessons: string;
   next_actions: string;
   created_at: string;
   updated_at: string;
   version: number;
};

export type InterviewJournalEntryList = { items: InterviewJournalEntry[]; total: number };

export type JournalEntryCreateInput = {
   title: string;
   stage: JournalStage;
   company?: string | null;
   role?: string | null;
   mission_id?: string | null;
   interview_on?: string | null;
   format?: JournalFormat;
   outcome?: JournalOutcome;
   sensitivity?: JournalSensitivity;
   tags?: string[];
   reflection?: string;
   questions_recalled?: string;
   lessons?: string;
   next_actions?: string;
   source_draft_version?: number;
};

export type JournalEntryPatchInput = {
   title?: string;
   stage?: JournalStage;
   company?: string | null;
   role?: string | null;
   mission_id?: string | null;
   interview_on?: string | null;
   format?: JournalFormat;
   outcome?: JournalOutcome;
   sensitivity?: JournalSensitivity;
   tags?: string[];
   reflection?: string;
   questions_recalled?: string;
   lessons?: string;
   next_actions?: string;
   source_draft_version?: number;
   version: number;
};

export const PLAN_KINDS = [
   "interview_answer",
   "workplace_conflict",
   "feedback",
   "negotiation",
   "escalation",
   "manager_update",
   "executive_update",
   "high_stakes_conversation",
   "other",
] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];

/** Learner-entered, never measured (contract §5 rule 3). */
export const PLAN_STATUSES = ["preparing", "ready", "used", "archived"] as const;
export type PlanStatus = (typeof PLAN_STATUSES)[number];

export type ConversationPlan = {
   id: string;
   title: string;
   kind: PlanKind;
   goal: string;
   audience: string | null;
   mission_id: string | null;
   mission_title: string | null;
   planned_on: string | null;
   opening: string;
   key_points: string;
   objections_responses: string;
   desired_commitment: string;
   audience_concerns: string;
   context: string;
   outcome_reflection: string;
   status: PlanStatus;
   sensitivity: JournalSensitivity;
   created_at: string;
   updated_at: string;
   version: number;
};

export type ConversationPlanList = { items: ConversationPlan[]; total: number };

export type ConversationPlanCreateInput = {
   title: string;
   kind: PlanKind;
   goal: string;
   audience?: string | null;
   mission_id?: string | null;
   planned_on?: string | null;
   opening?: string;
   key_points?: string;
   objections_responses?: string;
   desired_commitment?: string;
   audience_concerns?: string;
   context?: string;
   outcome_reflection?: string;
   status?: PlanStatus;
   sensitivity?: JournalSensitivity;
   source_draft_version?: number;
};

export type ConversationPlanPatchInput = {
   title?: string;
   kind?: PlanKind;
   goal?: string;
   audience?: string | null;
   mission_id?: string | null;
   planned_on?: string | null;
   opening?: string;
   key_points?: string;
   objections_responses?: string;
   desired_commitment?: string;
   audience_concerns?: string;
   context?: string;
   outcome_reflection?: string;
   status?: PlanStatus;
   sensitivity?: JournalSensitivity;
   source_draft_version?: number;
   version: number;
};

/* ===== Mock interviews (mock-rounds contract amendment, 2026-12-31) =====
   The wire shapes of the approved mock-interview surface. State everywhere is activity state: a completed
   round means only that the round ended, never quality, correctness or readiness. Three of the reads the
   screens use are not yet served on backend dev — the unified list `GET /mock-interviews`, the atomic
   create shape `in.prep-mixed-mock-create/2` and the guidance/ready-mock read `GET /mock-interview-content`
   (in review as backend#372). The seam names the contract routes so the screens need no change when they
   land; a backend that has not landed them answers the screens' unavailable state, never invented data. */

/** The guidance vocabulary: a `coding` round whose reference is a canonical DSA bank question is `dsa_coding`. */
export const MOCK_ROUND_TYPES = ["dsa_coding", "system_design", "low_level_design", "behavioral"] as const;
export type MockRoundType = (typeof MOCK_ROUND_TYPES)[number];

/** `in.mock-question-reference/1` — immutable round metadata; identity only, never a prompt or answer. */
export type MockQuestionReference =
   | { kind: "dsa_bank_question"; id: string }
   | { kind: "catalog_item"; id: string }
   | { kind: "behavioral_question"; content_id: string; question_id: string };

/** One round type's reviewed written guidance. `ml_system_design` rounds carry no written guidance in v1. */
export type MockInterviewRoundGuidance = {
   round_type: MockRoundType;
   time_use_steps: string[];
   optional_followups: string[];
   looking_back_prompts: {
      went_well: string[];
      to_fix: string[];
      try_next_time: string[];
   };
};

export type MockInterviewReadyRound = {
   round_type: MockRoundType;
   minutes: number;
   question_reference: MockQuestionReference | null;
};

/** One ready mock. `total_minutes` is exactly the sum of its round minutes — never an estimate of gaps or reflection time. */
export type MockInterviewReadyMock = {
   id: string;
   title: string;
   purpose: string;
   total_minutes: number;
   rounds: MockInterviewReadyRound[];
};

/** `GET /me/prep/preparation/mock-interview-content` — `in.prep-mock-interview-content/1`. Not yet on backend dev (backend#372 in review). */
export type MockInterviewContent = {
   schema_version: "in.prep-mock-interview-content/1";
   artifact_schema_version: "in.mock-interview-round-content/1";
   artifact_content_commit: string;
   round_type_guidance: MockInterviewRoundGuidance[];
   ready_mocks: MockInterviewReadyMock[];
};

/** Parent states. `abandoned` is the storage word for a deliberately ended mock; the screens say "ended". */
export const MIXED_MOCK_STATES = ["configured", "active", "completed", "abandoned"] as const;
export type MixedMockState = (typeof MIXED_MOCK_STATES)[number];

/** Round wire states: the existing six plus additive `unstarted` for a never-started round of an ended mock. */
export const MOCK_ROUND_STATES = ["pending", "active", "completed", "abandoned", "skipped", "unavailable", "unstarted"] as const;
export type MockRoundState = (typeof MOCK_ROUND_STATES)[number];

/** `GET /me/prep/preparation/mixed-mocks/{id}` — one round of the parent detail read, on backend dev. */
export type MixedMockRound = {
   position: number;
   mock_session_id: string;
   category: PrepCategory;
   duration_minutes: number;
   state: MockRoundState;
   available: boolean;
   skipped_at: string | null;
};

export type MixedMockTiming = {
   planned_duration_minutes: number;
   started_at: string | null;
   expires_at: string | null;
   remaining_ms: number | null;
   expired: boolean;
};

/** The parent detail read. The whole-mock clock runs from `started_at`; gaps between rounds count in it. */
export type MixedMock = {
   id: string;
   title: string | null;
   state: MixedMockState;
   current_position: number | null;
   rounds: MixedMockRound[];
   timing: MixedMockTiming;
   created_at: string;
   updated_at: string;
   abandoned_at: string | null;
   version: number;
};

/** One round inside the unified-list summary — position, category, state and minutes only, never a prompt. */
export type MockInterviewRoundSummary = {
   position: number;
   category: PrepCategory;
   state: MockRoundState;
   duration_minutes: number;
};

/** `GET /me/prep/preparation/mock-interviews` — one item. A mixed parent appears once; a legacy standalone
    wrapper appears as `kind: "single"` with one synthetic round. Not yet on backend dev. */
export type MockInterviewSummary = {
   kind: "mixed" | "single";
   id: string;
   title: string | null;
   state: MixedMockState;
   created_at: string;
   updated_at: string;
   /** Derived only from explicit parent end state; never a judgement about how much work was done. */
   ended_early: boolean;
   rounds: MockInterviewRoundSummary[];
};

export type MockInterviewList = {
   items: MockInterviewSummary[];
   total: number;
   options: MockCategoryOption[];
};

/** One round of the atomic create shape `in.prep-mixed-mock-create/2`. An absent reference means
    choose-for-me for a non-Behavioral round; Behavioral may stay unresolved. Not yet on backend dev. */
export type MockInterviewRoundCreateInput = {
   category: PrepCategory;
   mode: MockMode;
   duration_minutes: number;
   question_reference?: MockQuestionReference | null;
};

export type MockInterviewCreateInput = {
   title: string | null;
   rounds: MockInterviewRoundCreateInput[];
};

/** The reflection kinds, in screen order. A line is learner-authored self-review, never evidence. */
export const MOCK_LOOKBACK_KINDS = ["went_well", "to_fix", "try_next_time"] as const;
export type MockLookbackKind = (typeof MOCK_LOOKBACK_KINDS)[number];

/** `in.prep-mock-lookback-line/1` — one reflection line on one round that ran. On backend dev. */
export type MockLookbackLine = {
   id: string;
   mock_session_id: string;
   mixed_mock_id: string | null;
   round_position: number | null;
   kind: MockLookbackKind;
   text: string;
   /** Learner-controlled completion in the cross-mock list; carries no quality meaning. */
   ticked: boolean;
   created_at: string;
   updated_at: string;
   version: number;
};

export type MockLookbackLineList = {
   items: MockLookbackLine[];
   total: number;
};

/** Creation input: the server derives the round fields; the client names the round and the kind. */
export type MockLookbackLineCreateInput = {
   mock_session_id: string;
   kind: MockLookbackKind;
   text: string;
};

/** The only patchable field: ticked, with explicit integer version CAS. */
export type MockLookbackLinePatchInput = {
   ticked: boolean;
   version: number;
};

/* ===== Mock round stopped drawings (mock-rounds contract amendment §12) =====
   The read-only historical capture of a design round's drawing and the continue-as-new-practice result.
   The graph and layout reuse the practice workspace wire shapes; the frontend only ever meets v1 graphs
   because the editor writes nothing else. */

/** `GET /me/practice/attempts/{attempt_id}/mock-round-drawing` — `in.practice-mock-round-drawing-read/1`. */
export type MockRoundDrawingRead = {
   attempt_id: string;
   captured_at: string;
   capture_reason: "mock_round_end";
   graph: import("@/lib/practice-workspace/types").ArchGraph;
   layout: import("@/lib/practice-workspace/types").ArchLayout | null;
   tombstones: import("@/lib/practice-workspace/types").TombstoneOut[];
   graph_hash: string;
   topology_hash: string;
};

/** `POST .../mock-round-drawing/continue` 201 — the new editable attempt and the source it copied from. */
export type MockRoundDrawingContinueResult = {
   copied_from_attempt_id: string;
   attempt: import("@/lib/practice-workspace/types").AttemptOut;
};
