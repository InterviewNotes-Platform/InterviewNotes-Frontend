import { trackIdentity } from "./trackFamily";
import type { CatalogOutlineEntry } from "./types";

/** The five system-design families whose Tracks use design-first paths; Coding and Behavioral stay distinct. */
export function isDesignFirstTrackSlug(slug: string): boolean {
   return ["violet", "teal", "coral", "green", "blue"].includes(trackIdentity(slug).family);
}

/**
 * Interim worked-design identity until D2 serves `progress_role`: today every catalog Problem is the canonical
 * `problem.<id>` design/Practice container. Keep this derivation here so the contract change does not scatter.
 */
export function isWorkedDesignEntry(entry: Pick<CatalogOutlineEntry, "type">): boolean {
   return entry.type === "problem";
}
