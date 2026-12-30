import { Binary, Brain, Boxes, CheckCheck, CircleDot, ClipboardCheck, Code2, Database, Gauge, GitBranch, MessageSquareText, PlugZap, Scale, ScanSearch, ShieldCheck, type LucideIcon } from "lucide-react";
import type { EvidenceState, RecommendationReasonCode } from "@/lib/preparation/types";

/** The merged S7 contract's learner-facing labels, keyed by the exact machine skill label. */
export const SKILL_LABELS: Record<string, string> = {
   problem_framing: "Framing",
   estimation_and_scale: "Sizing",
   architecture: "Architecture",
   data_and_storage: "Data and storage",
   ml_formulation: "ML formulation",
   evaluation_and_metrics: "Evaluation and metrics",
   reliability_and_operations: "Reliability",
   trade_off_reasoning: "Trade-offs",
   communication_and_structure: "Explaining",
   object_modeling: "Object modeling",
   interface_design: "Interface design",
   algorithmic_reasoning: "Algorithmic reasoning",
   correctness_reasoning: "Correctness reasoning",
   verification_reasoning: "Verification reasoning",
   implementation_quality: "Implementation quality",
};

export const SKILL_STATE_TEXT: Record<EvidenceState, string> = {
   weak: "Needs work",
   observed_no_weak_signal: "Nothing flagged",
   not_enough_evidence: "Too early to say",
};

export const S7_REASON_TEXT: Partial<Record<RecommendationReasonCode, string>> = {
   mistake_revision_due: "Mistake to revisit",
   category_balance: "Less practised kind",
   interview_date_proximity: "Interview soon",
   low_self_reported_confidence: "You felt unsure",
   unattempted_in_current_track: "New in your Track",
};

export const S7_CATEGORY_TEXT: Record<string, string> = {
   system_design: "System design",
   ml_system_design: "ML system design",
   low_level_design: "Low-level design",
};

/** The specimen's muted palette. Colour is topic identity only; every state is carried in words. */
export const HUES = ["rose", "slate", "blue", "coral", "violet", "teal"] as const;
export type SkillHue = (typeof HUES)[number];

const HUE_VARS: Record<SkillHue, { light: [string, string, string]; dark: [string, string, string] }> = {
   rose: { light: ["#814a5d", "#a8748a", "#f2e6e6"], dark: ["#d3a9b6", "#a67a8b", "#35272a"] },
   slate: { light: ["#475d73", "#72879b", "#e8eaea"], dark: ["#b0bfcc", "#7b8fa1", "#2b2f32"] },
   blue: { light: ["#695439", "#94795a", "#efe7d8"], dark: ["#cdb592", "#988261", "#332b20"] },
   coral: { light: ["#8c4a30", "#b2755a", "#f4e5da"], dark: ["#d9a68e", "#b27d66", "#382820"] },
   violet: { light: ["#625072", "#8d7c9d", "#ece6ec"], dark: ["#bfb0cb", "#9484a3", "#302a33"] },
   teal: { light: ["#525f36", "#7e8b5b", "#eaebda"], dark: ["#b7c195", "#828f63", "#2b2e20"] },
};

/** A stable visual identity for the 15 current skill rows. The overlapping specimen rows keep their approved colours; unknown future labels use neutral slate and keep their exact machine key. */
const KNOWN_HUES: Record<string, SkillHue> = {
   problem_framing: "rose",
   estimation_and_scale: "slate",
   architecture: "blue",
   data_and_storage: "coral",
   ml_formulation: "violet",
   evaluation_and_metrics: "teal",
   reliability_and_operations: "coral",
   trade_off_reasoning: "violet",
   communication_and_structure: "teal",
   object_modeling: "blue",
   interface_design: "slate",
   algorithmic_reasoning: "coral",
   correctness_reasoning: "rose",
   verification_reasoning: "teal",
   implementation_quality: "blue",
};

export function skillHue(label: string): SkillHue {
   return KNOWN_HUES[label] ?? "slate";
}

export function hueStyleForHue(hue: SkillHue): Record<string, string> {
   const [ink, mark, tint] = HUE_VARS[hue].light;
   const [darkInk, darkMark, darkTint] = HUE_VARS[hue].dark;
   return {
      "--s7-ink": ink,
      "--s7-mark": mark,
      "--s7-tint": tint,
      "--s7-dark-ink": darkInk,
      "--s7-dark-mark": darkMark,
      "--s7-dark-tint": darkTint,
   };
}

export function hueStyle(label: string): Record<string, string> {
   return hueStyleForHue(skillHue(label));
}

export const SKILL_ICONS: Record<string, LucideIcon> = {
   problem_framing: ScanSearch,
   estimation_and_scale: Gauge,
   architecture: GitBranch,
   data_and_storage: Database,
   ml_formulation: Brain,
   evaluation_and_metrics: ClipboardCheck,
   reliability_and_operations: ShieldCheck,
   trade_off_reasoning: Scale,
   communication_and_structure: MessageSquareText,
   object_modeling: Boxes,
   interface_design: PlugZap,
   algorithmic_reasoning: Binary,
   correctness_reasoning: CheckCheck,
   verification_reasoning: ClipboardCheck,
   implementation_quality: Code2,
};

export function skillIcon(label: string): LucideIcon {
   return SKILL_ICONS[label] ?? CircleDot;
}

export function skillDisplayLabel(label: string): string {
   return SKILL_LABELS[label] ?? label;
}

export const S7_HANDOFF_KEY = "in.s7-topic-handoff";

/**
 * The approved specimen's system serif, applied directly to S7 headings because the homepage typography token
 * is scoped to the homepage and the shared Progress typography stays unchanged.
 */
const S7_HEADING_FONT = '"Iowan Old Style", "Palatino Linotype", Palatino, "Book Antiqua", Georgia, serif';
export const S7_HEADING_STYLE = { fontFamily: S7_HEADING_FONT } as const;
