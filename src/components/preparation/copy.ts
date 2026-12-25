/**
 * The preparation surfaces' honest phrasing. Nothing here scores or ranks the person: evidence is reported as it
 * is, missing evidence is unknown, and a machine-readable reason is always rendered as a plain explanation.
 */

import type { PlanAction, PlanReasonCode, RecommendationReasonCode } from "@/lib/preparation/types";

export const REASON_TEXT: Record<RecommendationReasonCode | PlanReasonCode, string> = {
   unattempted_in_current_track: "not yet attempted in your current track",
   weak_dimension_evidence: "your recent evidence is weak here",
   mistake_revision_due: "a mistake revision is due",
   category_balance: "balances your recent practice across categories",
   interview_date_proximity: "your interview date is close",
   low_self_reported_confidence: "you marked low confidence here",
   in_progress: "already in progress",
   due_revision_before_interview: "due before your interview date",
   goal_progress_shortfall: "your weekly goal is not yet met",
   profile_incomplete_default: "a starting point while your profile is incomplete",
   not_enough_evidence: "there is not enough evidence yet to say more",
};

export const ACTION_TEXT: Record<PlanAction, string> = {
   revise_mistake: "Revise a mistake",
   practice_problem: "Practice a Problem",
   complete_catalog_item: "Continue reading",
   external_coding: "External coding practice",
   mock_session: "Mock interview",
   review_note: "Review a note",
   confidence_check: "Check in on your confidence",
};

/** Evidence states in the contract's own vocabulary — never mastery, never a score. */
export const EVIDENCE_STATE_TEXT = {
   weak: "Weak signal",
   observed_no_weak_signal: "No weak signal observed",
   not_enough_evidence: "Not enough evidence",
} as const;
