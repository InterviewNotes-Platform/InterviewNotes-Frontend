
/** Where Tracks open: the `/tracks` discovery page (P8-NAV-04).
 *  The header, the mobile menu and every Browse Tracks action share it. */
export const TRACKS_ENTRY = "/tracks";

/** Where catalog pages (breadcrumbs, Practice, errors) send "all Tracks": the same `/tracks` discovery page (P8 spec §5, P8-NAV-01). */
export const TRACKS_INDEX_HREF = TRACKS_ENTRY;

/** The pricing page (P8-NAV-02, P8-NAV-04). */
export const PRICING_HREF = "/pricing";

export type NavArea = "home" | "learn" | "knowledge" | "prepare" | "practice" | "progress";

/** Learn is the learning area's one entry (spec §5.6, design check 2026-12-27): it opens the Tracks
 *  discovery page directly. Knowledge stays one step away through the Tracks | Knowledge switch that
 *  tops both pages. */
export const LEARN_HREF = "/tracks";

/** Progress is a real page for everybody (spec §5.6): never a 404, never invented numbers. */
export const PROGRESS_HREF = "/progress";

/** Knowledge keeps its page and URL one step inside Learn (spec §5.6 rule 2) — it simply no longer
 *  sits in the primary navigation, so nothing may look it up there. */
export const KNOWLEDGE_HREF = "/knowledge";

/** The definitive primary navigation (owner decision 2026-12-26, spec §5.6): Home, Learn, Practice,
 *  Progress in that order, in the header, the mobile menu and the footer. Pricing and FAQ leave the
 *  main menu and stay in the footer (FOOTER_ONLY_NAV). */
export const PRIMARY_NAV: readonly { area?: NavArea; label: string; href: string }[] = [
   { area: "home", label: "Home", href: "/" },
   { area: "learn", label: "Learn", href: LEARN_HREF },
   { area: "practice", label: "Practice", href: "/practice" },
   { area: "progress", label: "Progress", href: PROGRESS_HREF },
];

/** Destinations that left the main menu by the same decision: they stay in the footer. */
export const FOOTER_ONLY_NAV: readonly { label: string; href: string }[] = [
   { label: "Pricing", href: PRICING_HREF },
   { label: "FAQ", href: "/#faq" },
];

/** The preparation workspace (P7-D-024). It is listed only while the frontend `PREP_ENABLED` flag is on. */
export const PREPARE_HREF = "/prepare";

/** Where a question is chosen and an answer is started (P7-T18). */
export const PREPARE_NEW_HREF = "/prepare/new";

/** The answer editor lives under this path (P7-T19). */
export const PREPARE_ANSWERS_HREF = "/prepare/answers";

/** What the header and the mobile menu list: exactly `PRIMARY_NAV`. Prepare is never a header item — it is
    reached from inside Practice (integrator correction, design check 2026-12-27). The function stays as the
    one reading point so a future entry is added in one place. */
export function primaryNav(): readonly (typeof PRIMARY_NAV)[number][] {
   return PRIMARY_NAV;
}

/** The Practice discovery home: the problem index the navigation's Practice entry opens (spec §5.4). */
export const PRACTICE_HREF = "/practice";

/** The public, indexable Problems list (owner decision 2026-12-27): the practice hub's filters and search live
    here unchanged, in the URL query. Practice links to it as its See-all; it is the Practice area's one page
    below the area page. */
export const PROBLEMS_HREF = "/problems";

/** The gold Premium button in the header opens the same `/pricing` page. */
export const PREMIUM_HREF = PRICING_HREF;

/** The landing routes arrive in later P2 tasks; prefetching them now only logs 404s. Re-enable as each one ships. */
export const PREFETCH_PRIMARY = false;

const AREA_BY_ROOT = new Map<string, NavArea>([
   ["learn", "learn"],
   ["tracks", "learn"],
   ["lessons", "learn"],
   ["practice", "practice"],
   ["problems", "learn"],
   ["knowledge", "learn"],
   ["progress", "progress"],
   ["prepare", "prepare"],
]);

/** The primary area a pathname belongs to: the homepage marks Home exactly, everything else is decided
    by its first segment alone; null for every other route. One exception (owner decision 2026-12-27): the
    Problems LIST `/problems` is the Practice area's See-all page, while a Problem's own page `/problems/slug`
    stays learning material and marks Learn. */
export function activeArea(pathname: string | null | undefined): NavArea | null {
   const clean = (pathname ?? "").split(/[?#]/, 1)[0];
   if (clean === "/") return "home";
   if (clean === "/problems") return "practice";
   return AREA_BY_ROOT.get(clean.split("/")[1]) ?? null;
}
