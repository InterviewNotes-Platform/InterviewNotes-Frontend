import { listAllCatalogItems } from "@/lib/catalog/all";
import { orTransportAfter, pageReadDeadline } from "@/lib/catalog/deadline";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { catalogEntryHref } from "@/lib/catalog/routes";
import { isPreview } from "@/lib/catalog/preview";
import { publishedLegalDocuments } from "@/lib/legal/legalDocuments";
import { absoluteUrl as absolute } from "@/lib/seo";

// Catalog rows change without a frontend deploy, so the sitemap cannot be frozen at build time.
export const dynamic = "force-dynamic";

const STATIC_ROUTES = [
   { path: "/", priority: 1 },
   { path: "/tracks", priority: 0.9 },
   { path: "/tracks/all", priority: 0.85 },
   { path: "/knowledge", priority: 0.9 },
   { path: "/practice", priority: 0.8 },
   { path: "/problems", priority: 0.8 },
   { path: "/pricing", priority: 0.7 },
   { path: "/privacy", priority: 0.3 },
   { path: "/how-ai-works", priority: 0.4 },
   { path: "/about", priority: 0.4 },
   { path: "/help", priority: 0.4 },
] as const;

const escapeXml = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/**
 * The sitemap as a route handler rather than the metadata convention, because the convention cannot choose its
 * status: a partial index must answer 503 with Retry-After — never a shorter list with status 200, which a
 * crawler would read as the whole catalog (N8).
 */
export async function GET(): Promise<Response> {
   // A preview must not publish absolute production URLs; it is a reviewer deployment, never a crawl target.
   if (isPreview()) return new Response(null, { status: 404 });

   const entries: { url: string; priority: number }[] = STATIC_ROUTES.map(({ path, priority }) => ({ url: absolute(path), priority }));
   entries.push(...publishedLegalDocuments().map((document) => ({ url: absolute(`/legal/${document.id}`), priority: 0.3 })));

   // One deadline across every read of this answer, exactly as the pages do it: the chain budget and the outline
   // reads would otherwise add their own timeouts on top, and a slow backend could hold the invocation past the
   // host's limit — the very failure the retry answer exists to replace.
   const remaining = pageReadDeadline();
   const [tracks, all] = await Promise.all([orTransportAfter(listCatalogTracks(), remaining()), listAllCatalogItems()]);
   // The reads fall back to the last good copy where one is held, so a failure here means nothing sound exists.
   if (tracks.status !== "ok" || !all.complete) {
      return new Response(null, { status: 503, headers: { "Retry-After": "60" } });
   }

   entries.push(...tracks.data.tracks.map((track) => ({ url: absolute(`/tracks/${track.slug}`), priority: 0.8 })));
   // The list endpoint carries no outline, so each Track is read for its Module routes. A Track outline that
   // cannot be read is a partial answer: same 503, for the same reason.
   const details = await Promise.all(tracks.data.tracks.map((track) => orTransportAfter(getCatalogTrack(track.slug), remaining())));
   if (details.some((detail) => detail.status !== "ok")) {
      return new Response(null, { status: 503, headers: { "Retry-After": "60" } });
   }
   for (const detail of details) {
      if (detail.status !== "ok") continue;
      for (const outline of detail.data.modules) {
         entries.push({ url: absolute(`/tracks/${detail.data.slug}/modules/${outline.key}`), priority: 0.7 });
      }
   }

   for (const item of all.items) {
      // Premium items are noindex (locked teaser to a crawler), so they do not belong in the sitemap either.
      if (item.access !== "free") continue;
      const href = catalogEntryHref(item);
      if (href) entries.push({ url: absolute(href), priority: 0.8 });
   }

   const body = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entries
      .map((entry) => `  <url><loc>${escapeXml(entry.url)}</loc><priority>${entry.priority}</priority></url>`)
      .join("\n")}\n</urlset>\n`;
   return new Response(body, { headers: { "Content-Type": "application/xml; charset=utf-8" } });
}
