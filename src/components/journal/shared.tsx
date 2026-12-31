/**
 * Small shared pieces of the journal screen: date words, row facts, the save-state line. The date words
 * are deliberately plain — "Mon 4 Jan", "In 4 days" — the way the approved preview reads.
 */

import type { ConversationPlan, InterviewJournalEntry } from "@/lib/preparation/types";
import { OUTCOME_WORDS, STATUS_WORDS } from "./copy";

export function shortDate(iso: string | null): string {
   if (!iso) return "No date yet";
   const date = new Date(`${iso}T00:00:00Z`);
   if (Number.isNaN(date.getTime())) return "No date yet";
   return date.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}

export function longDate(iso: string | null): string {
   if (!iso) return "";
   const date = new Date(`${iso}T00:00:00Z`);
   if (Number.isNaN(date.getTime())) return "";
   return date.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
}

export function daysUntil(iso: string | null, todayIso: string): number | null {
   if (!iso) return null;
   const a = Date.parse(`${iso}T00:00:00Z`);
   const b = Date.parse(`${todayIso}T00:00:00Z`);
   if (Number.isNaN(a) || Number.isNaN(b)) return null;
   return Math.round((a - b) / 86_400_000);
}

/** "In 4 days" / "Tomorrow" / "Today" / "3 days ago" for the strip. */
export function untilWords(days: number): string {
   if (days === 0) return "Today";
   if (days === 1) return "Tomorrow";
   if (days > 1) return `In ${days} days`;
   if (days === -1) return "Yesterday";
   return `${-days} days ago`;
}

/** The outcome words always carry "You noted" — they are the learner's own record, never a measured fact. */
export function entryFactLine(entry: InterviewJournalEntry): string {
   return `${shortDate(entry.interview_on)} · You noted: ${OUTCOME_WORDS[entry.outcome]}`;
}

export function planFactLine(plan: ConversationPlan): string {
   const status = plan.status === "preparing" || plan.status === "ready" ? null : plan.status;
   const bits = [shortDate(plan.planned_on)];
   if (plan.audience) bits.push(plan.audience);
   if (status) bits.push(`You marked it: ${STATUS_WORDS[status]}`);
   return bits.join(" · ");
}

export function sortEntries(entries: InterviewJournalEntry[]): InterviewJournalEntry[] {
   return [...entries].sort((a, b) => {
      if (a.interview_on && b.interview_on) return b.interview_on.localeCompare(a.interview_on);
      if (a.interview_on) return -1;
      if (b.interview_on) return 1;
      return b.created_at.localeCompare(a.created_at);
   });
}

export function sortPlans(plans: ConversationPlan[]): ConversationPlan[] {
   return [...plans].sort((a, b) => {
      if (a.planned_on && b.planned_on) return a.planned_on.localeCompare(b.planned_on);
      if (a.planned_on) return -1;
      if (b.planned_on) return 1;
      return b.created_at.localeCompare(a.created_at);
   });
}

const WORD = /\S+/;

function entryText(entry: InterviewJournalEntry): string {
   return [entry.title, entry.company ?? "", entry.role ?? "", entry.reflection, entry.questions_recalled, entry.lessons, entry.next_actions, entry.tags.join(" ")].join(" ").toLowerCase();
}

function planText(plan: ConversationPlan): string {
   return [plan.title, plan.audience ?? "", plan.goal, plan.opening, plan.key_points, plan.objections_responses, plan.desired_commitment, plan.audience_concerns, plan.context, plan.outcome_reflection].join(" ").toLowerCase();
}

/** Browser-side word search (design rule): every typed word must appear somewhere in the item's own text. */
export function matchesWords(haystack: string, query: string): boolean {
   const words = query.toLowerCase().split(/\s+/).filter((w) => WORD.test(w));
   return words.every((word) => haystack.includes(word));
}

export function entryMatches(entry: InterviewJournalEntry, query: string): boolean {
   return matchesWords(entryText(entry), query);
}

export function planMatches(plan: ConversationPlan, query: string): boolean {
   return matchesWords(planText(plan), query);
}

/** "Copy as text" is client-only (contract §11): the composed words go to the clipboard, never anywhere else. */
export function entryAsText(entry: InterviewJournalEntry): string {
   const parts: string[] = [entry.title];
   const facts: string[] = [];
   if (entry.company) facts.push(entry.company);
   if (entry.role) facts.push(entry.role);
   if (entry.interview_on) facts.push(entry.interview_on);
   if (facts.length > 0) parts.push(facts.join(" · "));
   const sections: [string, string][] = [
      ["What happened", entry.reflection],
      ["Questions I remember", entry.questions_recalled],
      ["What I learned", entry.lessons],
      ["What I do next", entry.next_actions],
   ];
   for (const [heading, body] of sections) {
      if (body.trim()) parts.push(`\n${heading}\n${body.trim()}`);
   }
   return parts.join("\n");
}

export function planAsText(plan: ConversationPlan): string {
   const parts: string[] = [plan.title];
   const sections: [string, string][] = [
      ["What I want from it", plan.goal],
      ["How I start", plan.opening],
      ["My main points", plan.key_points],
      ["If they say… I say…", plan.objections_responses],
      ["What I ask for at the end", plan.desired_commitment],
      ["What may worry them", plan.audience_concerns],
      ["Background", plan.context],
      ["How it went", plan.outcome_reflection],
   ];
   for (const [heading, body] of sections) {
      if (body.trim()) parts.push(`\n${heading}\n${body.trim()}`);
   }
   return parts.join("\n");
}
