import { listedTracks } from "@/lib/catalog/trackIndex";
import { trackIdentityOfHref } from "@/lib/catalog/trackFamily";
import type { CatalogResult, CatalogTrackList } from "@/lib/catalog/types";
import type { TrackTab } from "./TrackTabsBar";

/** The tabs for Tracks already mapped to their canonical route. */
export function tabsOf(tracks: readonly { href: string; title: string }[]): TrackTab[] {
   return tracks.map(({ href, title }) => ({ href, title, ...trackIdentityOfHref(href) }));
}

/** One tab per listed Track, in the API's order; none when the list could not be read, so the bar is then omitted. */
export function trackTabs(list: CatalogResult<CatalogTrackList>): TrackTab[] {
   return tabsOf((listedTracks(list) ?? []).map(({ track, href }) => ({ href, title: track.title })));
}
