/**
 * Behavioral V2 (specs `behavioral-v2/`): on only when the build sets `NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED` to exactly
 * "true". Default off; never set in a hosted environment until the owner approves. The literal reference lets Next inline it.
 */
export function behavioralV2Enabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_ENABLED === "true";
}

/** Where the graph comes from: the deterministic in-browser fake (default) or the `/me/prep` API once its routes land. */
export type GraphSource = "fake" | "api";

export function behavioralV2Source(): GraphSource {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_SOURCE === "api" ? "api" : "fake";
}

/** Level 2 company-plan capability. Deliberately independent of `BEHAVIORAL_V2_ENABLED`, which is already true on beta. */
export function behavioralV2MissionsEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_MISSIONS_ENABLED === "true";
}

/** Level 2 pasted-job-description fit: an independent public capability flag, default off like the backend. */
export function behavioralV2JdFitEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_JD_FIT_ENABLED === "true";
}

/** Level 2 résumé/profile-text import: an independent public capability flag, default off like the backend. */
export function behavioralV2ImportEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_IMPORT_ENABLED === "true";
}

/** Level 2 recall/flashcard scheduling: an independent public capability flag, default off like the backend. */
export function behavioralV2RecallEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_RECALL_ENABLED === "true";
}

/** Level 2 in-app weekly check-in capability: an independent public capability flag, default off like the backend. */
export function behavioralV2CheckInEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_CHECK_IN_ENABLED === "true";
}

/** Level 3 promotion readiness and copy-only profile suggestions: independent public capability flag, default off like the backend. */
export function behavioralV2PromotionEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_PROMOTION_ENABLED === "true";
}

/** Level 2 opt-in email notification preference/outbox: independent public capability flag, default off like the backend. */
export function behavioralV2EmailEnabled(): boolean {
   return process.env.NEXT_PUBLIC_BEHAVIORAL_V2_EMAIL_ENABLED === "true";
}
