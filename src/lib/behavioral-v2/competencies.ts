import type { Competency, Framework } from "./types";

/** General taxonomy v0 (specs `behavioral-v2/spec.md` §3). Adding or removing an ID is a reviewed change. */
export const GENERAL_COMPETENCIES: readonly Competency[] = [
   ["ownership", "Ownership and accountability"],
   ["delivering-results", "Delivering results under constraints"],
   ["technical-judgment", "Technical judgment and trade-offs"],
   ["problem-solving-with-data", "Diagnosing problems with data and evidence"],
   ["customer-focus", "Customer and user focus"],
   ["disagreement-and-conflict", "Disagreement, conflict and commitment"],
   ["influence-without-authority", "Leading and influencing without authority"],
   ["navigating-ambiguity", "Navigating ambiguity"],
   ["collaboration", "Collaboration across teams and disciplines"],
   ["developing-others", "Mentoring and developing others"],
   ["learning-from-failure", "Learning from mistakes and failure"],
   ["responsible-judgment", "Ethics, responsibility and integrity"],
   ["communication", "Communicating complex ideas"],
   ["prioritization", "Prioritization and focus"],
].map(([id, label]) => ({ framework: "general" as const, id, label }));

export const FRAMEWORK_LABELS: Record<Framework, string> = {
   general: "General",
   amazon_lp: "Amazon Leadership Principles",
   google: "Googleyness & Leadership",
};

/** A group's stable ID is the shared stem of its P7 `question_id`s without the `-NN` suffix (spec §3, OB-11). */
export function stemOf(questionIds: readonly string[]): string | null {
   const stems = new Set(questionIds.map((id) => id.replace(/-\d{2}$/, "")));
   return stems.size === 1 ? [...stems][0] : null;
}

export const COMPETENCY_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
