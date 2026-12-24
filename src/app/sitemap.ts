import type { MetadataRoute } from "next";
import { listAllCatalogItems } from "@/lib/catalog/all";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { catalogEntryHref } from "@/lib/catalog/routes";
import { isPreview } from "@/lib/catalog/preview";
import { absoluteUrl as absolute } from "@/lib/seo";

const STATIC_ROUTES = [
   { path: "/", priority: 1 },
   { path: "/tracks", priority: 0.9 },
   { path: "/knowledge", priority: 0.9 },
   { path: "/practice", priority: 0.8 },
   { path: "/pricing", priority: 0.7 },
   { path: "/privacy", priority: 0.3 },
   { path: "/how-ai-works", priority: 0.4 },
   { path: "/about", priority: 0.4 },
   { path: "/help", priority: 0.4 },
] as const;

// Catalog rows change without a frontend deploy, so the sitemap cannot be frozen at build time.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
   // A preview must not publish absolute production URLs; it is a reviewer deployment, never a crawl target.
   if (isPreview()) return [];

   const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map(({ path, priority }) => ({ url: absolute(path), priority }));

   const tracks = await listCatalogTracks();
   if (tracks.status === "ok") {
      entries.push(...tracks.data.tracks.map((track) => ({ url: absolute(`/tracks/${track.slug}`), priority: 0.8 })));
      // The list endpoint carries no outline, so each Track is read for its Module routes.
      const details = await Promise.all(tracks.data.tracks.map((track) => getCatalogTrack(track.slug)));
      for (const detail of details) {
         if (detail.status !== "ok") continue;
         for (const outline of detail.data.modules) {
            entries.push({ url: absolute(`/tracks/${detail.data.slug}/modules/${outline.key}`), priority: 0.7 });
         }
      }
   }

   for (const item of (await listAllCatalogItems()).items) {
      // Premium items are noindex (locked teaser to a crawler), so they do not belong in the sitemap either.
      if (item.access !== "free") continue;
      const href = catalogEntryHref(item);
      if (href) entries.push({ url: absolute(href), priority: 0.8 });
   }

   return entries;
}
