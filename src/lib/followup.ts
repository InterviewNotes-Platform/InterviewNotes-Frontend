/**
 * The follow-up display rule (owner decision 2026-12-27, integrator order): evaluation and evidence content is
 * authored with the follow-up question's id — "After follow-up fu-3:" or "After follow-up fu-3, fu-7:" — and the
 * id is never shown to a learner. A list item beginning that way reads "After a follow-up:" instead, the lead-in
 * in weight 600 and the rest of the sentence in normal weight (design answer 2026-12-27), same colour and line,
 * no chip, icon, id or link. Pure text: the same rule in the catalog reader (CatalogBody) and the attempt review
 * (AttemptReview, EvaluationPanel).
 *
 * The pattern is the authored form exactly (integrator 8123769294/1): lowercase id characters only, so ordinary
 * prose — "After follow-up questions about cost, …" or "After follow-up with the customer: …" — is never touched.
 * A line break may stand for a space where markdown wraps an item. Exactly one space joins the lead-in and the rest.
 */
const FOLLOWUP_PREFIX = /^After follow-up\s([a-z0-9-]+(?:,\s?[a-z0-9-]+)*):\s*/;

/** The rewritten lead-in and the rest of the sentence, or null where the text does not begin with the authored form. */
export function followupLeadIn(text: string): { leadIn: string; rest: string } | null {
   const match = FOLLOWUP_PREFIX.exec(text);
   if (!match) return null;
   const remainder = text.slice(match[0].length);
   return { leadIn: "After a follow-up:", rest: remainder ? ` ${remainder}` : "" };
}

export function withoutFollowupIds(text: string): string {
   const found = followupLeadIn(text);
   return found ? found.leadIn + found.rest : text;
}
