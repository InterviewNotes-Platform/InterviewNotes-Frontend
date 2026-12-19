import { catalogEntryHref } from "@/lib/catalog/routes";
import type { CatalogAccess, CatalogItemType, CatalogMeta, CatalogTrack } from "@/lib/catalog/types";

/*
 * The search index (FE-3 §8.1): public catalog metadata only. Every field is picked by name, so nothing the catalog
 * adds later, and no body, section, heading or answer, can reach the browser through it.
 */

export interface SearchPlacement {
   track_slug: string;
   track_title: string;
   module_key: string;
   module_title: string;
   primary: boolean;
}

export interface SearchRow {
   content_id: string;
   type: CatalogItemType;
   slug: string;
   title: string;
   summary: string;
   tags: string[];
   access: CatalogAccess;
   href: string;
   /** In Track list order; empty for an item in no Track. */
   placements: SearchPlacement[];
}

/** A Track's public ordered outline, by content id. */
export interface SearchTrack {
   slug: string;
   title: string;
   modules: { key: string; title: string; items: string[] }[];
}

export interface SearchIndex {
   items: SearchRow[];
   tracks: SearchTrack[];
}

/** `tracks` in Track list order; `items` as the public list returns them. An item with no canonical route is left out. */
export function buildSearchIndex(tracks: readonly CatalogTrack[], items: readonly CatalogMeta[]): SearchIndex {
   const placements = new Map<string, SearchPlacement[]>();
   for (const track of tracks) {
      for (const moduleOfTrack of track.modules) {
         for (const entry of moduleOfTrack.items) {
            const held = placements.get(entry.id) ?? [];
            held.push({
               track_slug: track.slug,
               track_title: track.title,
               module_key: moduleOfTrack.key,
               module_title: moduleOfTrack.title,
               primary: entry.primary,
            });
            placements.set(entry.id, held);
         }
      }
   }
   return {
      items: items.flatMap((item) => {
         const href = catalogEntryHref(item);
         if (!href) return [];
         const { id, type, slug, title, summary, tags, access } = item;
         return [{ content_id: id, type, slug, title, summary, tags: [...tags], access, href, placements: placements.get(id) ?? [] }];
      }),
      tracks: tracks.map(({ slug, title, modules }) => ({
         slug,
         title,
         modules: modules.map((m) => ({ key: m.key, title: m.title, items: m.items.map(({ id }) => id) })),
      })),
   };
}
