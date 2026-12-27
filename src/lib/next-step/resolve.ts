/*
 * The big card on each area page (owner-approved Design A, 2026-12-27): the single next step, the FIRST match
 * in a fixed list, from reads that already exist. No ranking or score in the client — every rule below is a
 * positional match over data the reads already answer. Only free items or items the learner is entitled to are
 * ever offered; the card is never empty. These functions are pure so every state is tested at the card.
 */

import type { SearchIndex, SearchRow } from "@/lib/search/searchIndex";

export type CardAction = { label: string; href: string };

export type NextStepModel = {
   /** What the card offers, in the item's own words where it names one. */
   title: string;
   /** The small supporting line under the title. */
   detail?: string;
   /** An extra honest line for a degraded state ("Couldn't load your place."); never part of a normal state. */
   note?: string;
   primary: CardAction;
   secondary?: CardAction;
   /** A failed read offers its retry beside the fallback actions. */
   retry?: boolean;
   /** No sign-in control for a signed-in reader, wherever the fallback copy is the signed-out card's. */
   signIn?: CardAction;
};

export type LearnerReads = {
   signedIn: boolean;
   /** Item-state reads are answered: the visited-and-completed picture. Null while loading or where not served. */
   itemStates: {
      /** Recent visits, newest first. */
      recentIds: readonly string[];
      completedIds: ReadonlySet<string>;
   } | null;
   /** Practice attempts: the open ones, most recently saved first; null while loading or where not served. */
   openAttempts: readonly { contentId: string; attemptHref: string; interviewHref?: string }[] | null;
   /** Entitlement: a member reads Premium items; everybody reads free ones. */
   premium: boolean;
   /** Practice is switched on for this deployment. */
   practiceOn: boolean;
   /** Cards due now (the revision schedule read); null where the read does not exist or is not answered. */
   cardsDue: number | null;
   /** The preparation plan's Today entries, first unfinished first; null where not answered. */
   todayItems: readonly { label: string; href: string; done: boolean }[] | null;
   /** Progress evidence reads for the area; null where not answered. */
   progressDue: { label: string; href: string } | null;
};

/** An item the reader may open: free, or Premium for a member. */
const allowed = (row: SearchRow, premium: boolean) => row.access === "free" || premium;

function rowById(index: SearchIndex, id: string): SearchRow | undefined {
   return index.items.find((row) => row.content_id === id);
}

/** The first lesson of the first Track, in Track list and module order — the catalog's own ordering, no score. */
export function firstLessonOfFirstTrack(index: SearchIndex, premium: boolean): SearchRow | null {
   for (const track of index.tracks) {
      for (const mod of track.modules) {
         for (const id of mod.items) {
            const row = rowById(index, id);
            if (row?.type === "lesson" && allowed(row, premium)) return row;
         }
      }
   }
   return null;
}

/** The first free released Problem in hub order — the index's item order is the hub order, already the catalog's. */
export function firstFreeProblem(index: SearchIndex, premium: boolean): SearchRow | null {
   return index.items.find((row) => row.type === "problem" && allowed(row, premium)) ?? null;
}

/** The Track a content id belongs to (its primary placement), with the ordered lesson ids. */
function trackOf(index: SearchIndex, contentId: string) {
   const row = rowById(index, contentId);
   const placement = row?.placements.find(({ primary }) => primary) ?? row?.placements[0];
   if (!placement) return null;
   return index.tracks.find(({ slug }) => slug === placement.track_slug) ?? null;
}

/** The next unread lesson of a Track, in module order; null when the Track is finished or nothing is allowed. */
function nextUnreadInTrack(index: SearchIndex, trackSlug: string, completed: ReadonlySet<string>, premium: boolean): SearchRow | null {
   const track = index.tracks.find(({ slug }) => slug === trackSlug);
   if (!track) return null;
   for (const mod of track.modules) {
      for (const id of mod.items) {
         const row = rowById(index, id);
         if (row?.type === "lesson" && !completed.has(id) && allowed(row, premium)) return row;
      }
   }
   return null;
}

/* ————— LEARN ————— */

export function resolveLearn(index: SearchIndex | null, reads: LearnerReads): NextStepModel {
   // READ FAILED: the catalog itself down is its own honest line; the learner-state read failing degrades
   // to the signed-out card plus the retry.
   if (!index) {
      return {
         title: "Learn in order, one Track at a time.",
         note: "Couldn't load Tracks right now.",
         primary: { label: "Try again", href: "" },
         retry: true,
      };
   }
   const first = firstLessonOfFirstTrack(index, reads.premium);

   if (!reads.signedIn) {
      // SIGNED OUT: the first Lesson of the first Track.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         detail: first ? "The first Lesson of the first Track." : undefined,
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
         signIn: { label: "Sign in to keep your place", href: "/login" },
      };
   }

   if (!reads.itemStates) {
      // READ FAILED (signed in): the signed-out card plus the honest line and Try again.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         note: "Couldn't load your place.",
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
         retry: true,
      };
   }

   const { recentIds, completedIds } = reads.itemStates;
   const started = recentIds.length > 0 || completedIds.size > 0;

   if (!started) {
      // NOTHING STARTED: the signed-out card without the sign-in button.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         detail: first ? "The first Lesson of the first Track." : undefined,
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
      };
   }

   // NORMAL, first match: the Lesson in progress — the most recent visit that is a lesson, not completed.
   for (const id of recentIds) {
      const row = rowById(index, id);
      if (row?.type === "lesson" && !completedIds.has(id) && allowed(row, reads.premium)) {
         return {
            title: row.title,
            detail: "The Lesson you are reading.",
            primary: { label: "Continue reading", href: row.href },
         };
      }
   }

   // Next: the next unread Lesson of the most recently read Track.
   for (const id of recentIds) {
      const track = trackOf(index, id);
      if (!track) continue;
      const next = nextUnreadInTrack(index, track.slug, completedIds, reads.premium);
      if (next) {
         return {
            title: next.title,
            detail: `The next unread Lesson of ${track.title}.`,
            primary: { label: "Continue reading", href: next.href },
         };
      }
   }

   // ALL FINISHED: review what is due, else the revision sheet, else the library.
   if (reads.cardsDue && reads.cardsDue > 0) {
      return {
         title: `Review ${reads.cardsDue} card${reads.cardsDue === 1 ? "" : "s"}`,
         detail: "Everything is read; the cards keep it.",
         primary: { label: "Review now", href: "/progress" },
      };
   }
   return {
      title: "Every Lesson is read.",
      detail: "The library stays for looking things up.",
      primary: { label: "Browse Knowledge", href: "/knowledge" },
   };
}

/* ————— PRACTICE ————— */

export function resolvePractice(index: SearchIndex | null, reads: LearnerReads): NextStepModel {
   const first = index ? firstFreeProblem(index, reads.premium) : null;

   // PRACTICE SWITCHED OFF: a normal page, the first free Problem to read, the honest line, no start button.
   if (!reads.practiceOn) {
      return {
         title: first?.title ?? "Practice, one Problem at a time.",
         note: "Practice isn't open yet. You can still read Problems.",
         primary: { label: "Read the Problem", href: first?.href ?? "/problems" },
      };
   }

   if (!index) {
      return {
         title: "Practice, one Problem at a time.",
         note: "Couldn't load Problems right now.",
         primary: { label: "Try again", href: "" },
         retry: true,
      };
   }

   if (!reads.signedIn) {
      return {
         title: first?.title ?? "Practice, one Problem at a time.",
         detail: first ? "The first free Problem." : undefined,
         primary: { label: "Read the Problem", href: first?.href ?? "/problems" },
         signIn: { label: "Sign in to practice", href: "/login" },
      };
   }

   if (reads.openAttempts === null || reads.itemStates === null) {
      return {
         title: "Practice, one Problem at a time.",
         note: "Couldn't load your attempts.",
         primary: { label: "Browse all Problems", href: "/problems" },
         retry: true,
      };
   }

   // NORMAL, first match: the most recently saved open attempt.
   const open = reads.openAttempts[0];
   if (open) {
      const row = rowById(index, open.contentId);
      return {
         title: row?.title ?? "Your open attempt",
         detail: "Your most recently saved attempt.",
         primary: { label: "Continue", href: open.attemptHref },
         secondary: open.interviewHref ? { label: "Interview mode", href: open.interviewHref } : undefined,
      };
   }

   const { recentIds, completedIds } = reads.itemStates ?? { recentIds: [], completedIds: new Set<string>() };

   // Next: the next not-started Problem of the most recently read Track.
   for (const id of recentIds) {
      const track = trackOf(index, id);
      if (!track) continue;
      for (const mod of track.modules) {
         for (const itemId of mod.items) {
            const row = rowById(index, itemId);
            if (row?.type === "problem" && !completedIds.has(itemId) && allowed(row, reads.premium)) {
               return {
                  title: row.title,
                  detail: `The next Problem of ${track.title}.`,
                  primary: { label: "Start practice", href: row.href },
               };
            }
         }
      }
      break;
   }

   // Next: the first free released not-started Problem in hub order.
   const notStarted = index.items.find((row) => row.type === "problem" && !completedIds.has(row.content_id) && allowed(row, reads.premium));
   if (notStarted) {
      return {
         title: notStarted.title,
         detail: "The first free Problem.",
         primary: { label: "Start practice", href: notStarted.href },
      };
   }

   // ALL FINISHED.
   if (first) {
      return {
         title: "Every Problem is practiced.",
         detail: "Under interview conditions it is new again.",
         primary: { label: "Practice again in Interview mode", href: first.href },
      };
   }
   return {
      title: "Practice, one Problem at a time.",
      primary: { label: "Browse all Problems", href: "/problems" },
   };
}

/* ————— PROGRESS ————— */

export function resolveProgress(reads: LearnerReads, learnFallback: NextStepModel): NextStepModel {
   if (!reads.signedIn) {
      // SIGNED OUT: one line, Sign in, deliberately no redirect — there is nothing private to return to yet.
      return {
         title: "Your plan, what is due and your interview notes, in one place.",
         primary: { label: "Sign in", href: "/login" },
      };
   }

   if (reads.todayItems === null) {
      return {
         title: "Your preparation",
         note: "Couldn't load your plan.",
         primary: { label: "Try again", href: "" },
         retry: true,
         secondary: { label: "Start reading", href: "/tracks" },
      };
   }

   const unfinished = reads.todayItems.find((item) => !item.done);
   if (unfinished) {
      // NORMAL: the first unfinished item of Today with its own button.
      return {
         title: unfinished.label,
         detail: "The first unfinished item of today.",
         primary: { label: "Do it now", href: unfinished.href },
      };
   }

   const anythingStarted = (reads.itemStates?.recentIds.length ?? 0) > 0 || (reads.itemStates?.completedIds.size ?? 0) > 0 || (reads.openAttempts?.length ?? 0) > 0;
   if (!anythingStarted) {
      // NOTHING STARTED: Learn's card plus the honest line.
      return {
         ...learnFallback,
         note: "Your plan fills in as you read and practice.",
      };
   }

   // ALL FINISHED for today: the first Due item, else the done line.
   if (reads.progressDue) {
      return {
         title: reads.progressDue.label,
         detail: "The first thing due.",
         primary: { label: "Do it now", href: reads.progressDue.href },
      };
   }
   return {
      title: "Today is done. Nothing is due.",
      primary: { label: "See By category", href: "/progress/mistakes" },
   };
}
