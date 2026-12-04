/**
 * The offline capture and mapping stand-ins (fake provider; no model, no network). They only split and label the user's
 * own words: every suggestion's text is a verbatim sentence the user typed, so nothing is invented (BV2-I4), and every
 * suggestion is posted as manual capture with `confirm: false`, so it stays unconfirmed until the user confirms it (BV2-I2).
 */
import type { Claim, ClaimCreate, ClaimKind, Competency, MappingCreate } from "./types";

const RESULT = /\b(reduc|increas|improv|cut|saved|grew|launch|shipp|deliver|resolv|fix|lower|raise|drop)/i;
const METRIC = /\d/;
const LESSON = /\b(learn|lesson|next time|would do differently|realis|realiz)/i;
const SCOPE = /\b(team of|across|users|customers|services|teams|org)\b/i;

export function kindOf(sentence: string): ClaimKind {
   if (METRIC.test(sentence) && RESULT.test(sentence)) return "metric";
   if (RESULT.test(sentence)) return "result";
   if (LESSON.test(sentence)) return "lesson";
   if (SCOPE.test(sentence)) return "scope";
   return "action";
}

export const MAX_CAPTURE = 12;

/** Every non-empty piece of the paste, in order, including ones too short to become a fact. */
export function splitSegments(text: string): string[] {
   return text
      .split(/(?<=[.!?])\s+|\n+/)
      .map((s) => s.trim())
      .filter(Boolean);
}

export function splitSentences(text: string): string[] {
   return splitSegments(text)
      .filter((s) => s.length >= 8)
      .slice(0, MAX_CAPTURE);
}

/** Suggested claims from pasted notes. Confidential is the user's choice for the whole paste. */
export function captureSuggestions(text: string, confidential: boolean): ClaimCreate[] {
   return splitSentences(text).map((sentence) => ({
      kind: kindOf(sentence),
      text: sentence,
      sensitivity: confidential ? "confidential" : "normal",
      confirm: false,
   }));
}

const KEYWORDS: Record<string, RegExp> = {
   ownership: /\b(own|owned|ownership|accountab|on-call|nobody asked)/i,
   "delivering-results": /\b(deliver|shipp|launch|deadline|on time)/i,
   "technical-judgment": /\b(trade-?off|design|architect|migrat|chose|decid)/i,
   "problem-solving-with-data": /\b(data|metric|measur|dashboard|root cause|latenc|p9\d)/i,
   "customer-focus": /\b(customer|user|client)/i,
   "disagreement-and-conflict": /\b(disagre|conflict|push(ed)? back|argu)/i,
   "influence-without-authority": /\b(convinc|persuad|influenc|align|rfc|proposal)/i,
   "navigating-ambiguity": /\b(ambigu|unclear|vague|uncertain)/i,
   collaboration: /\b(partner|cross-team|collaborat|with the .* team)/i,
   "developing-others": /\b(mentor|onboard|coach|taught|pair)/i,
   "learning-from-failure": /\b(mistake|fail|outage|incident|postmortem|lesson)/i,
   communication: /\b(explain|present|wrote|document|communicat)/i,
   prioritization: /\b(priorit|scope|cut scope|focus)/i,
};

/**
 * Keyword hints for general-framework mappings from a story's confirmed, non-confidential facts. They are held by the
 * client and saved only when the user accepts one (as the user's own mapping); server-side suggestions arrive with L1-T6.
 */
export function suggestMappings(claims: readonly Claim[], available: readonly Competency[], existing: ReadonlySet<string>): MappingCreate[] {
   const text = claims
      .filter((c) => c.status === "confirmed" && c.sensitivity === "normal")
      .map((c) => c.text)
      .join(" ");
   if (!text) return [];
   return available
      .filter((c) => c.framework === "general" && !existing.has(`general:${c.id}`) && KEYWORDS[c.id]?.test(text))
      .slice(0, 3)
      .map((c) => ({ framework: "general", competency_id: c.id, strength: "supporting" }));
}
