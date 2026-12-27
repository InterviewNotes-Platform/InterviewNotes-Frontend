/**
 * The follow-up display rule (owner decision 2026-12-27, integrator order): evaluation and evidence content is
 * authored with the follow-up question's id — "After follow-up fu-3:" or "After follow-up fu-3, fu-7:" — and the
 * id is never shown to a learner. A list item beginning that way reads "After a follow-up:" instead, the lead-in
 * in weight 600 and the rest of the sentence in normal weight (design answer 2026-12-27), same colour and line,
 * no chip, icon, id or link. Pure text: the same rule in the catalog reader (CatalogBody) and the attempt review
 * (AttemptReview, EvaluationPanel).
 */
const FOLLOWUP_PREFIX = /^After follow-up\s+[^:,]+?(\s*,\s*[^:,]+?)*\s*:/;

/** The rewritten lead-in and the rest of the sentence, or null where the text does not begin with the pattern. */
export function followupLeadIn(text: string): { leadIn: string; rest: string } | null {
   const match = FOLLOWUP_PREFIX.exec(text);
   if (!match) return null;
   return { leadIn: "After a follow-up:", rest: text.slice(match[0].length) };
}

export function withoutFollowupIds(text: string): string {
   const found = followupLeadIn(text);
   return found ? found.leadIn + found.rest : text;
}
