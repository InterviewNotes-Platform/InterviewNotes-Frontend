/**
 * Frontend `PREPARATION_EXPERIENCE_ENABLED` (expanded-preparation contract §3): on only when the build sets the
 * variable to exactly "true", and meaningless unless PREP_ENABLED is also on. Default off. Non-secret; the literal
 * reference lets Next inline it.
 */
export function preparationExperienceEnabled(): boolean {
   return process.env.NEXT_PUBLIC_PREP_ENABLED === "true" && process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED === "true";
}

/**
 * Frontend `JOURNAL_COMMUNICATION_ENABLED` (journal/communication contract §3): on only when the build sets the
 * variable to exactly "true", and meaningless unless the preparation experience is on. Default off. Non-secret;
 * the literal reference lets Next inline it.
 */
export function journalCommunicationEnabled(): boolean {
   return preparationExperienceEnabled() && process.env.NEXT_PUBLIC_JOURNAL_COMMUNICATION_ENABLED === "true";
}
