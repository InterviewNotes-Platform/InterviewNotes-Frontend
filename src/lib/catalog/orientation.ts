import "server-only";

import { unstable_cache } from "next/cache";
import { getCatalogTrack, listCatalogTracks } from "./client";
import { homePlacement } from "./curriculum";
import type { CatalogPlacement, CatalogTrack } from "./types";

/**
 * The locked-Lesson Track orientation lookup (S-LSN-18, F-1 revised 2026-12-25). One shared derivation from item id
 * to its placements, built exclusively from the reads a signed-out visitor's Track page makes — the public Track
 * list and each public Track outline — so nothing the Track page does not show can enter it. The backend and the API
 * are unchanged: no `/meta` field, no endpoint, no contract change.
 *
 * The build is all-or-nothing: any list or outline read that does not answer `ok` throws, and because
 * `unstable_cache` never caches a rejection, a partial build is never served as if it were complete — the next
 * render builds again. The result is one cache entry for the normal catalog period, shared by every visitor and
 * every item, so a cold build's cost (one list read plus one outline read per Track) is paid once, never per
 * visitor or per item.
 */
// The cached shape is a plain object, never a Map: `unstable_cache` serializes what it stores, and a Map does not
// survive the round trip as a Map — the lookup consumer would crash on `.get`. A record serializes exactly.
export type OrientationLookup = Readonly<Record<string, readonly CatalogPlacement[]>>;

async function buildLookup(): Promise<OrientationLookup> {
   const list = await listCatalogTracks();
   if (list.status !== "ok") throw new Error(`orientation: the Track list read answered ${list.status}`);
   const tracks = await Promise.all(
      list.data.tracks.map(async (summary) => {
         const result = await getCatalogTrack(summary.slug);
         if (result.status !== "ok") throw new Error(`orientation: the outline read for ${summary.slug} answered ${result.status}`);
         return result.data;
      })
   );
   const placements: Record<string, CatalogPlacement[]> = {};
   for (const track of tracks) {
      for (const outlineModule of track.modules) {
         for (const [index, entry] of outlineModule.items.entries()) {
            // Position is 1-based, matching the API's own outline entries.
            const placement: CatalogPlacement = { track: track.slug, module: outlineModule.key, position: index + 1, primary: entry.primary };
            (placements[entry.id] ??= []).push(placement);
         }
      }
   }
   return placements;
}

const cachedLookup = unstable_cache(buildLookup, ["locked-orientation-lookup"], { revalidate: 60 });

/** The shared lookup's settled value, or null when the build fails; the failure itself is never cached. */
export function orientationLookup(): Promise<OrientationLookup> {
   return cachedLookup();
}

/** How long a render may wait for a cold build before it renders the access notice alone (S-LSN-18). */
export const ORIENTATION_WAIT_MS = 2000;

/**
 * The item's placements for a locked page, waiting at most `waitMs` for a cold build. A render that gives up still
 * leaves the build running — `unstable_cache` shares the one underlying promise, so the build may finish and fill
 * the cache for the next visitor. A missing, slow or failed lookup is null, never an error: the locked page then
 * shows the access notice alone and never retries.
 */
export async function orientationPlacements(itemId: string, waitMs: number = ORIENTATION_WAIT_MS): Promise<readonly CatalogPlacement[] | null> {
   const build = cachedLookup().catch(() => null);
   const placements = await Promise.race([build, new Promise<null>((resolve) => setTimeout(() => resolve(null), waitMs))]);
   return placements?.[itemId] ?? null;
}

/**
 * The locked Lesson's home Track placement under the existing home-Track rule (S-CUR-1, F-2): exactly one primary
 * wins; no primary with exactly one placement is home; anything else is no home and the page shows no orientation.
 */
export function orientationHome(placements: readonly CatalogPlacement[]): CatalogPlacement | null {
   return homePlacement(placements);
}

/** The public outline the orientation is presented from — the same read the Track page makes. */
export async function orientationOutline(slug: string): Promise<CatalogTrack | null> {
   const result = await getCatalogTrack(slug);
   return result.status === "ok" ? result.data : null;
}
