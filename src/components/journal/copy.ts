/**
 * The journal and conversation-plan screen's plain words. Outcomes and statuses are always labelled as
 * learner-entered (contract §11): the screen never says or implies the system knows what a company decided.
 */

import type { JournalFormat, JournalOutcome, JournalStage, PlanKind, PlanStatus } from "@/lib/preparation/types";

export const STAGE_WORDS: Record<JournalStage, string> = {
   recruiter_screen: "Recruiter screen",
   coding: "Coding",
   system_design: "System design",
   low_level_design: "Low-level design",
   behavioral: "Behavioral",
   hiring_manager: "Hiring manager",
   case_or_take_home: "Case or take-home",
   onsite_loop: "Onsite loop",
   executive: "Executive",
   other: "Other",
};

export const FORMAT_WORDS: Record<JournalFormat, string> = {
   remote_video: "Video call",
   phone: "Phone call",
   onsite: "In person",
   written_async: "Written or async",
   unknown: "Not noted",
};

/** Learner-entered words: "You noted" is part of the meaning, not decoration. */
export const OUTCOME_WORDS: Record<JournalOutcome, string> = {
   unknown: "Nothing yet",
   pending: "Waiting",
   advanced: "Next round",
   rejected: "Not moving on",
   offer: "Offer",
   withdrawn: "I stepped back",
};

export const KIND_WORDS: Record<PlanKind, string> = {
   interview_answer: "Interview answer",
   workplace_conflict: "Workplace conflict",
   feedback: "Feedback",
   negotiation: "Negotiation",
   escalation: "Escalation",
   manager_update: "Manager update",
   executive_update: "Executive update",
   high_stakes_conversation: "High-stakes conversation",
   other: "Other",
};

/** Learner-entered words. */
export const STATUS_WORDS: Record<PlanStatus, string> = {
   preparing: "Preparing",
   ready: "Ready",
   used: "Used",
   archived: "Put away",
};

export type EntryPart = {
   key: "reflection" | "questions_recalled" | "lessons" | "next_actions";
   heading: string;
   placeholder: string;
   maxLength: number;
};

export const ENTRY_PARTS: EntryPart[] = [
   { key: "reflection", heading: "What happened", placeholder: "How did it start? Where did it get hard?", maxLength: 10_000 },
   { key: "questions_recalled", heading: "Questions I remember", placeholder: "In your own words.", maxLength: 10_000 },
   { key: "lessons", heading: "What I learned", placeholder: "One line is enough.", maxLength: 6_000 },
   { key: "next_actions", heading: "What I do next", placeholder: "One small thing.", maxLength: 6_000 },
];

/** Beside the questions part, in plain words (contract §11): the entry stays private either way. */
export const QUESTIONS_NOTE = "Some companies ask you not to share their questions. This stays private. Leave out names and contact details.";

export type PlanPart = {
   key: "goal" | "opening" | "key_points" | "objections_responses" | "desired_commitment" | "audience_concerns" | "context" | "outcome_reflection";
   heading: string;
   placeholder: string;
   maxLength: number;
   /** Shown first, always present; the rest open on demand. */
   core?: boolean;
};

export const PLAN_PARTS: PlanPart[] = [
   { key: "goal", heading: "What I want from it", placeholder: "By the end, I want…", maxLength: 2_000, core: true },
   { key: "opening", heading: "How I start", placeholder: "My first sentence…", maxLength: 2_000, core: true },
   { key: "key_points", heading: "My main points", placeholder: "One on each line.", maxLength: 6_000, core: true },
   { key: "objections_responses", heading: "If they say… I say…", placeholder: "A hard question, and my answer.", maxLength: 6_000 },
   { key: "desired_commitment", heading: "What I ask for at the end", placeholder: "The next step I want.", maxLength: 2_000 },
   { key: "audience_concerns", heading: "What may worry them", placeholder: "", maxLength: 4_000 },
   { key: "context", heading: "Background", placeholder: "Facts I want close by.", maxLength: 6_000 },
   { key: "outcome_reflection", heading: "How it went", placeholder: "Write this afterwards.", maxLength: 6_000 },
];

/** What marking confidential means, in plain words — said once where the control lives, never implied elsewhere. */
export const SENSITIVITY_NOTE = "Marking this confidential changes nothing about who can see it — it is already private. It only reminds you to be careful with it.";

export const JOURNAL_ENTRY_LIMIT = 200;
export const CONVERSATION_PLAN_LIMIT = 100;
