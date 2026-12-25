import type { TrackSidebarOutline } from "@/lib/catalog/outline";

/** What the API released to this caller: a body ("readable") or a withheld one ("locked"). Never inferred in the browser. */
export type ReaderAccess = "readable" | "locked";

/** The reader surface (P8-D-072): Lesson and Knowledge read on paper, Problem and Track sit on the desk. */
export type ReaderSurface = "paper" | "desk";

export type ReaderMode = "study" | "read";

export interface ReaderOrientation {
   /** The home Track's outline for the rail, sidebar and Track sheet; null shows none. */
   outline: TrackSidebarOutline | null;
}

/**
 * The shell's Track orientation for a page. A locked page carried none until the 2026-12-25 revision of S-LSN-18: a locked
 * Lesson now shows the orientation its server render built exclusively from the public Track outline, so the shell presents
 * the outline it is given for either access. The safety the old suppression gave is unchanged in kind, because the gate is
 * not here but in the caller: only the locked-Lesson wiring passes an outline for a locked page, and it builds it from
 * public reads alone. Learner state still keys off the access where the shell consumes it.
 */
export function readerOrientation(outline: TrackSidebarOutline | null | undefined): ReaderOrientation {
   return { outline: outline ?? null };
}
