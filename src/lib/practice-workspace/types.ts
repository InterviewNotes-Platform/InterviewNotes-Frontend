/**
 * The wire types of the frozen M1 `/me/practice` contract (P9-T06): backend `app/practice/schemas.py`, recorded in
 * `m1-contract-manifest.json`. Field names are the wire names (snake_case) so the manifest and these types agree.
 * A change here needs an owner-recorded contract amendment and a new manifest hash; `contract.test.ts` fails otherwise.
 */

export type Seniority = "junior" | "mid" | "senior" | "staff" | "principal";
export type Position =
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
export type StageStatus = "not_started" | "in_progress" | "done" | "skipped";
export type AttemptStatus = "active" | "submitted" | "evaluating" | "evaluated" | "evaluation_failed" | "ended_by_reveal" | "abandoned";
export type Mark = "met" | "partly" | "not_yet";
export type Plan = "free" | "premium" | "unknown";
export type ConsentState = "accepted" | "required" | "outdated";

// --- Attempt ---

export interface CreateAttemptIn {
   content_id: string;
   mode: "self" | "ai";
   target_seniority: Seniority;
   /** Omission means `guided`; after creation it never changes, because the allowed aids differ. */
   practice_format?: PracticeFormat;
   /** Required for interview, must be absent for guided; server bounds 5–240 minutes. */
   time_limit_minutes?: number;
   /** Mock-round activation: the round wrapper this attempt activates inside the same create transaction. */
   preparation_mock_session_id?: string;
}

export type PracticeFormat = "guided" | "interview";

/** The additive interview timer of an interview-format attempt, server time authoritative. Null on guided attempts. */
export interface InterviewTimerOut {
   time_limit_minutes: number;
   started_at: string;
   expires_at: string;
   remaining_ms: number;
   expired: boolean;
   time_exceeded_at: string | null;
   finished_over_time: boolean;
   paused: boolean;
   pause_started_at: string | null;
   pause_maximum_end_at: string | null;
   paused_ms: number;
}


/** Operational release timing of the one changed constraint; never the unreleased follow-up identity or count. */
export interface ChangedConstraintOut {
   state: "pending" | "released" | "unavailable";
   release_after_ms: number;
   due_in_ms: number | null;
   released_at: string | null;
   event_id: string | null;
}

export interface StageStatusOut {
   position: Position;
   status: StageStatus;
   version: number;
}

export interface Counters {
   turns_used: number;
   checks_used: number;
   nudges_used: number;
   hints_used: number;
}

/** What applies to the caller now; every member is null while AI is unavailable. */
export interface Limits {
   ai_attempts_remaining: number | null;
   window: "week" | "day" | "month" | null;
   resets_at: string | null;
   checks_max: number | null;
   turns_max: number | null;
   nudges_max: number | null;
}

export interface RetryInfo {
   allowed: boolean;
   remaining: number;
}

/** PROVISIONAL (M2): always null in M1. */
export interface EvaluationOut {
   state: "queued" | "waiting_for_capacity" | "running" | "completed" | "failed" | "cancelled";
   completeness: "complete" | "partial" | null;
   feedback_id: string | null;
   error_code: string | null;
   retry: RetryInfo;
   poll_after_seconds: number | null;
   updated_at: string;
}

/** M2 Decision 5: the server-derived final-evaluation input budget for one active AI attempt. Counts and booleans only. */
export interface EvaluationBudgetOut {
   input_tokens: number;
   input_limit: number;
   near_limit: boolean;
   split_required: boolean;
   can_evaluate: boolean;
   /** Additive blocker detail; absent only while an older backend revision is serving. */
   input_infeasible?: boolean;
   attempt_budget_exceeded?: boolean;
   budget_shortening_can_fit?: boolean;
   /** Additive M2 policy field; absent only while an older backend revision is serving. */
   final_evaluation_available?: boolean;
   /** Additive §6.6 factual monthly availability; absent while an older backend revision is serving. */
   final_evaluation_monthly_used?: number;
   final_evaluation_monthly_limit?: number;
   final_evaluation_monthly_resets_at?: string;
   final_evaluation_monthly_exhausted?: boolean;
}

export type EvaluationSignal = "present" | "partial" | "absent" | "not_applicable";
export type EvaluationLevel = "not_yet_shown" | "partly_shown" | "clearly_shown";

/** M2: the validated reasoning signals of one final-evaluation dimension; never a numeric score. */
export interface EvaluationReasoningOut {
   states_choice: EvaluationSignal;
   links_to_requirement_or_assumption: EvaluationSignal;
   names_alternative: EvaluationSignal;
   states_trade_off_cost: EvaluationSignal;
   addresses_failure_or_operation: EvaluationSignal;
   adapts_to_changed_constraint: EvaluationSignal;
}

/** §6.4: where one already validated evidence source sits in the learner's own answer, server-derived.
    Missing or unmappable attribution is null; it never invalidates validated evidence. */
/** M2: the server-derived locator for "Show in my answer" — one flat object, exactly as backend dev serves it.
    Every field but surface is nullable in the contract (an event can have no stage; a diagram source can have
    no field): null means that part of the location is unknown, and a locator missing what a jump needs renders
    no control. */
export interface ShowInAnswerLocator {
   surface: "stage" | "diagram" | "conversation";
   position: string | null;
   field: string | null;
   element_kind: "node" | "edge" | "boundary" | null;
   element_id: string | null;
   event_id: string | null;
}

/** M2: one exact learner-text quote the server validated against the immutable submission snapshot. */
export interface EvaluationEvidenceOut {
   source_id: string;
   quote: string;
   alias: string | null;
   /** Additive §6.4 locator; absent only while an older backend revision is serving. */
   show_in_answer?: ShowInAnswerLocator | null;
}

export type EvaluationSupport = "not_shown" | "no_help_used" | "before_help" | "after_help" | "both" | "not_known";

/** M2: the learner-visible validated result of one rubric dimension. */
export interface EvaluationDimensionOut {
   dimension_id: string;
   status: "assessed" | "ambiguous" | "unassessable";
   level: EvaluationLevel | null;
   reasoning: EvaluationReasoningOut;
   evidence: EvaluationEvidenceOut[];
   /** Additive B1 support timing; absent only while an older backend revision is serving. */
   support?: EvaluationSupport;
   open_questions: string[];
   comment: string;
   /** Additive §6.4: the pinned rubric unit's authored title; null when the pinned unit is missing,
       absent while an older backend revision is serving. Null is absent. */
   display_label?: string | null;
   /** Additive §6.4: the canonical dimension vocabulary value; null when the pinned unit is missing.
       Presentation metadata, never a score. Null is absent. */
   dimension?: string | null;
}

export interface EvaluationOverallOut {
   strengths: string[];
   next_steps: string[];
}

/** §6.1: one catalog-resolved learning or practice reference. Titles, slugs and access labels come from the
    platform, never from model output; route construction is frontend presentation. */
export interface EvaluationReferenceOut {
   content_id: string;
   type: "lesson" | "knowledge" | "problem";
   slug: string;
   title: string;
   access: "free" | "premium";
}

/** §6.2: the attempt's own target-seniority expectation bar, derived server-side from the pinned Problem.
    Authored curriculum text, not model output; absent when no authored bar exists or access does not serve it. */
export interface SeniorityExpectationOut {
   seniority: string;
   presentation_label: string | null;
   text: string;
}

/** §6.4: one dimension-linked next step, ordered highest-impact first by the validated evaluation. */
export interface OrderedNextStepOut {
   dimension_id: string;
   text: string;
}

/** §6.4: presentation counts of the qualitative levels; never a score, pass mark or percentage. */
export interface LevelCountsOut {
   clearly_shown: number;
   partly_shown: number;
   not_yet_shown: number;
   ambiguous: number;
   unassessable: number;
}

/** Server-derived immutable assistance-event accounting for one evaluated attempt. Counts only. */
export interface EvaluationAssistanceOut {
   authored_hints: number;
   model_nudges: number;
   interviewer_replies: number;
   stage_checks: number;
   clarification_reveals: number;
   adaptive_followups: number;
}

/** Fixed machine-readable evidence-family separation. Presentation may use the fact, never invent hidden material. */
export interface EvaluationEvidenceProvenanceOut {
   learner_sources: string[];
   excluded_assistance_sources: string[];
   excluded_non_evidence_sources: string[];
   clarification_answers: string[];
}

/** M2: the current final-evaluation result body frozen by technical-practice decisions.md section 6.39,
    with the §6.60/§6.4 additive presentation fields. Each additive field is absent while an older backend
    revision is serving; the interface degrades to exactly the M2 surface then. */
export interface EvaluationResultOut {
   feedback_id: string;
   generation: number;
   completeness: "complete" | "partial";
   rubric_version: string;
   dimensions: EvaluationDimensionOut[];
   overall: EvaluationOverallOut;
   /** Additive §6.4: the feedback row timestamp; metadata, never a semantic improvement claim. */
   created_at?: string;
   /** Additive §6.4: whether a newer final generation exists. */
   superseded?: boolean;
   /** Additive §6.4: dimension-linked ordered next steps, at most five, highest-impact first. */
   ordered_next_steps?: OrderedNextStepOut[];
   /** Additive §6.4: server-computed level counts; presentation counts only. */
   level_counts?: LevelCountsOut;
   /** Additive §6.2: the attempt's own seniority bar; null/absent when not authored or not served. */
   seniority_expectation?: SeniorityExpectationOut | null;
   /** Additive §6.1: catalog-resolved learning references; model-selectable only from reviewed candidates. */
   read_next?: EvaluationReferenceOut[];
   /** Additive §6.1: deterministic related-Problem practice recommendations; never model output. */
   practice_next?: EvaluationReferenceOut[];
   /** Additive B1 facts; absent only while an older backend revision is serving. */
   assistance?: EvaluationAssistanceOut;
   evidence_provenance?: EvaluationEvidenceProvenanceOut;
   finished_over_time?: boolean;
}

/** §7: one immutable generation in the owner-scoped evaluation history, newest first. */
/** §7: the history list read's envelope, exactly as backend dev serves it. */
export interface EvaluationHistoryOut {
   items: EvaluationHistoryItemOut[];
}

export interface EvaluationHistoryItemOut {
   feedback_id: string;
   generation: number;
   completeness: "complete" | "partial";
   rubric_version: string;
   created_at: string;
   superseded: boolean;
}

export interface AttemptOut {
   id: string;
   content_id: string;
   category: "system_design" | "ml_system_design" | "low_level_design";
   mode: "self" | "ai";
   /** Additive format and interview state; absent only while an older backend revision is serving, which serves guided-only. */
   practice_format?: PracticeFormat;
   timer?: InterviewTimerOut | null;
   changed_constraint?: ChangedConstraintOut | null;
   target_seniority: Seniority;
   status: AttemptStatus;
   spine: Position[];
   stages: StageStatusOut[];
   diagram_version: number;
   counters: Counters;
   limits: Limits;
   newer_content_available: boolean;
   evaluation: EvaluationOut | null;
   evaluation_waived: boolean;
   version: number;
   created_at: string;
   updated_at: string;
   submitted_at: string | null;
}

export interface AttemptListItem {
   id: string;
   content_id: string;
   mode: "self" | "ai";
   /** Additive; absent only while an older backend revision is serving. */
   practice_format?: PracticeFormat;
   timer_expired?: boolean;
   finished_over_time?: boolean;
   target_seniority: Seniority;
   status: AttemptStatus;
   stages_done: number;
   stages_total: number;
   updated_at: string;
   submitted_at: string | null;
   /** Additive A-19 comparison metadata; absent only while an older backend revision is serving. */
   rubric_version?: string | null;
}

export interface AttemptListPage {
   items: AttemptListItem[];
   next_cursor: string | null;
}

export interface ConsentStates {
   practice_data: ConsentState;
   practice_ai: ConsentState;
}

/** Booleans and states only; never withheld-content information. */
export interface CapabilityOut {
   practice_available: boolean;
   practice_ready: boolean;
   ai_available: boolean;
   voice_available: boolean;
   plan: Plan;
   consent: ConsentStates;
   limits: Limits | null;
   /** A-01: the seniorities the Problem targets and offers, server-derived; empty unless `practice_ready`. */
   seniorities: Seniority[];
}

// --- Stage work ---

export interface StagePatchIn {
   version: number;
   status?: StageStatus | null;
   set_fields?: Record<string, string>;
   unset_fields?: string[];
}

/** The canonical saved stage: the answer of the stage PATCH (G-01) and the resume state of the attempt detail. */
export interface StageWorkOut {
   position: Position;
   status: StageStatus;
   version: number;
   fields: Record<string, string>;
   updated_at: string;
}

export interface HintOut {
   position: Position;
   event_id: string;
   text: string;
   hints_used: number;
   hints_available: number;
}

/** M2: `{"kind":"nudge"}` on the shared hint route; no body remains the authored hint. */
export interface NudgeIn {
   kind: "nudge";
}

export interface NudgeOut {
   position: Position;
   event_id: string;
   text: string;
   nudges_used: number;
   nudges_limit: number;
}

export interface ClarificationRevealOut {
   event_id: string;
   clarification_id: string;
   title: string;
   answer: string;
   already_revealed: boolean;
}

// --- Attempt detail (G-02): saved work and the allowlisted challenge ---

export type MlSubsectionKey = "ml_objective" | "data" | "features" | "labels" | "model" | "training" | "inference";

/** A-02: one ML sub-section the pinned Problem authors; `key` is its stage field identifier, `title` a fixed label. */
export interface ChallengeSubsectionOut {
   key: MlSubsectionKey;
   title: string;
}

export interface ChallengeStageOut {
   position: Position;
   title: string;
   /** A-03: the total of the stage's authored hints released to the caller, never their text. */
   hints_available: number;
   /** A-03: how many of them the learner has been shown, from the event record (not the bounded history). */
   hints_used: number;
   /** A-02: for `ml_reasoning` only; empty elsewhere. */
   subsections: ChallengeSubsectionOut[];
}

/** A-04: the canonical prompt blocks. */
export interface PromptMarkdownBlock {
   type: "markdown";
   text: string;
}

export interface PromptCalloutBlock {
   type: "callout";
   kind: "note" | "tip" | "warning";
   children: PromptMarkdownBlock[];
}

/** The topic only; the authored answer arrives only through the reveal route. */
export interface ChallengeClarificationOut {
   clarification_id: string;
   title: string;
}

/** The challenge-facing content of the pinned Problem version, from a server-side allowlist. Never a reference or an unrevealed answer. */
export interface ChallengeOut {
   title: string;
   /** The givens only, as canonical blocks (A-04). */
   prompt: (PromptMarkdownBlock | PromptCalloutBlock)[];
   stages: ChallengeStageOut[];
   clarifications: ChallengeClarificationOut[];
}

/** A clarification the learner revealed: the only way an authored answer appears in attempt detail. */
export interface RevealedClarificationOut {
   event_id: string;
   clarification_id: string;
   title: string;
   answer: string;
   revealed_at: string;
}

export type HistoryKind = "clarification_reveal" | "assumption_declared" | "self_question" | "hint_authored";

/** Learner-visible history of an M1 attempt, ascending `seq`. M2 kinds are provisional and not frozen. */
export interface HistoryEventOut {
   event_id: string;
   seq: number;
   position: Position | null;
   kind: HistoryKind;
   text: string;
   created_at: string;
}

/** `GET /attempts/{id}` only: the attempt plus what a learner needs to resume. The list stays `AttemptListItem`. */
export interface AttemptDetailOut extends AttemptOut {
   stage_work: StageWorkOut[];
   /** Null while the authored material is withdrawn; the learner's own work stays. */
   challenge: ChallengeOut | null;
   revealed_clarifications: RevealedClarificationOut[];
   /** At most the 200 most recent learner-visible events, ascending (A-05). */
   history: HistoryEventOut[];
   /** Every learner-visible event, so truncation is never silent (A-05). */
   history_total: number;
}

/** Explicit confirmation (G-04): `confirm` must be `true`. */
export interface RevealIn {
   confirm: true;
}

export interface AssumptionIn {
   position: Position;
   text: string;
}

export interface AssumptionOut {
   event_id: string;
}

export interface TurnIn {
   text: string;
}

export interface CheckBasisOut {
   kind: "coverage_item" | "structure_finding" | "contradiction";
   id: string;
}

export interface CheckRefOut {
   kind: "node" | "edge" | "boundary";
   alias: string;
   element_id: string;
   snapshot_id: string;
}

export interface CheckQuestionOut {
   kind: "gap" | "probe" | "ambiguous";
   text: string;
   basis: CheckBasisOut;
   refs: CheckRefOut[];
   source_id: string | null;
}

export interface CheckOut {
   feedback_id: string;
   position: Position;
   snapshot_id: string;
   stale: boolean;
   questions: CheckQuestionOut[];
   summary: string;
}

/** PROVISIONAL in M1; the accepted M2 reference shape is `CheckRefOut`. */
export interface InterviewerOut {
   move: string;
   message: string;
   refs: CheckRefOut[];
   coverage: Record<string, string>[];
}

export interface TurnOut {
   event_ids: string[];
   counters: Counters;
   limits: Limits;
   interviewer: InterviewerOut | null;
}

export type TranscriptEventKind = "learner" | "interviewer" | "stage_check" | "followup_posed";

/** One stored learner-visible AI event, ascending by `seq`; authored text is re-filtered by the server on every read. */
export interface TranscriptEventOut {
   event_id: string;
   seq: number;
   position: Position | null;
   kind: TranscriptEventKind;
   text: string;
   created_at: string;
   interviewer: InterviewerOut | null;
   check: CheckOut | null;
}

export type TranscriptPendingKind = "interviewer_turn" | "model_nudge" | "stage_check" | "interrupted";

/** An unfinished keyed AI action; `interrupted` means its reservation lifetime has passed. */
export interface TranscriptPendingOut {
   position: Position | null;
   kind: TranscriptPendingKind;
   started_at: string;
}

/** The additive M2 transcript used to rehydrate the interviewer panel. */
export interface TranscriptOut {
   events: TranscriptEventOut[];
   pending: TranscriptPendingOut[];
}

export interface SubmitIn {
   diagram_version: number;
   stage_versions: Partial<Record<Position, number>>;
}

export interface SubmitOut {
   status: "submitted" | "evaluating";
   submission_snapshot_id: string;
   evaluation: EvaluationOut | null;
}

export interface SelfReviewIn {
   version: number;
   mark: Mark;
   note?: string | null;
}

export interface SelfReviewOut {
   dimension_id: string;
   mark: Mark;
   note: string | null;
   version: number;
}

export interface ReferenceSectionOut {
   kind: string;
   title: string;
   body: Record<string, unknown>[];
}

/** A-10: one rubric dimension the caller may self-review now; only the attempt's own seniority bar, never another's. */
export interface ReferenceRubricOut {
   dimension_id: string;
   title: string;
   /** The interview stage the dimension's evidence sits in, or null. */
   stage: Position | null;
   bar: (PromptMarkdownBlock | PromptCalloutBlock)[] | null;
   strong_evidence: (PromptMarkdownBlock | PromptCalloutBlock)[];
   weak_evidence: (PromptMarkdownBlock | PromptCalloutBlock)[];
   self_review: SelfReviewOut | null;
}

export interface ReferenceOut {
   sections: ReferenceSectionOut[];
   plan: "free" | "premium";
   /** A-10: empty whenever the caller may not address the rubric now. */
   rubric: ReferenceRubricOut[];
}

// --- Preference and consent ---

export interface PreferenceIn {
   default_seniority: Seniority | null;
   version: number | null;
}

export interface PreferenceOut {
   default_seniority: Seniority | null;
   version: number;
}

export interface ConsentIn {
   document_id: "practice-data" | "practice-ai";
   document_version: string;
}

export interface ConsentOut {
   document_id: string;
   document_version: string;
   accepted_at: string;
   withdrawn_at: string | null;
}

export type ConsentPurpose = "practice-data" | "practice-ai";

/** One purpose. `required` also covers a withdrawn or never-accepted document; `required_version` is null while the terms version is unset (fail closed). */
export interface ConsentDocumentStatus {
   state: ConsentState;
   required_version: string | null;
   accepted_version: string | null;
   accepted_at: string | null;
   withdrawn_at: string | null;
}

/** `GET /consent`: the two purposes stay separate; practice-voice (M3) is not frozen. */
export interface ConsentStatusOut {
   practice_data: ConsentDocumentStatus;
   practice_ai: ConsentDocumentStatus;
}

export interface ConsentWithdrawIn {
   document_id: ConsentPurpose;
}

/** Withdrawal stops the matching processing; it deletes nothing and recalls nothing already sent. */
export interface ConsentWithdrawOut {
   document_id: ConsentPurpose;
   withdrawn_at: string;
   consent: ConsentStates;
}

// --- Diagram: `in.arch-graph/1` and `in.arch-layout/1` ---

export type NodeType = "client" | "service" | "gateway" | "database" | "cache" | "queue" | "object_store" | "model" | "worker" | "external";
export type EdgeKind = "request" | "async_message" | "read" | "write" | "stream" | "batch";
export type BoundaryType = "region" | "tenant" | "trust" | "network" | "group";

export interface GraphNode {
   id: string;
   type: NodeType;
   subtype?: string | null;
   label?: string;
   explanation?: string;
   boundary?: string | null;
}

export interface GraphEdge {
   id: string;
   from: string;
   to: string;
   kind?: EdgeKind;
   tag?: string;
   explanation?: string;
}

export interface GraphBoundary {
   id: string;
   type: BoundaryType;
   label?: string;
}

export interface ArchGraph {
   schema: "in.arch-graph/1";
   nodes: GraphNode[];
   edges: GraphEdge[];
   boundaries: GraphBoundary[];
}

/** Finite numbers within the G-07 bounds: see `LAYOUT_BOUNDS` in `contract.ts`. The server enforces them. */
export interface Frame {
   x: number;
   y: number;
   w: number;
   h: number;
}

export interface Point {
   x: number;
   y: number;
}

export interface Viewport {
   x: number;
   y: number;
   zoom: number;
}

/** Positions only, keyed by element ID. No text; never sent to a model; never part of a hash. */
export interface ArchLayout {
   schema: "in.arch-layout/1";
   nodes?: Record<string, Frame>;
   edges?: Record<string, Point[]>;
   boundaries?: Record<string, Frame>;
   viewport?: Viewport | null;
}

export interface DiagramPutIn {
   version: number;
   graph: ArchGraph;
   layout?: ArchLayout | null;
}

export interface Finding {
   rule: string;
   severity: "info" | "warn";
   element_ids: string[];
   basis_hash: string;
   state: "fresh" | "changed" | "resolved" | "void";
}

export interface TombstoneOut {
   id: string;
   kind: "node" | "edge" | "boundary";
   group: string;
   deleted_at_version: number;
   element: Record<string, unknown>;
}

export interface DiagramOut {
   version: number;
   graph: ArchGraph;
   layout: ArchLayout | null;
   graph_hash: string;
   topology_hash: string;
   structure_findings: Finding[];
   tombstones: TombstoneOut[];
}

/** The frozen pre-release baseline (changed-constraint-baseline-read amendment): the drawing and the stage words
    exactly as the release transaction captured them. Read-only learner data; immutable by construction. As with the
    live read, the workspace only ever writes v1 graphs, so the baseline it ever meets is v1. */
export interface ChangedConstraintBaselineOut {
   graph: ArchGraph;
   graph_hash: string;
   topology_hash: string;
   stage_fields: Partial<Record<Position, Record<string, string>>>;
}

// --- Export lines (G-09): `{type, data}` per NDJSON line; each `data` is an allowlist of the learner's own data ---

export type ExportRecordType = "attempt" | "stage_work" | "diagram" | "diagram_snapshot" | "inventory_snapshot" | "submission_snapshot" | "event" | "feedback" | "self_review" | "preference" | "consent" | "timer_pause" | "practice_changed_constraint";
export type EventKind = "interviewer" | "learner" | "clarification" | "clarification_reveal" | "assumption_declared" | "self_question" | "hint_authored" | "hint_model" | "stage_check" | "followup_posed" | "reveal" | "summary";

/** The number of lines of each record type; the header announces them and the trailer repeats them. */
export type ExportCounts = Record<ExportRecordType, number>;

export interface ExportHeaderData {
   format_version: number;
   exported_at: string;
   counts: ExportCounts;
}

/** No trailer means the export is incomplete. */
export interface ExportTrailerData {
   counts: ExportCounts;
}

export interface ExportAttemptData {
   id: string;
   content_id: string;
   category: "system_design" | "ml_system_design" | "low_level_design";
   mode: "self" | "ai";
   target_seniority: Seniority;
   status: AttemptStatus;
   spine: Position[];
   counters: Counters;
   evaluation_waived: boolean;
   version: number;
   created_at: string;
   updated_at: string;
   submitted_at: string | null;
}

export interface ExportStageWorkData extends StageWorkOut {
   attempt_id: string;
}

export interface ExportDiagramData extends DiagramOut {
   attempt_id: string;
}

/** Immutable; the graph only. The alias map and the born-version map are internal and not exported. */
export interface ExportDiagramSnapshotData {
   id: string;
   attempt_id: string;
   reason: "stage_check" | "submit" | "counterfactual_baseline";
   graph: ArchGraph;
   graph_hash: string;
   topology_hash: string;
   created_at: string;
}

export interface ExportInventoryEntry {
   source_id: string;
   kind: string;
   hash: string;
   text: string;
}

export interface ExportInventorySnapshotData {
   id: string;
   attempt_id: string;
   reason: "stage_check" | "submit";
   inventory_hash: string;
   diagram_snapshot_id: string;
   entries: ExportInventoryEntry[];
   created_at: string;
}

export interface ExportSubmissionSnapshotData {
   id: string;
   attempt_id: string;
   stage_versions: Partial<Record<Position, number>>;
   stage_hashes: Partial<Record<Position, string>>;
   inventory_snapshot_id: string;
   inventory_hash: string;
   diagram_snapshot_id: string;
   created_at: string;
}

export interface ExportEventData {
   id: string;
   attempt_id: string;
   seq: number;
   position: Position | null;
   kind: EventKind;
   text: string;
   created_at: string;
   baseline_stage_fields?: Partial<Record<Position, Record<string, string>>> | null;
}

/** PROVISIONAL (M2): `result` stays opaque until the evaluation contract is frozen. */
export interface ExportFeedbackData {
   id: string;
   attempt_id: string;
   kind: "stage_check" | "final";
   position: Position | null;
   generation: number;
   completeness: "complete" | "partial";
   result: Record<string, unknown>;
   created_at: string;
}

export interface ExportSelfReviewData extends SelfReviewOut {
   attempt_id: string;
}

export interface ExportTimerPauseData {
   id: string;
   attempt_id: string;
   action: "interviewer_turn" | "stage_check";
   started_at: string;
   ended_at: string | null;
   end_reason: "completed" | "failed" | "timed_out" | "cancelled" | "interrupted" | null;
   maximum_end_at: string;
   created_at: string;
}

export interface ExportChangedConstraintData {
   attempt_id: string;
   released_at: string | null;
   followup_id: string | null;
   created_at: string;
   updated_at: string;
}

export type ExportLine =
   | { type: "header"; data: ExportHeaderData }
   | { type: "attempt"; data: ExportAttemptData }
   | { type: "stage_work"; data: ExportStageWorkData }
   | { type: "diagram"; data: ExportDiagramData }
   | { type: "diagram_snapshot"; data: ExportDiagramSnapshotData }
   | { type: "inventory_snapshot"; data: ExportInventorySnapshotData }
   | { type: "submission_snapshot"; data: ExportSubmissionSnapshotData }
   | { type: "event"; data: ExportEventData }
   | { type: "feedback"; data: ExportFeedbackData }
   | { type: "self_review"; data: ExportSelfReviewData }
   | { type: "preference"; data: PreferenceOut }
   | { type: "consent"; data: ConsentOut }
   | { type: "timer_pause"; data: ExportTimerPauseData }
   | { type: "practice_changed_constraint"; data: ExportChangedConstraintData }
   | { type: "trailer"; data: ExportTrailerData };


/* Repeat-attempt comparison (A-19/B1 read 3): deterministic evidence families, never a score or mastery scale. */
export type ComparisonTransition = "stronger" | "same" | "weaker" | "unclear" | "not_comparable";
export type ComparisonSkillState = "stronger" | "same" | "weaker" | "unclear" | "not_comparable" | "mixed";

export interface ComparisonCountsOut {
   stronger: number;
   same: number;
   weaker: number;
   unclear: number;
   not_comparable: number;
}

export interface ComparisonFinalSideOut {
   status: "assessed" | "ambiguous" | "unassessable" | "missing";
   level: EvaluationLevel | null;
   support: EvaluationSupport;
}

export interface ComparisonSelfReviewSideOut {
   mark: Mark | null;
   present: boolean;
}

export interface ComparisonFinalUnitOut {
   dimension_id: string;
   display_label: string;
   earlier: ComparisonFinalSideOut;
   later: ComparisonFinalSideOut;
   transition: ComparisonTransition;
}

export interface ComparisonSelfReviewUnitOut {
   dimension_id: string;
   display_label: string;
   earlier: ComparisonSelfReviewSideOut;
   later: ComparisonSelfReviewSideOut;
   transition: ComparisonTransition;
}

export interface ComparisonFinalFamilyOut {
   state: ComparisonSkillState;
   reason: "evaluator_changed" | null;
   counts: ComparisonCountsOut;
   units: ComparisonFinalUnitOut[];
}

export interface ComparisonSelfReviewFamilyOut {
   state: ComparisonSkillState;
   reason: null;
   counts: ComparisonCountsOut;
   units: ComparisonSelfReviewUnitOut[];
}

export interface ComparisonSkillOut {
   skill_label: string;
   final_evaluation: ComparisonFinalFamilyOut | null;
   self_review: ComparisonSelfReviewFamilyOut | null;
}

export interface ComparisonEvaluationContextOut {
   feedback_id: string;
   generation: number;
   completeness: "complete" | "partial";
   created_at: string;
   assistance: EvaluationAssistanceOut;
}

export interface ComparisonAttemptContextOut {
   id: string;
   content_id: string;
   problem_title: string | null;
   category: "system_design" | "ml_system_design" | "low_level_design";
   mode: "self" | "ai";
   practice_format: "guided" | "interview";
   status: AttemptStatus;
   created_at: string;
   submitted_at: string | null;
   finished_over_time: boolean;
   final_evaluation: ComparisonEvaluationContextOut | null;
   self_review_updated_at: string | null;
}

export interface AttemptComparisonOut {
   schema: "in.practice-attempt-comparison/1";
   target_seniority: Seniority;
   rubric_version: string;
   earlier_attempt: ComparisonAttemptContextOut;
   later_attempt: ComparisonAttemptContextOut;
   prior_exposure_recorded: boolean;
   skills: ComparisonSkillOut[];
}
