import { BarChart3, BookOpen, CircleHelp, Code2, Crosshair, MessageSquare, Mic, RotateCcw, Scale, StickyNote, Target, Umbrella, Workflow, type LucideIcon } from "lucide-react";
import type React from "react";
import type { CompletionKind } from "@/lib/preparation/types";

/** The owner-approved words for confidence levels 1–5 (30 Dec 2026): presentation only; the wire carries integers. */
export const CONFIDENCE_WORDS = ["Not at all", "A little", "Fairly", "Mostly", "Very"] as const;

/** The six counted completion kinds, in fixed contract order, with the approved plain-language labels. */
export const COMPLETION_KIND_TEXT: Record<CompletionKind, string> = {
   catalog_item_completion: "Lesson or page finished",
   quiz_attempt: "Quiz finished",
   practice_attempt: "Practice sent",
   mistake_revision: "Mistake revisited",
   external_solution: "Outside coding added",
   mock_session: "Mock interview done",
};

export const COMPLETION_KIND_ICON: Record<CompletionKind, LucideIcon> = {
   catalog_item_completion: BookOpen,
   quiz_attempt: CircleHelp,
   practice_attempt: Target,
   mistake_revision: RotateCcw,
   external_solution: Code2,
   mock_session: Mic,
};

export type TopicPresentation = {
   label: string;
   Icon: LucideIcon;
   /** Per-topic custom properties. Colour names a topic only; it never means good or bad. */
   style: React.CSSProperties;
   /** Classes for the round trail node. */
   node: string;
   /** Classes for a selected topic suggestion chip. */
   chip: string;
   /** Border colour for the row's open panel. */
   panel: string;
};

const topic = (label: string, Icon: LucideIcon, ink: string, mark: string, tint: string, darkInk: string, darkMark: string, darkTint: string): TopicPresentation => ({
   label,
   Icon,
   style: {
      "--topic-ink": ink,
      "--topic-mark": mark,
      "--topic-tint": tint,
      "--topic-ink-dark": darkInk,
      "--topic-mark-dark": darkMark,
      "--topic-tint-dark": darkTint,
   } as React.CSSProperties,
   node: "border-[var(--topic-mark)] bg-[var(--topic-tint)] text-[var(--topic-ink)] dark:border-[var(--topic-mark-dark)] dark:bg-[var(--topic-tint-dark)] dark:text-[var(--topic-ink-dark)]",
   chip: "text-[var(--topic-ink)] aria-pressed:border-[var(--topic-mark)] aria-pressed:bg-[var(--topic-tint)] dark:text-[var(--topic-ink-dark)] dark:aria-pressed:border-[var(--topic-mark-dark)] dark:aria-pressed:bg-[var(--topic-tint-dark)]",
   panel: "border-t-[var(--topic-mark)] dark:border-t-[var(--topic-mark-dark)]",
});

/** The six static client suggestions. Every other valid learner-entered key uses the neutral fallback. */
export const TOPIC_PRESENTATIONS: Record<string, TopicPresentation> = {
   requirements: topic("Requirements", Crosshair, "#814a5d", "#a8748a", "#f2e6e6", "#d3a9b6", "#a67a8b", "#35272a"),
   sizing: topic("Sizing", BarChart3, "#475d73", "#72879b", "#e8eaea", "#b0bfcc", "#7b8fa1", "#2b2f32"),
   "data flow": topic("Data flow", Workflow, "#695439", "#94795a", "#efe7d8", "#cdb592", "#988261", "#332b20"),
   failures: topic("Failures", Umbrella, "#8c4a30", "#b2755a", "#f4e5da", "#d9a68e", "#b27d66", "#382820"),
   "trade-offs": topic("Trade-offs", Scale, "#625072", "#8d7c9d", "#ece6ec", "#bfb0cb", "#9484a3", "#302a33"),
   speaking: topic("Speaking", MessageSquare, "#525f36", "#7e8b5b", "#eaebda", "#b7c195", "#828f63", "#2b2e20"),
};

const FALLBACK_TOPIC: TopicPresentation = topic("Note", StickyNote, "#475d73", "#72879b", "#e8eaea", "#b0bfcc", "#7b8fa1", "#2b2f32");

export function topicPresentation(topicKey: string | null | undefined): TopicPresentation {
   return (topicKey && Object.prototype.hasOwnProperty.call(TOPIC_PRESENTATIONS, topicKey) ? TOPIC_PRESENTATIONS[topicKey] : null) || FALLBACK_TOPIC;
}

/** One drawn confidence mark: the same line becoming less tangled, never a number, score or colour judgement. */
export function ConfidenceTone({ level, className = "" }: { level: 1 | 2 | 3 | 4 | 5; className?: string }) {
   const paths = [
      "M3 17c8-16 16 14 9 12S9 5 19 8s-2 22 6 20 2-24 12-20-5 21 3 19 5-10 9-10",
      "M3 17c7-13 13 10 8 10s0-19 11-14 0 18 8 14 3-16 10-12 3 6 9 3",
      "M3 17c6-10 10 9 16 5s6-11 12-7 6 8 18 2",
      "M3 17c8-6 14 5 23 1s14-4 23-1",
      "M3 17h46",
   ] as const;
   return (
      <svg width="52" height="34" viewBox="0 0 52 34" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
         <path d={paths[level - 1]} />
      </svg>
   );
}
