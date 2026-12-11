import type { MetadataRoute } from "next";
import { listCatalogItems, listCatalogTracks } from "@/lib/catalog/client";
import { catalogEntryHref } from "@/lib/catalog/routes";
import { isPreview } from "@/lib/catalog/preview";

const ORIGIN = "https://interviewnotes.io";
const PAGE_SIZE = 100;
const PAGE_CAP = 50;

const STATIC_ROUTES = [
   { path: "/", priority: 1 },
   { path: "/tracks", priority: 0.9 },
   { path: "/knowledge", priority: 0.9 },
   { path: "/practice", priority: 0.8 },
   { path: "/pricing", priority: 0.7 },
   { path: "/privacy", priority: 0.3 },
] as const;

const absolute = (path: string) => `${ORIGIN}${path}`;

// Catalog rows change without a frontend deploy, so the sitemap cannot be frozen at build time.
export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
   // A preview must not publish absolute production URLs; it is a reviewer deployment, never a crawl target.
   if (isPreview()) return [];

   const entries: MetadataRoute.Sitemap = STATIC_ROUTES.map(({ path, priority }) => ({ url: absolute(path), priority }));

   const tracks = await listCatalogTracks();
   if (tracks.status === "ok") {
      for (const track of tracks.data.tracks) entries.push({ url: absolute(`/tracks/${track.slug}`), priority: 0.8 });
   }

   let cursor: string | undefined;
   for (let page = 0; page < PAGE_CAP; page += 1) {
      const result = await listCatalogItems({ limit: PAGE_SIZE, cursor });
      if (result.status !== "ok") break;
      for (const item of result.data.items) {
         const href = catalogEntryHref(item);
         if (href) entries.push({ url: absolute(href), priority: item.access === "free" ? 0.8 : 0.6 });
      }
      if (!result.data.next_cursor) break;
      cursor = result.data.next_cursor;
   }

   return entries;
}
