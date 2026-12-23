import type { CatalogItem } from "@/lib/catalog/types";
import { catalogHref } from "@/lib/catalog/routes";
import { SITE_NAME, absoluteUrl } from "@/lib/seo";

/** Schema.org objects built only from what the page itself shows: no authors, dates, ratings or reviews. */
type Schema = Record<string, unknown>;

const PUBLISHER = { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") };

export function siteSchema(): Schema[] {
   return [
      { "@context": "https://schema.org", ...PUBLISHER },
      { "@context": "https://schema.org", "@type": "WebSite", name: SITE_NAME, url: absoluteUrl("/") },
   ];
}

export function breadcrumbSchema(crumbs: readonly { name: string; path: string }[]): Schema {
   return {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: crumbs.map(({ name, path }, index) => ({ "@type": "ListItem", position: index + 1, name, item: absoluteUrl(path) })),
   };
}

/** The crumbs of an item page: its home Track when it has one, else its section of the site. */
export function itemCrumbs(item: CatalogItem, track: { slug: string; title: string } | null): { name: string; path: string }[] {
   const path = catalogHref(`${item.type}.${item.slug}`);
   if (!path) return [];
   const trackPath = track && catalogHref(`track.${track.slug}`);
   const parent =
      track && trackPath
         ? [{ name: "Tracks", path: "/tracks" }, { name: track.title, path: trackPath }]
         : item.type === "knowledge"
           ? [{ name: "Knowledge", path: "/knowledge" }]
           : item.type === "problem"
             ? [{ name: "Practice", path: "/practice" }]
             : [];
   return [{ name: "Home", path: "/" }, ...parent, { name: item.title, path }];
}

/** Only a free Lesson or Knowledge entry whose whole body is on the page is described as a free article. */
export function articleSchema(item: CatalogItem): Schema | null {
   const path = catalogHref(`${item.type}.${item.slug}`);
   if (!path || item.type === "problem" || item.access !== "free" || item.sections_withheld) return null;
   return {
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: item.title,
      description: item.summary,
      url: absoluteUrl(path),
      inLanguage: "en",
      isAccessibleForFree: true,
      publisher: PUBLISHER,
   };
}
