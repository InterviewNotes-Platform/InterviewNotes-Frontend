import "server-only";

/**
 * Server-side gate for the review-only `/pricing/concepts` route.
 * Default-off in production so `/pricing` remains the single public commercial surface.
 * Enabled only when `PREMIUM_CONCEPTS_ENABLED=true` is explicitly configured on the server.
 */
export function premiumConceptsEnabled(): boolean {
   return process.env.PREMIUM_CONCEPTS_ENABLED === "true";
}
