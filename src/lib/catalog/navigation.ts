import "server-only";

import { getCatalogItemMeta, getCatalogRelated, getCatalogTrack } from "./client";
import { homePlacement, lessonNeighbours, type LessonNeighbours } from "./curriculum";
import { isLevelChoiceTrack } from "./levelChoice";
import { prerequisitesOf } from "./lesson";
import { practiceCandidates, practiceRow, sharedKnowledge, type PracticeCandidate, type PracticeRow } from "./practiceStep";
import { catalogHref } from "./routes";
import type { CatalogItemType, CatalogMeta, CatalogOutlineEntry, CatalogRelated, CatalogTrack } from "./types";

/** Where one item sits in one Track, with the Lessons before and after it. Problems are never neighbours. */
export interface TrackPlacement extends LessonNeighbours {
   track: CatalogTrack;
}

/**
 * What the page orientation needs: relations and Track context. A bundled reader-page answer already carries
 * `/related`; an older backend is read after the item, then any placements' Tracks the answer did not embed.
 * Everything above the Lesson's close comes from this alone.
 */
export interface ItemNavigationCore {
   id: string;
   relations: Record<string, CatalogMeta[]>;
   /** The Track chosen by `S-CUR-1`, if any. Never promoted from another placement. */
   home: TrackPlacement | null;
   alternates: TrackPlacement[];
}

/**
 * What only the close and related sections need: the Next Lesson's summary and the Practice rows, each one more
 * round trip after the Tracks. A page streams these in (P8-RSP-03) instead of holding the whole render for them.
 */
export interface ItemEnrichment {
   /** The public summary of the home Track's Next Lesson (S-CUR-8); null when there is none or its read failed. */
   nextSummary: string | null;
   /** A Lesson's Practice Problems (S-PRC-1 … 7); empty for other types and for a Lesson with none. */
   practice: PracticeRow[];
}

export interface ItemNavigation extends ItemNavigationCore, ItemEnrichment {}

/** The item's place in the Track and its neighbouring Lessons across modules; null if the Track omits it. */
export function placeInTrack(track: CatalogTrack, itemId: string): TrackPlacement | null {
   const neighbours = lessonNeighbours(track, itemId);
   return neighbours && { track, ...neighbours };
}

async function loadTrack(slug: string): Promise<CatalogTrack | null> {
   if (!catalogHref(`track.${slug}`)) return null;
   const result = await getCatalogTrack(slug);
   return result.status === "ok" ? result.data : null;
}

/** One public `/meta` read for a Lesson's Next; a failed read costs the summary only, never the link. */
async function loadNextSummary(next: CatalogOutlineEntry | undefined): Promise<string | null> {
   if (!next) return null;
   const result = await getCatalogItemMeta("lesson", next.slug);
   return result.status === "ok" && result.data.id === next.id && result.data.summary ? result.data.summary : null;
}

/**
 * One Practice row. The public `/meta` is read only for a Problem the Lesson's relations lack, and the Problem's own
 * `/related` (the caller's session, so a premium Problem may withhold it) only when the Lesson applies Knowledge.
 * A withheld or failed read drops its own detail and nothing else (S-PRC-6).
 */
async function loadPracticeRow(candidate: PracticeCandidate, lessonApplies: CatalogMeta[]): Promise<PracticeRow> {
   const [meta, related] = await Promise.all([
      candidate.meta ? null : getCatalogItemMeta("problem", candidate.slug),
      lessonApplies.length > 0 ? getCatalogRelated("problem", candidate.slug) : null,
   ]);
   const fetched = meta?.status === "ok" && meta.data.id === candidate.id ? meta.data : null;
   const own = related?.status === "ok" && related.data.id === candidate.id ? (related.data.relations.applies ?? []) : [];
   return practiceRow(candidate, fetched, sharedKnowledge(lessonApplies, own));
}

/**
 * Relations and Track context for an item the caller has already been allowed to read: bundled `/related` when the
 * item answer carries it, otherwise `/related` after the item's own answer, then any placements' Tracks in parallel.
 * Anything the API does not supply (or supplies for another item) is left out, never reconstructed.
 */
export async function loadItemNavigationCore(
   type: CatalogItemType,
   slug: string,
   bundled?: CatalogRelated
): Promise<ItemNavigationCore | null> {
   const related = bundled ? { status: "ok" as const, data: bundled } : await getCatalogRelated(type, slug);
   if (related.status !== "ok" || related.data.id !== `${type}.${slug}`) return null;

   const { id, relations, placements } = related.data;
   const chosen = homePlacement(placements);
   const embedded = new Map((related.data.tracks ?? []).map((track) => [track.slug, track]));
   const found = await Promise.all(
      placements.map(async (placement) => {
         const track = embedded.get(placement.track) ?? (await loadTrack(placement.track));
         const context = track && placeInTrack(track, id);
         return context ? { context, isHome: placement === chosen } : null;
      })
   );
   const contexts = found.filter((entry) => entry !== null);
   const home = contexts.find((entry) => entry.isHome)?.context ?? null;
   return { id, relations, home, alternates: contexts.filter((entry) => !entry.isHome).map((entry) => entry.context) };
}

/**
 * The close-and-related reads of a Lesson: the Next Lesson's public summary and each Practice row, in parallel.
 * Started as soon as the core resolves and streamed in behind the page's first paint (P8-RSP-03); never started
 * for another type, which has no enrichment to read.
 */
export async function loadItemEnrichment(core: ItemNavigationCore, type: CatalogItemType): Promise<ItemEnrichment> {
   if (type !== "lesson") return { nextSummary: null, practice: [] };
   const { id, relations, home } = core;
   const candidates = practiceCandidates(home?.track ?? null, id, relations, prerequisitesOf(relations).map(({ entry }) => entry.id));
   const [nextSummary, practice] = await Promise.all([
      // A level-choice Track shows no Next Lesson (A-9), so its summary is not read.
      home && !isLevelChoiceTrack(home.track) ? loadNextSummary(home.nextLesson ?? undefined) : null,
      Promise.all(candidates.map((candidate) => loadPracticeRow(candidate, relations.applies ?? []))),
   ]);
   return { nextSummary, practice };
}

/**
 * Relations, Track context and enrichment in one settled value, for callers that cannot stream. Same reads,
 * same order, as `loadItemNavigationCore` then `loadItemEnrichment`.
 */
export async function loadItemNavigation(
   type: CatalogItemType,
   slug: string
): Promise<ItemNavigation | null> {
   const core = await loadItemNavigationCore(type, slug);
   if (!core) return null;
   const enrichment = await loadItemEnrichment(core, type);
   return { ...core, ...enrichment };
}
