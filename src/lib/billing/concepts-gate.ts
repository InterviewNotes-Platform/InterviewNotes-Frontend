import "server-only";
import { isPreview } from "@/lib/catalog/preview";

/**
 * Server-side gate for the review-only `/pricing/concepts` route.
 * Default-off in production so `/pricing` remains the single public commercial surface.
 * Enabled only in preview deployments (`CATALOG_PREVIEW_TOKEN`) or when `PREMIUM_CONCEPTS_ENABLED=true`.
 */
export function premiumConceptsEnabled(): boolean {
   return isPreview() || process.env.PREMIUM_CONCEPTS_ENABLED === "true";
}
