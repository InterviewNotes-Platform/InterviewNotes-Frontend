import { homePlacement } from "@/lib/catalog/curriculum";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import type { ItemState } from "@/lib/prep/types";
import type { SearchIndex, SearchRow, SearchTrack } from "@/lib/search/searchIndex";

/*
 * Which item the homepage offers to continue (FE-3 §5.2), where it sits, and how far its Track is. Progress and
 * "Track complete" come from recorded completions only (learning-progress decisions §2.2.9).
 */

export interface ContinueChoice {
   /** The item to open; null for a finished Track, which has nothing left to offer. */
   row: SearchRow | null;
   eyebrow: "Continue" | "Up next" | "Track complete";
   /** The home Track; null when the item has none. */
   track: SearchTrack | null;
   /** "Module n · Lesson m of k" or "Module n · Practice"; null without a home Track. */
   position: string | null;
   /** Completed steps of the home Track; null where the completed list could not be read. */
   progress: { done: number; total: number } | null;
}

/** The most completion reads one card may make (§10.2.1's cap). */
const READ_CAP = 60;

const isStep = (id: string) => id.startsWith("lesson.") || id.startsWith("problem.");

function positionIn(track: SearchTrack, id: string): string | null {
   const index = track.modules.findIndex(({ items }) => items.includes(id));
   if (index === -1) return null;
   const moduleLine = `Module ${index + 1}`;
   if (id.startsWith("problem.")) return `${moduleLine} · Practice`;
   const lessons = track.modules[index].items.filter((item) => item.startsWith("lesson."));
   return `${moduleLine} · Lesson ${lessons.indexOf(id) + 1} of ${lessons.length}`;
}

/**
 * The newest visited Lesson or Problem the catalog still lists. A completed one gives way to the next step of its home
 * Track not yet completed (then any earlier one), or to "Track complete". With no home Track, or one whose Lessons are
 * alternative levels, the next visited item is tried instead. `completed` is the whole completed list where it is served;
 * otherwise `isCompleted` reads one item, answering null when the read failed, and then nothing is offered.
 */
export async function chooseContinue(
   recent: readonly ItemState[],
   index: SearchIndex,
   isCompleted: (contentId: string) => Promise<boolean | null>,
   completed: ReadonlySet<string> | null = null
): Promise<ContinueChoice | null> {
   const rows = new Map(index.items.map((row) => [row.content_id, row]));
   const done = new Map(recent.map((item) => [item.content_id, item.completed_at !== null]));
   let reads = 0;

   for (const { content_id: id, completed_at } of recent) {
      const row = rows.get(id);
      if (!row || !isStep(id)) continue;
      const home = homePlacement(row.placements);
      const track = (home && index.tracks.find(({ slug }) => slug === home.track_slug)) || null;
      const ordered = track && !isLevelChoiceTrack(track);
      const steps = track ? track.modules.flatMap(({ items }) => items).filter((step) => rows.has(step) && isStep(step)) : [];
      const progress = ordered && completed ? { done: steps.filter((step) => completed.has(step)).length, total: steps.length } : null;
      if (completed_at === null) return { row, eyebrow: "Continue", track, position: track && positionIn(track, id), progress };
      // Levels are alternatives (A-9, S6-RDR-16): finishing one never offers another.
      if (!track || !ordered) continue;

      const at = steps.indexOf(id);
      for (const next of [...steps.slice(at + 1), ...steps.slice(0, Math.max(at, 0))]) {
         let finished = completed ? completed.has(next) : done.get(next);
         if (finished === undefined) {
            if (reads === READ_CAP) return null;
            reads += 1;
            const answer = await isCompleted(next);
            if (answer === null) return null;
            finished = answer;
            done.set(next, finished);
         }
         if (!finished) return { row: rows.get(next)!, eyebrow: "Up next", track, position: positionIn(track, next), progress };
      }
      return { row: null, eyebrow: "Track complete", track, position: null, progress };
   }
   return null;
}
