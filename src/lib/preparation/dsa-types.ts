/**
 * The wire shapes of the DSA curriculum reads and writes (`/me/prep/preparation/dsa/*`), exactly as the
 * backend contract serves them. Nothing here is curriculum data: these are shapes only, and the fixture
 * that implements them in `dsa-fixture.ts` carries invented questions, paths and companies.
 */

export type DsaMode = "learning" | "interview";

export type DsaReasonCode = "selected" | "overdue_revision" | "in_progress" | "weak_module" | "uncovered_module" | "path_next";

export type DsaQuestionState = {
   row_id: string;
   status: string;
   revision_step: number | null;
   next_revision_due_at: string | null;
   practice_seconds_total: number | null;
   hint_depth_reached: number | null;
   solution_revealed: boolean;
   guidance_open: boolean;
};

/** One bank question in a list-shaped read. In interview mode the curriculum structure arrives as explicit nulls. */
export type DsaBankQuestion = {
   id: string;
   title: string;
   external_url: string;
   difficulty: string;
   module: string | null;
   primary_pattern: string | null;
   learning_objective: string | null;
   topic_keys: string[] | null;
   position: number | null;
   state: DsaQuestionState | null;
};

export type DsaPathRead = {
   id: string;
   mode: string;
   questions: DsaBankQuestion[];
};

export type DsaCompanyLane = {
   id: string | null;
   theme: string | null;
   why_practice: string | null;
   generic_breadth: boolean;
   questions: DsaBankQuestion[];
};

export type DsaCompanyRead = {
   id: string;
   display_name: string;
   role_scope: string;
   mode: string;
   label: string;
   research_context: string;
   reviewed_at: string;
   evidence_age_days: number;
   stale_evidence: boolean;
   lanes: DsaCompanyLane[];
};

export type DsaQueueItem = {
   question_id: string;
   title: string;
   reason_code: DsaReasonCode;
   reason: string;
   due_at: string | null;
   module: string | null;
   lane_id: string | null;
   lane_theme: string | null;
   position: number | null;
};

export type DsaQueueCompletion = {
   lens_id: string;
   solved: number;
   total: number;
};

export type DsaQueueRead = {
   ruleset_version: number;
   lens: string;
   mode: string;
   items: DsaQueueItem[];
   completion_counts: DsaQueueCompletion[];
};

export type DsaHint = {
   level: number;
   purpose: string;
   text: string;
};

export type DsaContent = {
   state: "available" | "being_written";
   content_hash: string | null;
   interview_practice_line: string | null;
   task_facts: string | null;
   examples: Record<string, unknown>[] | null;
   answer_contract: Record<string, unknown> | null;
   pattern_explanation: string | null;
   invariant: string | null;
   common_alternative: string | null;
   complexity_reasoning: string | null;
   failure_cases: Record<string, unknown>[] | null;
   stepper: Record<string, unknown> | null;
   hint_count: number;
   hints: DsaHint[];
   solution: Record<string, unknown> | null;
   followups: Record<string, unknown>[] | null;
};

export type DsaSubmission = {
   id: string;
   problem_id: string;
   language: string;
   solution_text: string;
   execution_result: string;
   runtime: string | null;
   memory: string | null;
   note: string | null;
   created_at: string;
};

export type DsaRow = {
   id: string;
   url: string;
   title: string | null;
   status: string;
   revision_step?: number | null;
   next_revision_due_at?: string | null;
   practice_seconds_total?: number | null;
   version: number;
   created_at: string;
};

export type DsaQuestionRead = {
   question: DsaBankQuestion;
   content: DsaContent | null;
   row: DsaRow | null;
   submissions: DsaSubmission[];
   assistance: Record<string, unknown>[];
   notes: Record<string, unknown>[];
   confidence: Record<string, unknown>[];
   mistakes: Record<string, unknown>[];
};

export type DsaStartOut =
   | { outcome: "created" | "existing" | "linked"; row: DsaRow; candidates: never[] }
   | { outcome: "choice_required"; row: null; candidates: { row_id: string; url: string; title: string | null; status: string; created_at: string }[] };

export type DsaRevealEvent = {
   kind: "hint_open" | "solution_reveal" | "guidance_open";
   level: number | null;
   created_at: string;
   state: DsaQuestionState;
};

/** The learner-facing report states of the question page, mapped onto what the backend actually records. */
export type DsaReportState = "not_started" | "attempted" | "solved" | "needs_revision" | "confident";

export type DsaLens =
   | { kind: "path"; id: string }
   | { kind: "company"; id: string };
