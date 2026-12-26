/**
 * Approved legacy path -> catalog path entries, keyed by course slug or "course/chapter" (S6-RTE-3).
 * Empty: no reliable Course-to-Track mapping exists (P1 D-16). An entry needs A-2 and an equivalence record.
 */
export const LEGACY_REDIRECTS: Readonly<Record<string, string>> = {};

/** The Track discovery page (P8-NAV-01); `/tracks` itself is a page, so it is no longer redirected (P8 spec §5). */
const TRACKS_INDEX = "/tracks";

/** Temporary (307) redirects for every `/learn/...` deep link, in match order. Next keeps the query string.
    The root `/learn` itself is no longer redirected: since the owner decision of 2026-12-26 (spec §5.6)
    it is the learning area's entry page — only the legacy course deep links keep their conservation
    redirect (`:path+` matches one or more segments, never the root). */
export function compatibilityRedirects(approved: Readonly<Record<string, string>> = LEGACY_REDIRECTS) {
   const mapped = Object.entries(approved)
      .sort(([a], [b]) => b.split("/").length - a.split("/").length)
      .map(([key, destination]) => ({ source: `/learn/${key}/:path*`, destination, permanent: false }));
   return [...mapped, { source: "/learn/:path+", destination: TRACKS_INDEX, permanent: false }];
}
