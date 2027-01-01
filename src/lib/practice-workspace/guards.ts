/**
 * Runtime response guards for the routes the T13 screens read (spec §6.3, the frozen M1 manifest). A body is trusted as
 * attempt state only when every member the screens use has the frozen type; anything else is `malformed` and never becomes
 * state. Hand-written on purpose: the frontend adds no schema library for this, and each guard checks only what a screen
 * reads, so an additive backend field does not break it. Later tasks add the guards for the routes they read.
 */

import type {
   AssumptionOut,
   AttemptDetailOut,
   AttemptListItem,
   AttemptComparisonOut,
   AttemptListPage,
   AttemptOut,
   ChallengeOut,
   ClarificationRevealOut,
   ConsentOut,
   ConsentDocumentStatus,
   ConsentStatusOut,
   DiagramOut,
   HintOut,
   HistoryEventOut,
   PromptCalloutBlock,
   PromptMarkdownBlock,
   ReferenceOut,
   ReferenceRubricOut,
   RevealedClarificationOut,
   SelfReviewOut,
   SubmitOut,
   StageStatusOut,
   StageWorkOut,
   TombstoneOut,
   CheckOut,
   CheckQuestionOut,
   EvaluationBudgetOut,
   EvaluationOut,
   EvaluationResultOut,
   NudgeOut,
   TranscriptEventOut,
   TranscriptOut,
   TranscriptPendingOut,
   TurnOut,
} from "./types";

type Rec = Record<string, unknown>;

const isRec = (value: unknown): value is Rec => typeof value === "object" && value !== null && !Array.isArray(value);
const isStr = (value: unknown): value is string => typeof value === "string";
const isNum = (value: unknown): value is number => typeof value === "number" && Number.isFinite(value);
const isBool = (value: unknown): value is boolean => typeof value === "boolean";
const isNullable = <T>(check: (value: unknown) => value is T) => (value: unknown): value is T | null => value === null || check(value);
const oneOf = <T extends string>(values: readonly T[]) => (value: unknown): value is T => typeof value === "string" && (values as readonly string[]).includes(value);
const arrayOf = <T>(check: (value: unknown) => value is T) => (value: unknown): value is T[] => Array.isArray(value) && value.every(check);

export const POSITIONS = [
   "frame",
   "requirements",
   "design",
   "ml_reasoning",
   "evaluate_and_scale",
   "depth_and_trade_offs",
   "follow_ups",
   "object_model",
   "interfaces_and_contracts",
   "behavior_and_state",
   "verification",
] as const;
const STAGE_STATUSES = ["not_started", "in_progress", "done", "skipped"] as const;
const ATTEMPT_STATUSES = ["active", "submitted", "evaluating", "evaluated", "evaluation_failed", "ended_by_reveal", "abandoned"] as const;
const SENIORITIES = ["junior", "mid", "senior", "staff", "principal"] as const;
const CONSENT_STATES = ["accepted", "required", "outdated"] as const;

const isPosition = oneOf(POSITIONS);
const isStringMap = (value: unknown): value is Record<string, string> => isRec(value) && Object.values(value).every(isStr);

export function isStageWork(body: unknown): body is StageWorkOut {
   return isRec(body) && isPosition(body.position) && oneOf(STAGE_STATUSES)(body.status) && isNum(body.version) && isStringMap(body.fields) && isStr(body.updated_at);
}

const isStageStatusOut = (value: unknown): value is StageStatusOut => isRec(value) && isPosition(value.position) && oneOf(STAGE_STATUSES)(value.status) && isNum(value.version);

const isPracticeFormat = (value: unknown): value is "guided" | "interview" => value === "guided" || value === "interview";

/** The additive interview timer, validated when present: an older backend revision serves no timer fields at all. */
const isInterviewTimer = (value: unknown): boolean =>
   isRec(value) &&
   isNum(value.time_limit_minutes) &&
   isStr(value.started_at) &&
   isStr(value.expires_at) &&
   isNum(value.remaining_ms) &&
   typeof value.expired === "boolean" &&
   typeof value.finished_over_time === "boolean" &&
   typeof value.paused === "boolean" &&
   isNum(value.paused_ms);

const isChangedConstraint = (value: unknown): boolean => isRec(value) && (value.state === "pending" || value.state === "released" || value.state === "unavailable") && isNum(value.release_after_ms);

/** The additive format/timer members are optional on the wire only because an older backend revision omits them; when present they must be whole. */
function formatMembers(body: Record<string, unknown>): boolean {
   if (body.practice_format !== undefined && !isPracticeFormat(body.practice_format)) return false;
   if (body.timer !== undefined && body.timer !== null && !isInterviewTimer(body.timer)) return false;
   if (body.changed_constraint !== undefined && body.changed_constraint !== null && !isChangedConstraint(body.changed_constraint)) return false;
   return true;
}

export function isAttempt(body: unknown): body is AttemptOut {
   return (
      isRec(body) &&
      isStr(body.id) &&
      isStr(body.content_id) &&
      (body.category === "system_design" || body.category === "ml_system_design" || body.category === "low_level_design") &&
      (body.mode === "self" || body.mode === "ai") &&
      oneOf(SENIORITIES)(body.target_seniority) &&
      oneOf(ATTEMPT_STATUSES)(body.status) &&
      arrayOf(isPosition)(body.spine) &&
      arrayOf(isStageStatusOut)(body.stages) &&
      isNum(body.diagram_version) &&
      isNum(body.version) &&
      isStr(body.created_at) &&
      isStr(body.updated_at) &&
      formatMembers(body)
   );
}

const isChallenge = (value: unknown): value is ChallengeOut =>
   isRec(value) &&
   isStr(value.title) &&
   Array.isArray(value.prompt) &&
   value.prompt.every(isRec) &&
   arrayOf((stage: unknown): stage is { position: string } => isRec(stage) && isPosition(stage.position) && isStr(stage.title) && isNum(stage.hints_available))(value.stages) &&
   arrayOf((entry: unknown): entry is { clarification_id: string } => isRec(entry) && isStr(entry.clarification_id) && isStr(entry.title))(value.clarifications);

const isRevealed = (value: unknown): value is RevealedClarificationOut =>
   isRec(value) && isStr(value.event_id) && isStr(value.clarification_id) && isStr(value.title) && isStr(value.answer) && isStr(value.revealed_at);

const isHistoryEvent = (value: unknown): value is HistoryEventOut =>
   isRec(value) &&
   isStr(value.event_id) &&
   isNum(value.seq) &&
   isNullable(isPosition)(value.position) &&
   oneOf(["clarification_reveal", "assumption_declared", "self_question", "hint_authored"] as const)(value.kind) &&
   isStr(value.text) &&
   isStr(value.created_at);

export function isAttemptDetail(body: unknown): body is AttemptDetailOut {
   return (
      isAttempt(body) &&
      isRec(body) &&
      arrayOf(isStageWork)(body.stage_work) &&
      isNullable(isChallenge)(body.challenge) &&
      arrayOf(isRevealed)(body.revealed_clarifications) &&
      arrayOf(isHistoryEvent)(body.history)
   );
}

const isListItem = (value: unknown): value is AttemptListItem =>
   isRec(value) &&
   isStr(value.id) &&
   isStr(value.content_id) &&
   (value.mode === "self" || value.mode === "ai") &&
   oneOf(SENIORITIES)(value.target_seniority) &&
   oneOf(ATTEMPT_STATUSES)(value.status) &&
   isNum(value.stages_done) &&
   isNum(value.stages_total) &&
   isStr(value.updated_at) &&
   (value.practice_format === undefined || isPracticeFormat(value.practice_format)) &&
   isNullable(isStr)(value.submitted_at) &&
   (value.rubric_version === undefined || isNullable(isStr)(value.rubric_version));

export function isAttemptListPage(body: unknown): body is AttemptListPage {
   return isRec(body) && arrayOf(isListItem)(body.items) && isNullable(isStr)(body.next_cursor);
}

export function isHint(body: unknown): body is HintOut {
   return isRec(body) && isPosition(body.position) && isStr(body.event_id) && isStr(body.text) && isNum(body.hints_used) && isNum(body.hints_available);
}

export function isClarificationReveal(body: unknown): body is ClarificationRevealOut {
   return isRec(body) && isStr(body.event_id) && isStr(body.clarification_id) && isStr(body.title) && isStr(body.answer) && isBool(body.already_revealed);
}

export function isAssumption(body: unknown): body is AssumptionOut {
   return isRec(body) && isStr(body.event_id);
}

const isConsentDocument = (value: unknown): value is ConsentDocumentStatus =>
   isRec(value) &&
   oneOf(CONSENT_STATES)(value.state) &&
   isNullable(isStr)(value.required_version) &&
   isNullable(isStr)(value.accepted_version) &&
   isNullable(isStr)(value.accepted_at) &&
   isNullable(isStr)(value.withdrawn_at);

export function isConsentStatus(body: unknown): body is ConsentStatusOut {
   return isRec(body) && isConsentDocument(body.practice_data) && isConsentDocument(body.practice_ai);
}

export function isConsentOut(body: unknown): body is ConsentOut {
   return isRec(body) && isStr(body.document_id) && isStr(body.document_version) && isStr(body.accepted_at) && isNullable(isStr)(body.withdrawn_at);
}

const isGraphShape = (value: unknown): boolean =>
   isRec(value) && value.schema === "in.arch-graph/1" && Array.isArray(value.nodes) && Array.isArray(value.edges) && Array.isArray(value.boundaries) && [value.nodes, value.edges, value.boundaries].every((list) => (list as unknown[]).every(isRec));

const isTombstone = (value: unknown): value is TombstoneOut =>
   isRec(value) && isStr(value.id) && oneOf(["node", "edge", "boundary"] as const)(value.kind) && isStr(value.group) && isNum(value.deleted_at_version) && isRec(value.element);

/** `GET` and `PUT .../diagram` (T14): the version, the graph and the tombstones are read; elements are checked one by one when drafted. */
export function isDiagram(body: unknown): body is DiagramOut {
   if (!isRec(body)) return false;
   return (
      isNum(body.version) &&
      body.version >= 1 &&
      isGraphShape(body.graph) &&
      (body.layout === null || isRec(body.layout)) &&
      isStr(body.graph_hash) &&
      isStr(body.topology_hash) &&
      Array.isArray(body.structure_findings) &&
      arrayOf(isTombstone)(body.tombstones)
   );
}

/** `GET .../changed-constraint/baseline` (screen 7): the frozen pre-release drawing and stage words. */
export function isChangedConstraintBaseline(body: unknown): body is import("./types").ChangedConstraintBaselineOut {
   if (!isRec(body)) return false;
   if (!isGraphShape(body.graph) || !isStr(body.graph_hash) || !isStr(body.topology_hash) || !isRec(body.stage_fields)) return false;
   return Object.values(body.stage_fields).every((fields) => isRec(fields) && Object.values(fields).every((field) => typeof field === "string"));
}

// --- T15: submit, reference comparison and self-review ---------------------------------------------------------------

const MARKS = ["met", "partly", "not_yet"] as const;
const isMarkdownBlock = (value: unknown): value is PromptMarkdownBlock => isRec(value) && value.type === "markdown" && isStr(value.text);
/** The canonical blocks only (A-04): markdown, or a callout of markdown. Any other shape is malformed, never rendered. */
export const isBlock = (value: unknown): value is PromptMarkdownBlock | PromptCalloutBlock =>
   isMarkdownBlock(value) || (isRec(value) && value.type === "callout" && oneOf(["note", "tip", "warning"] as const)(value.kind) && arrayOf(isMarkdownBlock)(value.children));

export function isSelfReview(body: unknown): body is SelfReviewOut {
   return isRec(body) && isStr(body.dimension_id) && oneOf(MARKS)(body.mark) && isNullable(isStr)(body.note) && isNum(body.version);
}

const isRubric = (value: unknown): value is ReferenceRubricOut =>
   isRec(value) &&
   isStr(value.dimension_id) &&
   isStr(value.title) &&
   isNullable(isPosition)(value.stage) &&
   isNullable(arrayOf(isBlock))(value.bar) &&
   arrayOf(isBlock)(value.strong_evidence) &&
   arrayOf(isBlock)(value.weak_evidence) &&
   isNullable(isSelfReview)(value.self_review);

export function isReference(body: unknown): body is ReferenceOut {
   return (
      isRec(body) &&
      (body.plan === "free" || body.plan === "premium") &&
      arrayOf((section: unknown): section is ReferenceOut["sections"][number] => isRec(section) && isStr(section.kind) && isStr(section.title) && arrayOf(isBlock)(section.body))(body.sections) &&
      arrayOf(isRubric)(body.rubric)
   );
}

// --- M2: interviewer turns, model nudges, stage checks and evaluation metadata -------------------------------------

export function isEvaluation(body: unknown): body is EvaluationOut {
   return (
      isRec(body) &&
      oneOf(["queued", "waiting_for_capacity", "running", "completed", "failed", "cancelled"] as const)(body.state) &&
      (body.completeness === null || body.completeness === "complete" || body.completeness === "partial") &&
      isNullable(isStr)(body.feedback_id) &&
      isNullable(isStr)(body.error_code) &&
      isRec(body.retry) &&
      isBool(body.retry.allowed) &&
      isNum(body.retry.remaining) &&
      isNullable(isNum)(body.poll_after_seconds) &&
      isStr(body.updated_at)
   );
}

export function isEvaluationBudget(body: unknown): body is EvaluationBudgetOut {
   return (
      isRec(body) &&
      isNum(body.input_tokens) &&
      isNum(body.input_limit) &&
      isBool(body.near_limit) &&
      isBool(body.split_required) &&
      isBool(body.can_evaluate) &&
      (body.input_infeasible === undefined || isBool(body.input_infeasible)) &&
      (body.attempt_budget_exceeded === undefined || isBool(body.attempt_budget_exceeded)) &&
      (body.budget_shortening_can_fit === undefined || isBool(body.budget_shortening_can_fit)) &&
      (body.final_evaluation_monthly_used === undefined || isNum(body.final_evaluation_monthly_used)) &&
      (body.final_evaluation_monthly_limit === undefined || isNum(body.final_evaluation_monthly_limit)) &&
      (body.final_evaluation_monthly_resets_at === undefined || isStr(body.final_evaluation_monthly_resets_at)) &&
      (body.final_evaluation_monthly_exhausted === undefined || isBool(body.final_evaluation_monthly_exhausted)) &&
      (body.final_evaluation_available === undefined || isBool(body.final_evaluation_available))
   );
}

const isEvaluationSignal = oneOf(["present", "partial", "absent", "not_applicable"] as const);
const isEvaluationLevel = oneOf(["not_yet_shown", "partly_shown", "clearly_shown"] as const);

const isEvaluationReasoning = (value: unknown): value is EvaluationResultOut["dimensions"][number]["reasoning"] =>
   isRec(value) &&
   isEvaluationSignal(value.states_choice) &&
   isEvaluationSignal(value.links_to_requirement_or_assumption) &&
   isEvaluationSignal(value.names_alternative) &&
   isEvaluationSignal(value.states_trade_off_cost) &&
   isEvaluationSignal(value.addresses_failure_or_operation) &&
   isEvaluationSignal(value.adapts_to_changed_constraint);

/** The flat §6.4 locator exactly as the contract declares it: surface is required, every other field is
    nullable (an event can have no stage; a diagram source can have no field). Null is absent — whether the
    locator is complete enough to act on is a presentation decision, not a wire-validity one. */
function isShowInAnswer(body: unknown): boolean {
   if (!isRec(body)) return false;
   if (!oneOf(["stage", "diagram", "conversation"] as const)(body.surface)) return false;
   return (
      isNullable(isStr)(body.position) &&
      isNullable(isStr)(body.field) &&
      (body.element_kind === null || body.element_kind === undefined || oneOf(["node", "edge", "boundary"] as const)(body.element_kind)) &&
      isNullable(isStr)(body.element_id) &&
      isNullable(isStr)(body.event_id)
   );
}


const isEvaluationEvidence = (value: unknown): value is EvaluationResultOut["dimensions"][number]["evidence"][number] =>
   isRec(value) && isStr(value.source_id) && isStr(value.quote) && isNullable(isStr)(value.alias) &&
   (value.show_in_answer === undefined || value.show_in_answer === null || isShowInAnswer(value.show_in_answer));

const isEvaluationDimension = (value: unknown): value is EvaluationResultOut["dimensions"][number] =>
   isRec(value) &&
   isStr(value.dimension_id) &&
   oneOf(["assessed", "ambiguous", "unassessable"] as const)(value.status) &&
   isNullable(isEvaluationLevel)(value.level) &&
   isEvaluationReasoning(value.reasoning) &&
   arrayOf(isEvaluationEvidence)(value.evidence) &&
   arrayOf(isStr)(value.open_questions) &&
   isStr(value.comment) &&
   (value.support === undefined || oneOf(["not_shown", "no_help_used", "before_help", "after_help", "both", "not_known"] as const)(value.support)) &&
   (value.display_label === undefined || isNullable(isStr)(value.display_label)) &&
   (value.dimension === undefined || isNullable(isStr)(value.dimension));

function isEvaluationReference(body: unknown): boolean {
   return isRec(body) && isStr(body.content_id) && oneOf(["lesson", "knowledge", "problem"] as const)(body.type) && isStr(body.slug) && isStr(body.title) && oneOf(["free", "premium"] as const)(body.access);
}

/* Every additive §6.4/§7 field is optional at the boundary: an older backend revision omits them, and a
   malformed additive entry must not invalidate the validated evaluation it rides on. An invalid present
   value still fails the read — garbage is not absence. */
export function isEvaluationHistoryItem(body: unknown): boolean {
   return (
      isRec(body) &&
      isStr(body.feedback_id) &&
      isNum(body.generation) &&
      oneOf(["complete", "partial"] as const)(body.completeness) &&
      isStr(body.rubric_version) &&
      isStr(body.created_at) &&
      isBool(body.superseded)
   );
}

export function isEvaluationHistory(body: unknown): body is import("./types").EvaluationHistoryOut {
   return isRec(body) && Array.isArray(body.items) && body.items.every(isEvaluationHistoryItem);
}

function isEvaluationAssistance(body: unknown): boolean {
   return isRec(body) && isNum(body.authored_hints) && isNum(body.model_nudges) && isNum(body.interviewer_replies) && isNum(body.stage_checks) && isNum(body.clarification_reveals) && isNum(body.adaptive_followups);
}

function isEvaluationProvenance(body: unknown): boolean {
   return isRec(body) && arrayOf(isStr)(body.learner_sources) && arrayOf(isStr)(body.excluded_assistance_sources) && arrayOf(isStr)(body.excluded_non_evidence_sources) && arrayOf(isStr)(body.clarification_answers);
}

function isAdditiveResultFields(body: Record<string, unknown>): boolean {
   return (
      (body.created_at === undefined || isStr(body.created_at)) &&
      (body.superseded === undefined || isBool(body.superseded)) &&
      (body.ordered_next_steps === undefined || (Array.isArray(body.ordered_next_steps) && body.ordered_next_steps.every((step) => isRec(step) && isStr(step.dimension_id) && isStr(step.text)))) &&
      (body.level_counts === undefined || (isRec(body.level_counts) && isNum(body.level_counts.clearly_shown) && isNum(body.level_counts.partly_shown) && isNum(body.level_counts.not_yet_shown) && isNum(body.level_counts.ambiguous) && isNum(body.level_counts.unassessable))) &&
      (body.seniority_expectation === undefined || body.seniority_expectation === null || (isRec(body.seniority_expectation) && isStr(body.seniority_expectation.seniority) && (body.seniority_expectation.presentation_label === null || isStr(body.seniority_expectation.presentation_label)) && isStr(body.seniority_expectation.text))) &&
      (body.read_next === undefined || (Array.isArray(body.read_next) && body.read_next.every(isEvaluationReference))) &&
      (body.practice_next === undefined || (Array.isArray(body.practice_next) && body.practice_next.every(isEvaluationReference))) &&
      (body.assistance === undefined || isEvaluationAssistance(body.assistance)) &&
      (body.evidence_provenance === undefined || isEvaluationProvenance(body.evidence_provenance)) &&
      (body.finished_over_time === undefined || isBool(body.finished_over_time))
   );
}

export function isEvaluationResult(body: unknown): body is EvaluationResultOut {
   return (
      isRec(body) &&
      isStr(body.feedback_id) &&
      isNum(body.generation) &&
      oneOf(["complete", "partial"] as const)(body.completeness) &&
      isStr(body.rubric_version) &&
      arrayOf(isEvaluationDimension)(body.dimensions) &&
      isRec(body.overall) &&
      arrayOf(isStr)(body.overall.strengths) &&
      arrayOf(isStr)(body.overall.next_steps) &&
      isAdditiveResultFields(body)
   );
}

const isCheckRef = (value: unknown): value is import("./types").CheckRefOut =>
   isRec(value) && oneOf(["node", "edge", "boundary"] as const)(value.kind) && isStr(value.alias) && isStr(value.element_id) && isStr(value.snapshot_id);

const isInterviewer = (value: unknown): value is import("./types").InterviewerOut =>
   isRec(value) && isStr(value.move) && isStr(value.message) && arrayOf(isCheckRef)(value.refs) && Array.isArray(value.coverage) && value.coverage.every(isStringMap);

export function isTurn(body: unknown): body is TurnOut {
   return isRec(body) && arrayOf(isStr)(body.event_ids) && isRec(body.counters) && isRec(body.limits) && isNullable(isInterviewer)(body.interviewer);
}

export function isNudge(body: unknown): body is NudgeOut {
   return isRec(body) && isPosition(body.position) && isStr(body.event_id) && isStr(body.text) && isNum(body.nudges_used) && isNum(body.nudges_limit);
}

const isCheckQuestion = (value: unknown): value is CheckQuestionOut =>
   isRec(value) &&
   oneOf(["gap", "probe", "ambiguous"] as const)(value.kind) &&
   isStr(value.text) &&
   isRec(value.basis) &&
   oneOf(["coverage_item", "structure_finding", "contradiction"] as const)(value.basis.kind) &&
   isStr(value.basis.id) &&
   arrayOf(isCheckRef)(value.refs) &&
   isNullable(isStr)(value.source_id);

export function isCheck(body: unknown): body is CheckOut {
   return isRec(body) && isStr(body.feedback_id) && isPosition(body.position) && isStr(body.snapshot_id) && isBool(body.stale) && arrayOf(isCheckQuestion)(body.questions) && isStr(body.summary);
}


const isTranscriptEvent = (value: unknown): value is TranscriptEventOut =>
   isRec(value) &&
   isStr(value.event_id) &&
   isNum(value.seq) &&
   isNullable(isPosition)(value.position) &&
   oneOf(["learner", "interviewer", "stage_check", "followup_posed"] as const)(value.kind) &&
   isStr(value.text) &&
   isStr(value.created_at) &&
   isNullable(isInterviewer)(value.interviewer) &&
   isNullable(isCheck)(value.check);

const isTranscriptPending = (value: unknown): value is TranscriptPendingOut =>
   isRec(value) &&
   isNullable(isPosition)(value.position) &&
   oneOf(["interviewer_turn", "model_nudge", "stage_check", "interrupted"] as const)(value.kind) &&
   isStr(value.started_at);

export function isTranscript(body: unknown): body is TranscriptOut {
   return isRec(body) && arrayOf(isTranscriptEvent)(body.events) && arrayOf(isTranscriptPending)(body.pending);
}

export function isSubmit(body: unknown): body is SubmitOut {
   return isRec(body) && (body.status === "submitted" || body.status === "evaluating") && isStr(body.submission_snapshot_id) && (body.evaluation === null || isEvaluation(body.evaluation));
}


/* A-19/B1 comparison: hidden material is absent by shape, and one malformed row rejects the whole comparison. */
const cmpTransitions = ["stronger", "same", "weaker", "unclear", "not_comparable"] as const;
const cmpStates = ["stronger", "same", "weaker", "unclear", "not_comparable", "mixed"] as const;
const cmpSupport = ["not_shown", "no_help_used", "before_help", "after_help", "both", "not_known"] as const;

function isCmpCounts(body: unknown): boolean {
   return isRec(body) && isNum(body.stronger) && isNum(body.same) && isNum(body.weaker) && isNum(body.unclear) && isNum(body.not_comparable);
}

function isCmpFinalSide(body: unknown): boolean {
   return isRec(body) && oneOf(["assessed", "ambiguous", "unassessable", "missing"] as const)(body.status) && isNullable(isEvaluationLevel)(body.level) && oneOf(cmpSupport)(body.support);
}

function isCmpSelfSide(body: unknown): boolean {
   return isRec(body) && (body.mark === null || oneOf(["met", "partly", "not_yet"] as const)(body.mark)) && isBool(body.present);
}

function isCmpFinalFamily(body: unknown): boolean {
   return (
      isRec(body) &&
      oneOf(cmpStates)(body.state) &&
      (body.reason === null || body.reason === "evaluator_changed") &&
      isCmpCounts(body.counts) &&
      arrayOf(
         (unit): unit is import("./types").ComparisonFinalUnitOut =>
            isRec(unit) &&
            isStr(unit.dimension_id) &&
            isStr(unit.display_label) &&
            isCmpFinalSide(unit.earlier) &&
            isCmpFinalSide(unit.later) &&
            oneOf(cmpTransitions)(unit.transition)
      )(body.units)
   );
}

function isCmpSelfFamily(body: unknown): boolean {
   return (
      isRec(body) &&
      oneOf(cmpStates)(body.state) &&
      body.reason === null &&
      isCmpCounts(body.counts) &&
      arrayOf(
         (unit): unit is import("./types").ComparisonSelfReviewUnitOut =>
            isRec(unit) &&
            isStr(unit.dimension_id) &&
            isStr(unit.display_label) &&
            isCmpSelfSide(unit.earlier) &&
            isCmpSelfSide(unit.later) &&
            oneOf(cmpTransitions)(unit.transition)
      )(body.units)
   );
}

function isCmpEvaluationContext(body: unknown): boolean {
   return isRec(body) && isStr(body.feedback_id) && isNum(body.generation) && oneOf(["complete", "partial"] as const)(body.completeness) && isStr(body.created_at) && isEvaluationAssistance(body.assistance);
}

function isCmpAttemptContext(body: unknown): boolean {
   return (
      isRec(body) &&
      isStr(body.id) &&
      isStr(body.content_id) &&
      isNullable(isStr)(body.problem_title) &&
      oneOf(["system_design", "ml_system_design", "low_level_design"] as const)(body.category) &&
      oneOf(["self", "ai"] as const)(body.mode) &&
      oneOf(["guided", "interview"] as const)(body.practice_format) &&
      oneOf(ATTEMPT_STATUSES)(body.status) &&
      isStr(body.created_at) &&
      isNullable(isStr)(body.submitted_at) &&
      isBool(body.finished_over_time) &&
      (body.final_evaluation === null || isCmpEvaluationContext(body.final_evaluation)) &&
      isNullable(isStr)(body.self_review_updated_at)
   );
}

export function isAttemptComparison(body: unknown): body is AttemptComparisonOut {
   return (
      isRec(body) &&
      body.schema === "in.practice-attempt-comparison/1" &&
      oneOf(SENIORITIES)(body.target_seniority) &&
      isStr(body.rubric_version) &&
      isCmpAttemptContext(body.earlier_attempt) &&
      isCmpAttemptContext(body.later_attempt) &&
      isBool(body.prior_exposure_recorded) &&
      arrayOf(
         (skill): skill is import("./types").ComparisonSkillOut =>
            isRec(skill) &&
            isStr(skill.skill_label) &&
            (skill.final_evaluation === null || isCmpFinalFamily(skill.final_evaluation)) &&
            (skill.self_review === null || isCmpSelfFamily(skill.self_review))
      )(body.skills)
   );
}
