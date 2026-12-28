import type { Metadata } from "next";

/** The one public origin: every canonical URL, sitemap entry and structured-data URL is on it. */
export const SITE_ORIGIN = "https://interviewnotes.io";
export const SITE_NAME = "InterviewNotes";

export const absoluteUrl = (path: string) => `${SITE_ORIGIN}${path}`;

export const pageTitle = (title: string) => `${title} | ${SITE_NAME}`;

/** The default link-preview card (og:image), generated once as a static asset: the wordmark, the one-line
    product description and the public origin on the site's paper background. */
export const OG_IMAGE = { url: absoluteUrl("/og-image.png"), width: 1200, height: 630, alt: "InterviewNotes — structured learning for ML and AI engineering interviews" } as const;

/** The card drawn for one item or Track by `/og/<type>/<slug>`. */
export const itemImage = (type: "lesson" | "knowledge" | "problem" | "track", slug: string, alt: string) => ({ ...OG_IMAGE, url: absoluteUrl(`/og/${type}/${slug}`), alt });

/** The canonical URL and link-preview fields of a public page. Pass the result through `withPreviewRobots`. */
export function publicPageMetadata({ title, description, path, image = OG_IMAGE }: { title: string; description: string; path: string; image?: { url: string; width: number; height: number; alt: string } }): Metadata {
   const url = absoluteUrl(path);
   return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, siteName: SITE_NAME, type: "website", images: [image] },
      twitter: { card: "summary_large_image", title, description, images: [image.url] },
   };
}

// Sign-in, account and per-person pages and the API stay out of search results.
// No `prep` area exists (design ruling 8104874391: the routes were never on any site, no redirects); `prepare` stays.
const UNINDEXED = /^\/(?:login|signup|account|prepare|progress|practice\/(?:attempts|history|mocks|coding)|pricing\/return|api|auth)(?:\/|$)/;

export const isUnindexedPath = (pathname: string) => UNINDEXED.test(pathname);
