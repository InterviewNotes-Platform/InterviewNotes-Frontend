import type { Metadata } from "next";

/** The one public origin: every canonical URL, sitemap entry and structured-data URL is on it. */
export const SITE_ORIGIN = "https://interviewnotes.io";
export const SITE_NAME = "InterviewNotes";

export const absoluteUrl = (path: string) => `${SITE_ORIGIN}${path}`;

export const pageTitle = (title: string) => `${title} | ${SITE_NAME}`;

/** The canonical URL and link-preview fields of a public page. Pass the result through `withPreviewRobots`. */
export function publicPageMetadata({ title, description, path }: { title: string; description: string; path: string }): Metadata {
   const url = absoluteUrl(path);
   return {
      title,
      description,
      alternates: { canonical: url },
      openGraph: { title, description, url, siteName: SITE_NAME, type: "website" },
      twitter: { card: "summary", title, description },
   };
}

// Sign-in, account and per-person pages, the API, and the component demo stay out of search results.
const UNINDEXED = /^\/(?:login|signup|demo|account|prepare|practice\/(?:attempts|history)|pricing\/return|api|auth)(?:\/|$)/;

export const isUnindexedPath = (pathname: string) => UNINDEXED.test(pathname);
