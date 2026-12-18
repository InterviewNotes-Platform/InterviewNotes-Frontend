import { homePlacement } from "@/lib/catalog/curriculum";
import type { ItemState } from "@/lib/prep/types";
import type { SearchIndex, SearchRow, SearchTrack } from "@/lib/search/searchIndex";

/*
 * Which item the homepage offers to continue (FE-3 §5.2). It names one item and where it sits; it counts nothing and
 * never says a Track or Module is finished (P7-T42).
 */

export interface ContinueChoice {
   row: SearchRow;
   eyebrow: "Continue" | "Up next";
   /** The home Track; null when the item has none. */
   track: SearchTrack | null;
   /** "Module n · Lesson m of k" or "Module n · Practice"; null without a home Track. */
   position: string | null;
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
 * Track not yet completed (then any earlier one); if there is none to offer, the next visited item is tried.
 * `isCompleted` answers null when the read failed, and then nothing is offered.
 */
export async function chooseContinue(
   recent: readonly ItemState[],
   index: SearchIndex,
   isCompleted: (contentId: string) => Promise<boolean | null>
): Promise<ContinueChoice | null> {
   const rows = new Map(index.items.map((row) => [row.content_id, row]));
   const done = new Map(recent.map((item) => [item.content_id, item.completed_at !== null]));
   let reads = 0;

   for (const { content_id: id, completed_at } of recent) {
      const row = rows.get(id);
      if (!row || !isStep(id)) continue;
      const home = homePlacement(row.placements);
      const track = (home && index.tracks.find(({ slug }) => slug === home.track_slug)) || null;
      if (completed_at === null) return { row, eyebrow: "Continue", track, position: track && positionIn(track, id) };
      if (!track) continue;

      const steps = track.modules.flatMap(({ items }) => items).filter((step) => rows.has(step) && isStep(step));
      const at = steps.indexOf(id);
      for (const next of [...steps.slice(at + 1), ...steps.slice(0, Math.max(at, 0))]) {
         let completed = done.get(next);
         if (completed === undefined) {
            if (reads === READ_CAP) return null;
            reads += 1;
            const answer = await isCompleted(next);
            if (answer === null) return null;
            completed = answer;
            done.set(next, completed);
         }
         if (!completed) return { row: rows.get(next)!, eyebrow: "Up next", track, position: positionIn(track, next) };
      }
   }
   return null;
}
