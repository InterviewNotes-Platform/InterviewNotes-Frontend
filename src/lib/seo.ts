import type { Metadata } from "next";

/** The one public origin: every canonical URL, sitemap entry and structured-data URL is on it. */
export const SITE_ORIGIN = "https://interviewnotes.io";
export const SITE_NAME = "InterviewNotes";

export const absoluteUrl = (path: string) => `${SITE_ORIGIN}${path}`;

export const pageTitle = (title: string) => `${title} | ${SITE_NAME}`;

/** The default link-preview card (og:image), generated once as a static asset: the wordmark, the one-line
    product description and the public origin on the site's paper background. */
export const OG_IMAGE = { url: absoluteUrl("/og-image.png"), width: 1200, height: 630, alt: "InterviewNotes — structured learning for ML and AI engineering interviews" } as const;

/** The canonical URL and link-preview fields of a public page. Pass the result through `withPreviewRobots`. */
export function publicPageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
   const url = absoluteUrl(path);
   return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, siteName: SITE_NAME, type: "website", images: [OG_IMAGE] },
      twitter: { card: "summary_large_image", title, description, images: [OG_IMAGE.url] },
   };
}

// Sign-in, account and per-person pages and the API stay out of search results.
const UNINDEXED = /^\/(?:login|signup|account|prepare|practice\/(?:attempts|history)|pricing\/return|api|auth)(?:\/|$)/;

export const isUnindexedPath = (pathname: string) => UNINDEXED.test(pathname);
