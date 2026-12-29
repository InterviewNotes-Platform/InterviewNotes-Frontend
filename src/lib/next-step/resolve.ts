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
   /** The kicker line above the title — a Lesson card's "{Track} · Lesson n", a plan card's "From today's
       plan · {Track}" — never present where the card offers no Track. */
   kicker?: string;
   /** The slug of the Track the kicker names, so the card can wear the Track colour (its family is keyed by
       slug, never by title). Absent: no colour, exactly as before. */
   trackSlug?: string;
   /** The meter line with its rail: "{read} of {total} read" — the Track's own lesson count, the reader's
       completed lessons inside it. Signed out the read count is zero, never absent. */
   meter?: { read: number; total: number };
   primary: CardAction;
   secondary?: CardAction;
   /** A failed read offers its retry beside the fallback actions. */
   retry?: boolean;
   /** No sign-in control for a signed-in reader, wherever the fallback copy is the signed-out card's. */
   signIn?: CardAction;
};

/** One learner read's three honest outcomes (integrator review 8120633072/2): answered with data, not served on
    this deployment (never an error, never a retry), or failed. */
export type ReadOutcome<T> = { kind: "answered"; data: T } | { kind: "notServed" } | { kind: "failed" };

export type LearnerReads = {
   signedIn: boolean;
   /** The visited-and-completed picture. `completedComplete` is false when the pagination bound was hit: the
       completed list may be longer than what was read, so nothing may claim everything is read or practiced. */
   itemStates: ReadOutcome<{
      /** Recent visits, newest first. */
      recentIds: readonly string[];
      completedIds: ReadonlySet<string>;
      completedComplete: boolean;
   }>;
   /** Practice attempts of EVERY status (integrator review 8120633072/6): the open ones most recently saved
       first, and every practiced content id — a submitted or revealed attempt means practiced, a read one does
       not. `complete` is false when the pagination bound was hit. */
   attempts: ReadOutcome<{
      open: readonly { contentId: string; attemptHref: string; interviewHref?: string; stagesDone: number; stagesTotal: number; updatedAt: string }[];
      practicedIds: ReadonlySet<string>;
      complete: boolean;
   }>;
   /** Entitlement: a member reads Premium items; everybody reads free ones. */
   premium: boolean;
   /** Practice is switched on for this deployment. */
   practiceOn: boolean;
   /** The preparation experience is switched on for this deployment. */
   preparationOn: boolean;
   /** Mistakes due now (the revision schedule read, whose rows are mistakes) — answered count, not served, or failed. */
   mistakesDue: ReadOutcome<{ count: number; first: { label: string } | null }>;
   /** The preparation plan's Today entries, first first; null where not answered. `minutes` is the entry's own
       planned minutes from the plan read; `contentId` is set exactly where the entry is a catalog item. */
   todayItems: ReadOutcome<readonly { label: string; action?: string; href: string; done: boolean; minutes: number; contentId?: string }[]>;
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

/** "just now / 3 minutes ago / 2 hours ago / yesterday / 4 days ago" — the relative line the continue card
    carries (design 8122053097/2). */
export function relativeSaved(iso: string, now = Date.now()): string {
   const then = Date.parse(iso);
   if (!Number.isFinite(then)) return "recently";
   const minutes = Math.max(0, Math.floor((now - then) / 60000));
   if (minutes < 1) return "just now";
   if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"} ago`;
   const hours = Math.floor(minutes / 60);
   if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
   const days = Math.floor(hours / 24);
   if (days === 1) return "yesterday";
   return `${days} days ago`;
}

/** The lesson's own context line (design review, look 3): "{Track title} · Lesson N", N its ordinal among the
    Track's lessons in module order. */
export function lessonContext(index: SearchIndex, trackSlug: string, lessonId: string): string | null {
   const track = index.tracks.find(({ slug }) => slug === trackSlug);
   if (!track) return null;
   let ordinal = 0;
   for (const mod of track.modules) {
      for (const id of mod.items) {
         const row = rowById(index, id);
         if (row?.type !== "lesson") continue;
         ordinal += 1;
         if (id === lessonId) return `${track.title} · Lesson ${ordinal}`;
      }
   }
   return null;
}

/** The meter of a Track's lessons (F1/L6): "{read} of {total} read" — total is every lesson of the Track in
    the index (the published outline's own count), read the completed ids among them. Signed out reads zero. */
export function trackLessonMeter(index: SearchIndex, trackSlug: string, completed: ReadonlySet<string>): { read: number; total: number } | null {
   const track = index.tracks.find(({ slug }) => slug === trackSlug);
   if (!track) return null;
   let total = 0;
   let read = 0;
   for (const mod of track.modules) {
      for (const id of mod.items) {
         const row = rowById(index, id);
         if (row?.type !== "lesson") continue;
         total += 1;
         if (completed.has(id)) read += 1;
      }
   }
   return total > 0 ? { read, total } : null;
}

/** The Track-colour fields a Lesson offer carries: the kicker context, the slug for the family, the meter. */
function lessonCardFields(index: SearchIndex, row: SearchRow, completed: ReadonlySet<string>): { kicker?: string; trackSlug?: string; meter?: { read: number; total: number } } {
   const trackSlug = (row.placements.find(({ primary }) => primary) ?? row.placements[0])?.track_slug;
   if (!trackSlug) return {};
   const kicker = lessonContext(index, trackSlug, row.content_id) ?? undefined;
   const meter = trackLessonMeter(index, trackSlug, completed) ?? undefined;
   return { kicker, trackSlug, meter };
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
      // The error line is the title itself (design review, look 4): the page heading is not repeated under it.
      return {
         title: "Couldn't load Tracks right now.",
         primary: { label: "Try again", href: "" },
         retry: true,
      };
   }
   const first = firstLessonOfFirstTrack(index, reads.premium);

   if (!reads.signedIn) {
      // SIGNED OUT: the first Lesson of the first Track — the meter reads zero, honestly: nothing is read.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         ...(first ? lessonCardFields(index, first, new Set<string>()) : {}),
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
         signIn: { label: "Sign in to keep your place", href: "/login?redirect=%2Ftracks" },
      };
   }

   if (reads.itemStates.kind === "failed") {
      // READ FAILED (signed in): the Lesson title stays the title (design re-review 8121976864/3); the honest
      // line is the note, with Try again.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         note: "Couldn't load your place.",
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
         retry: true,
      };
   }

   if (reads.itemStates.kind === "notServed") {
      // NOT SERVED (integrator review 8120633072/2): the nothing-started card, no error line, no Try again —
      // the retry could never help where the deployment does not serve the read. The kicker is the item's own;
      // the meter stays out, because nothing honest can answer the read count.
      const fields = first ? lessonCardFields(index, first, new Set<string>()) : {};
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         kicker: fields.kicker,
         trackSlug: fields.trackSlug,
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
      };
   }

   const { recentIds, completedIds, completedComplete } = reads.itemStates.data;
   const started = recentIds.length > 0 || completedIds.size > 0;

   if (!started) {
      // NOTHING STARTED: the signed-out card without the sign-in button — the meter reads zero, honestly.
      return {
         title: first?.title ?? "Learn in order, one Track at a time.",
         ...(first ? lessonCardFields(index, first, completedIds) : {}),
         primary: { label: "Start reading", href: first?.href ?? "/tracks" },
      };
   }

   // NORMAL, first match: the Lesson in progress — the most recent visit that is a lesson, not completed.
   for (const id of recentIds) {
      const row = rowById(index, id);
      if (row?.type === "lesson" && !completedIds.has(id) && allowed(row, reads.premium)) {
         return {
            title: row.title,
            ...lessonCardFields(index, row, completedIds),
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
            ...lessonCardFields(index, next, completedIds),
            primary: { label: "Continue reading", href: next.href },
         };
      }
   }

   // A finished Track is not a finished curriculum (Devin Review 0002): the Tracks nobody visited yet are not
   // in the recent list at all. Before anything may claim everything is read, the remaining Tracks answer in
   // index order — the first unread allowed Lesson anywhere is the next step.
   for (const track of index.tracks) {
      const next = nextUnreadInTrack(index, track.slug, completedIds, reads.premium);
      if (next) {
         return {
            title: next.title,
            ...lessonCardFields(index, next, completedIds),
            primary: { label: "Continue reading", href: next.href },
         };
      }
   }

   // ALL FINISHED — but only a complete completed-list may claim it (integrator review 8120633072/7): where the
   // pagination bound was hit, finished Lessons can come back as unread, so the card never claims everything
   // is read and falls back to the library instead.
   if (!completedComplete) {
      return {
         title: "The library stays for looking things up.",
         detail: "Your reading keeps its place here.",
         primary: { label: "Browse Knowledge", href: "/knowledge" },
      };
   }
   const mistakes = reads.mistakesDue.kind === "answered" ? reads.mistakesDue.data.count : 0;
   if (mistakes > 0) {
      return {
         title: `${mistakes} mistake${mistakes === 1 ? "" : "s"} to revise`,
         detail: "Everything is read; revision keeps it.",
         primary: { label: "Review now", href: "/progress/mistakes" },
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

   // A failed catalog read is a failed read regardless of the practice switch (Devin Review on the launch
   // layout): the retry must reach the card — and with it the automatic retry — even while practice is off,
   // or the card never picks the first readable Problem up when the catalog wakes.
   if (!index) {
      return {
         title: "Couldn't load Problems right now.",
         primary: { label: "Try again", href: "" },
         retry: true,
      };
   }

   // PRACTICE SWITCHED OFF: a normal page, the first free Problem to read, the honest line, no start button.
   if (!reads.practiceOn) {
      return {
         title: first?.title ?? "Practice, one Problem at a time.",
         note: "Practice isn't open yet. You can still read Problems.",
         primary: { label: "Read the Problem", href: first?.href ?? "/problems" },
      };
   }

   if (!reads.signedIn) {
      return {
         title: first?.title ?? "Practice, one Problem at a time.",
         detail: first?.summary || undefined,
         primary: { label: "Read the Problem", href: first?.href ?? "/problems" },
         signIn: { label: "Sign in to practice", href: "/login?redirect=%2Fpractice" },
      };
   }

   // Only the attempts read decides whether attempts failed (integrator review 8120633072/2): item state has
   // nothing to do with it. Not served is never an error: the nothing-started reading of the public catalog.
   if (reads.attempts.kind === "failed") {
      return {
         title: "Couldn't load your attempts.",
         primary: { label: "Browse all Problems", href: "/problems" },
         retry: true,
      };
   }

   if (reads.attempts.kind === "answered") {
      // NORMAL, first match: the most recently saved open attempt.
      const open = reads.attempts.data.open[0];
      if (open) {
         const row = rowById(index, open.contentId);
         return {
            title: row?.title ?? "Your open attempt",
            detail: `Stage ${Math.min(open.stagesDone + 1, open.stagesTotal)} of ${open.stagesTotal} · saved ${relativeSaved(open.updatedAt)}`,
            primary: { label: "Continue", href: open.attemptHref },
            secondary: open.interviewHref ? { label: "Interview mode", href: open.interviewHref } : undefined,
         };
      }
   }

   // Practiced means practiced (integrator review 8120633072/6): attempts of every status decide, never the
   // reading state — a Problem somebody only read is new, and one with a submitted attempt is practiced.
   // Where either read is unserved or incomplete, nothing claims that everything is practiced.
   const practiced = reads.attempts.kind === "answered" ? reads.attempts.data.practicedIds : new Set<string>();
   const attemptsComplete = reads.attempts.kind === "answered" && reads.attempts.data.complete;
   const recentIds = reads.itemStates.kind === "answered" ? reads.itemStates.data.recentIds : [];

   // Practice readiness is the server's gate, read off the index (integrator ruling 8122818526): only a free
   // Problem carrying the tag practice-ready may be offered Start practice — a Premium Problem has no practice
   // today, for members either, and the Problem page's own capability check stays the final word.
   const ready = (row: SearchRow | null | undefined): row is SearchRow =>
      row?.type === "problem" && row.access === "free" && row.tags.includes("practice-ready") && !practiced.has(row.content_id);

   // Next: the next not-started practice-ready Problem of the most recently read Track.
   for (const id of recentIds) {
      const track = trackOf(index, id);
      if (!track) continue;
      for (const mod of track.modules) {
         for (const itemId of mod.items) {
            const row = rowById(index, itemId);
            if (ready(row)) {
               return {
                  title: row.title,
                  detail: row.summary || undefined,
                  primary: { label: "Start practice", href: row.href },
               };
            }
         }
      }
      break;
   }

   // Next: the first released not-started practice-ready Problem in hub order.
   const notStarted = index.items.find((row) => ready(row));
   if (notStarted) {
      return {
         title: notStarted.title,
         detail: notStarted.summary || undefined,
         primary: { label: "Start practice", href: notStarted.href },
      };
   }

   // No Problem is open for practice at all (integrator ruling 8122818526/2): the first Problem the reader may
   // open, to read — never Start practice.
   const anyReady = index.items.some((row) => row.type === "problem" && row.access === "free" && row.tags.includes("practice-ready"));
   if (!anyReady) {
      return {
         title: first?.title ?? "Practice, one Problem at a time.",
         note: "Practice isn't open for these Problems yet.",
         primary: { label: "Read the Problem", href: first?.href ?? "/problems" },
      };
   }

   // ALL FINISHED — only where the attempts list is certainly complete (integrator review 8120633072/6).
   if (first && attemptsComplete) {
      // The interview mode belongs to a Problem practice actually opens (integrator 8122945153): the first
      // practice-ready one, never a Problem without the tag — every tagged one is practiced, but readiness is
      // about the mode, not the learner.
      const firstReady = index.items.find((row) => row.type === "problem" && row.access === "free" && row.tags.includes("practice-ready"));
      return {
         title: "You practiced every Problem that is open for practice.",
         detail: "Under interview conditions it is new again.",
         primary: { label: "Practice again in Interview mode", href: (firstReady ?? first).href },
      };
   }
   return {
      title: "Practice, one Problem at a time.",
      primary: { label: "Browse all Problems", href: "/problems" },
   };
}

/* ————— PROGRESS ————— */

export function resolveProgress(reads: LearnerReads, learnFallback: NextStepModel, index?: SearchIndex | null): NextStepModel {
   if (!reads.signedIn) {
      // SIGNED OUT: one line and Sign in with the redirect back (integrator review 8120633072/8); /progress
      // is in the sign-in allowlist.
      return {
         title: "Your plan, what is due and your interview notes, in one place.",
         primary: { label: "Sign in", href: "/login?redirect=%2Fprogress" },
      };
   }

   // The preparation experience off (integrator review 8120633072/3): Learn's card — there is no plan to read.
   if (!reads.preparationOn) {
      return learnFallback;
   }

   if (reads.todayItems.kind === "failed") {
      return {
         title: "Couldn't load your plan.",
         primary: { label: "Try again", href: "" },
         retry: true,
         secondary: { label: "Start reading", href: "/tracks" },
      };
   }

   if (reads.todayItems.kind === "answered") {
      const unfinished = reads.todayItems.data.find((item) => !item.done);
      if (unfinished) {
         // NORMAL: the first item of today's plan with its own button — the read carries no completion,
         // so nothing here is called unfinished (integrator review 8120633072, small). The kicker is the plan's
         // own, with the Track where the entry is a catalog item that sits in one; the colour — and with it the
         // meter — belongs to a Lesson entry alone, never a Problem (the launch-layout decision).
         const wantsPractice = unfinished.action === "practice_problem" || unfinished.action === "external_coding";
         const doing = wantsPractice && reads.practiceOn ? "Start practice" : unfinished.action === "revise_mistake" || unfinished.action === "review_note" ? "Review" : "Open";
         const row = unfinished.contentId && index ? rowById(index, unfinished.contentId) : undefined;
         const lesson = row?.type === "lesson" ? row : undefined;
         const trackSlug = ((row?.placements.find(({ primary }) => primary) ?? row?.placements[0])?.track_slug) || undefined;
         const trackTitle = trackSlug && index ? index.tracks.find(({ slug }) => slug === trackSlug)?.title : undefined;
         return {
            title: unfinished.label,
            kicker: trackTitle ? `From today's plan · ${trackTitle}` : "From today's plan",
            trackSlug: lesson ? trackSlug : undefined,
            detail: `About ${unfinished.minutes} minutes`,
            primary: { label: doing, href: unfinished.href },
         };
      }
   }

   // Practiced means practiced (integrator 8121810794/1): a submitted attempt is a started learner exactly as an
   // open one is, so the open list never decides this — practicedIds does.
   const anythingStarted =
      (reads.itemStates.kind === "answered" && (reads.itemStates.data.recentIds.length > 0 || reads.itemStates.data.completedIds.size > 0)) ||
      (reads.attempts.kind === "answered" && reads.attempts.data.practicedIds.size > 0);
   // A failed or incomplete read knows nothing about starting: the nothing-started line would be a claim the
   // reads cannot make, so the card is Learn's without it.
   const startingUnknown =
      reads.itemStates.kind === "failed" ||
      reads.attempts.kind === "failed" ||
      (reads.itemStates.kind === "answered" && !reads.itemStates.data.completedComplete) ||
      (reads.attempts.kind === "answered" && !reads.attempts.data.complete);
   if (!anythingStarted) {
      // NOTHING STARTED: Learn's card plus the honest line — only when the reads can honestly say nothing started.
      return startingUnknown
         ? { ...learnFallback }
         : {
              ...learnFallback,
              note: "Your plan fills in as you read and practice.",
           };
   }

   // ALL FINISHED for today: the first due mistake, else the done line — but the done line only after BOTH
   // reads answered (integrator review 8120633072/3): a failed revision read must never become "nothing is due".
   if (reads.mistakesDue.kind === "answered") {
      if (reads.mistakesDue.data.first) {
         return {
            title: reads.mistakesDue.data.first.label,
            detail: "The first thing due.",
            primary: { label: "Review", href: "/progress/mistakes" },
         };
      }
      if (reads.todayItems.kind === "answered") {
         return {
            title: "Today is done. Nothing is due.",
            primary: { label: "See By category", href: "/progress#by-category" },
         };
      }
   }
   // Anything unreadable degrades to Learn rather than claiming a state the reads did not answer.
   return learnFallback;
}
