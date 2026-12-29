/**
 * The provisional v2 presentation affordances of the paste-back contract (§3.5): recognition of
 * `[stage N]` suffix tags in `gaps` entries and of exact free-Lesson code tokens in `next_steps`
 * entries. Pure derivation over untrusted pasted text: recognition never removes or edits the raw
 * string, link targets come only from platform-owned lists (the canonical stage list and the
 * reviewed free-Lesson allowlist), and malformed, out-of-range or invented tags stay plain text.
 */

import type { Position } from "@/lib/practice-workspace/types";

const CANONICAL_STAGES: Readonly<Record<"system_design" | "ml_system_design" | "low_level_design", readonly Position[]>> = {
   system_design: ["frame", "requirements", "design", "evaluate_and_scale", "depth_and_trade_offs", "follow_ups"],
   ml_system_design: ["frame", "requirements", "design", "ml_reasoning", "evaluate_and_scale", "depth_and_trade_offs", "follow_ups"],
   low_level_design: ["frame", "requirements", "object_model", "interfaces_and_contracts", "behavior_and_state", "verification", "depth_and_trade_offs", "follow_ups"],
};

const STAGE_TAG = /\[stage ([1-9][0-9]*)]$/;

export interface StageTagRef {
   /** The 1-based canonical stage number of the tag. */
   stageNumber: number;
   position: Position;
   /** The entry text with the tag still present — recognition never edits the raw string. */
   raw: string;
}

/**
 * Recognize a stage reference only as a final suffix `[stage N]` after trimming outer whitespace:
 * lowercase `stage`, one space, a nonzero decimal without leading zeroes. In-range means N is a
 * stage number of the attempt category's canonical list. Anything else is no reference.
 */
export function deriveStageTag(entry: string, category: "system_design" | "ml_system_design" | "low_level_design"): StageTagRef | null {
   const match = STAGE_TAG.exec(entry.trim());
   if (!match) return null;
   const stageNumber = Number.parseInt(match[1], 10);
   const spine = CANONICAL_STAGES[category];
   if (!Number.isSafeInteger(stageNumber) || stageNumber < 1 || stageNumber > spine.length) return null;
   return { stageNumber, position: spine[stageNumber - 1], raw: entry };
}

export interface LessonTokenRef {
   code: string;
   /** The exact token index in the whitespace split, so the presentation can reassemble the entry. */
   tokenIndex: number;
}

/**
 * Recognize a Lesson reference only as a whitespace-delimited token exactly and case-sensitively
 * equal to a code in the allowlist. No punctuation is stripped and no fuzzy matching is used;
 * at most one token per entry is meaningful, but recognition reports the first match.
 */
export function deriveLessonToken(entry: string, allowlist: readonly { code: string }[]): LessonTokenRef | null {
   if (allowlist.length === 0) return null;
   const codes = new Set(allowlist.map((lesson) => lesson.code));
   const tokens = entry.trim().split(/\s+/);
   for (let index = 0; index < tokens.length; index += 1) {
      if (codes.has(tokens[index])) return { code: tokens[index], tokenIndex: index };
   }
   return null;
}
