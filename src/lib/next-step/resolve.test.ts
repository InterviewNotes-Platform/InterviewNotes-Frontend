import { describe, expect, it } from "vitest";
import { resolveLearn, resolvePractice, resolveProgress, type LearnerReads } from "./resolve";
import type { SearchIndex } from "@/lib/search/searchIndex";

/*
 * Every state of the big card (owner-approved Design A, 2026-12-27), tested at the resolution: normal, signed out,
 * nothing started, all finished, loading (the frame's own), read failed and practice switched off. The resolution
 * is positional over reads that already exist — these pins are the fixed match list, so a reordering fails them.
 * Integrator review 8120633072: three read outcomes (answered, not served, failed), practiced decided by attempts
 * of every status, completeness honesty, mistakes never cards.
 */

const lesson = (id: string, track = true, access: "free" | "premium" = "free") => ({
   content_id: `lesson.${id}`,
   type: "lesson" as const,
   slug: id,
   title: `Lesson ${id}`,
   summary: "",
   tags: [],
   access,
   href: `/lessons/${id}`,
   placements: track ? [{ track_slug: "main", track_title: "Main Track", module_key: "m1", module_title: "Module 1", primary: true }] : [],
});
const problem = (id: string, access: "free" | "premium" = "free", track = true, tags: string[] = ["practice-ready"]) => ({
   content_id: `problem.${id}`,
   type: "problem" as const,
   slug: id,
   title: `Problem ${id}`,
   summary: "",
   tags,
   access,
   href: `/problems/${id}`,
   placements: track ? [{ track_slug: "main", track_title: "Main Track", module_key: "m2", module_title: "Module 2", primary: true }] : [],
});

const INDEX: SearchIndex = {
   items: [lesson("one"), lesson("two"), lesson("three", true, "premium"), problem("first"), problem("second", "premium")],
   tracks: [
      {
         slug: "main",
         title: "Main Track",
         modules: [
            { key: "m1", title: "Module 1", items: ["lesson.one", "lesson.two", "lesson.three"] },
            { key: "m2", title: "Module 2", items: ["problem.first", "problem.second"] },
         ],
      },
   ],
};

const noItems = { recentIds: [] as string[], completedIds: new Set<string>(), completedComplete: true };
const noAttempts = { open: [] as { contentId: string; attemptHref: string; interviewHref?: string; stagesDone: number; stagesTotal: number; updatedAt: string }[], practicedIds: new Set<string>(), complete: true };

const base: LearnerReads = {
   signedIn: false,
   itemStates: { kind: "notServed" },
   attempts: { kind: "notServed" },
   premium: false,
   practiceOn: true,
   preparationOn: true,
   mistakesDue: { kind: "notServed" },
   todayItems: { kind: "notServed" },
};

const signedIn = (over: Partial<LearnerReads> = {}): LearnerReads => ({
   ...base,
   signedIn: true,
   itemStates: { kind: "answered", data: noItems },
   attempts: { kind: "answered", data: noAttempts },
   mistakesDue: { kind: "answered", data: { count: 0, first: null } },
   todayItems: { kind: "answered", data: [] },
   ...over,
});

const withItems = (recentIds: string[], completedIds: string[] = [], complete = true) => ({
   kind: "answered" as const,
   data: { recentIds, completedIds: new Set(completedIds), completedComplete: complete },
});
type OpenAttempt = { contentId: string; attemptHref: string; interviewHref?: string; stagesDone?: number; stagesTotal?: number; updatedAt?: string };
const withAttempts = (practicedIds: string[] = [], open: OpenAttempt[] = [], complete = true) => ({
   kind: "answered" as const,
   data: {
      open: open.map((attempt) => ({ stagesDone: 1, stagesTotal: 5, updatedAt: new Date(Date.now() - 3 * 60000).toISOString(), ...attempt })),
      practicedIds: new Set(practicedIds),
      complete,
   },
});
const mistakes = (count: number, title = "indexing") => ({ kind: "answered" as const, data: { count, first: count ? { label: `Revise: ${title}` } : null } });
const plan = (items: { label: string; href: string; done: boolean; minutes?: number; action?: string; contentId?: string }[]) => ({ kind: "answered" as const, data: items.map((item) => ({ minutes: 30, ...item })) });

describe("learn, signed out", () => {
   it("offers the first Lesson of the first Track with the sign-in secondary keeping the page", () => {
      const card = resolveLearn(INDEX, base);
      expect(card.title).toBe("Lesson one");
      expect(card.primary).toEqual({ label: "Start reading", href: "/lessons/one" });
      expect(card.signIn?.label).toBe("Sign in to keep your place");
      expect(card.signIn?.href).toBe("/login?redirect=%2Ftracks");
   });

   it("never offers a Premium lesson to a visitor", () => {
      const index: SearchIndex = { ...INDEX, items: [lesson("three", true, "premium"), ...INDEX.items.filter((row) => row.content_id !== "lesson.three")] };
      index.tracks = [{ ...INDEX.tracks[0], modules: [{ key: "m1", title: "Module 1", items: ["lesson.three", "lesson.one"] }, INDEX.tracks[0].modules[1]] }];
      const card = resolveLearn(index, base);
      expect(card.primary.href).toBe("/lessons/one");
   });
});

describe("learn, nothing started", () => {
   it("is the signed-out card without the sign-in button", () => {
      const card = resolveLearn(INDEX, signedIn());
      expect(card.primary).toEqual({ label: "Start reading", href: "/lessons/one" });
      expect(card.signIn).toBeUndefined();
   });

   it("not served is the nothing-started card — no error line, no Try again (integrator review 8120633072/2)", () => {
      const card = resolveLearn(INDEX, { ...signedIn(), itemStates: { kind: "notServed" } });
      expect(card.primary).toEqual({ label: "Start reading", href: "/lessons/one" });
      expect(card.note).toBeUndefined();
      expect(card.retry).toBeUndefined();
   });
});

describe("learn, normal", () => {
   it("first match: the Lesson in progress — visited, not completed — is Continue reading", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: withItems(["lesson.two", "problem.first"]) }));
      expect(card.title).toBe("Lesson two");
      expect(card.primary).toEqual({ label: "Continue reading", href: "/lessons/two" });
   });

   it("a completed lesson is not the lesson in progress", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: withItems(["lesson.one"], ["lesson.one"]) }));
      expect(card.title).toBe("Lesson two");
      expect(card.primary.label).toBe("Continue reading");
   });

   it("a Premium lesson in progress is skipped for a free reader", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: withItems(["lesson.three", "lesson.two"]) }));
      expect(card.title).toBe("Lesson two");
   });

   it("a member may continue a Premium lesson", () => {
      const card = resolveLearn(INDEX, signedIn({ premium: true, itemStates: withItems(["lesson.three"]) }));
      expect(card.title).toBe("Lesson three");
   });
});

describe("learn, all finished", () => {
   const finished = signedIn({ itemStates: withItems(["lesson.three"], ["lesson.one", "lesson.two", "lesson.three"]), premium: true });
   it("names mistakes to revise first — never cards (integrator review 8120633072/5)", () => {
      const card = resolveLearn(INDEX, { ...finished, mistakesDue: mistakes(3) });
      expect(card.title).toBe("3 mistakes to revise");
      expect(card.primary.href).toBe("/progress/mistakes");
   });
   it("one mistake agrees singular", () => {
      expect(resolveLearn(INDEX, { ...finished, mistakesDue: mistakes(1) }).title).toBe("1 mistake to revise");
   });
   it("else browses Knowledge", () => {
      const card = resolveLearn(INDEX, finished);
      expect(card.primary.label).toBe("Browse Knowledge");
   });
   it("an incomplete completed-list never claims everything is read (integrator review 8120633072/7)", () => {
      const card = resolveLearn(INDEX, signedIn({ premium: true, itemStates: withItems(["lesson.three"], ["lesson.one", "lesson.two", "lesson.three"], false) }));
      expect(card.title).not.toBe("Every Lesson is read.");
      expect(card.title).not.toMatch(/mistakes to revise/);
   });
});

describe("learn, one Track finished, others unread (Devin Review 0002)", () => {
   const otherLesson = { ...lesson("other"), content_id: "lesson.other", slug: "other", title: "Lesson other", href: "/lessons/other", placements: [{ track_slug: "second", track_title: "Second Track", module_key: "s1", module_title: "Second module", primary: true }] };
   const twoTracks: SearchIndex = {
      items: [...INDEX.items, otherLesson],
      tracks: [...INDEX.tracks, { slug: "second", title: "Second Track", modules: [{ key: "s1", title: "Second module", items: ["lesson.other"] }] }],
   };
   const finishedMain = signedIn({ premium: true, itemStates: withItems(["lesson.three"], ["lesson.one", "lesson.two", "lesson.three"]) });

   it("never claims everything is read — the unread Track's first Lesson is the next step", () => {
      const card = resolveLearn(twoTracks, finishedMain);
      expect(card.title).toBe("Lesson other");
      expect(card.primary.href).toBe("/lessons/other");
   });

   it("claims it only when every Track is read", () => {
      const card = resolveLearn(twoTracks, signedIn({ premium: true, itemStates: withItems(["lesson.other"], ["lesson.one", "lesson.two", "lesson.three", "lesson.other"]) }));
      expect(card.primary.label).toBe("Browse Knowledge");
   });
});

describe("learn, read failed", () => {
   it("the catalog down reads its own line", () => {
      const card = resolveLearn(null, base);
      // The error line is the title itself (design review, look 4).
      expect(card.title).toBe("Couldn't load Tracks right now.");
      expect(card.note).toBeUndefined();
      expect(card.retry).toBe(true);
   });
   it("the learner-state read down keeps the Lesson title with the honest line as the note (design re-review 8121976864/3)", () => {
      const card = resolveLearn(INDEX, { ...signedIn(), itemStates: { kind: "failed" } });
      expect(card.title).toBe("Lesson one");
      expect(card.note).toBe("Couldn't load your place.");
      expect(card.retry).toBe(true);
      expect(card.primary.href).toBe("/lessons/one");
   });
});

describe("practice, signed out", () => {
   it("offers the first free Problem to read, with the sign-in secondary keeping the page", () => {
      const card = resolvePractice(INDEX, base);
      expect(card.primary).toEqual({ label: "Read the Problem", href: "/problems/first" });
      expect(card.signIn?.label).toBe("Sign in to practice");
      expect(card.signIn?.href).toBe("/login?redirect=%2Fpractice");
   });
});

describe("practice, normal", () => {
   it("first match: the most recently saved open attempt, with the Interview-mode secondary when it exists", () => {
      const card = resolvePractice(INDEX, signedIn({ attempts: withAttempts(["problem.first"], [{ contentId: "problem.first", attemptHref: "/practice/attempts/abc", interviewHref: "/practice/attempts/abc?mode=interview" }]) }));
      expect(card.title).toBe("Problem first");
      expect(card.primary).toEqual({ label: "Continue", href: "/practice/attempts/abc" });
      expect(card.secondary).toEqual({ label: "Interview mode", href: "/practice/attempts/abc?mode=interview" });
   });

   it("the stage line is the one-indexed current stage: a fresh attempt reads Stage 1, never Stage 0", () => {
      const fresh = resolvePractice(INDEX, signedIn({ attempts: withAttempts(["problem.first"], [{ contentId: "problem.first", attemptHref: "/practice/attempts/abc", stagesDone: 0, stagesTotal: 6 }]) }));
      expect(fresh.detail).toMatch(/^Stage 1 of 6 · /);
      const mid = resolvePractice(INDEX, signedIn({ attempts: withAttempts(["problem.first"], [{ contentId: "problem.first", attemptHref: "/practice/attempts/abc", stagesDone: 2, stagesTotal: 6 }]) }));
      expect(mid.detail).toMatch(/^Stage 3 of 6 · /);
      const last = resolvePractice(INDEX, signedIn({ attempts: withAttempts(["problem.first"], [{ contentId: "problem.first", attemptHref: "/practice/attempts/abc", stagesDone: 6, stagesTotal: 6 }]) }));
      expect(last.detail).toMatch(/^Stage 6 of 6 · /);
   });

   it("else the next not-started Problem of the most recently read Track", () => {
      const card = resolvePractice(INDEX, signedIn({ itemStates: withItems(["lesson.one"]) }));
      expect(card.title).toBe("Problem first");
      expect(card.primary).toEqual({ label: "Start practice", href: "/problems/first" });
   });

   it("a Problem only READ is still new — attempts decide, never reading (integrator review 8120633072/6)", () => {
      const card = resolvePractice(INDEX, signedIn({ itemStates: withItems(["lesson.one"], ["problem.first"]) }));
      // problem.first counts as read, not practiced: it is offered as new.
      expect(card.title).toBe("Problem first");
      expect(card.primary.label).toBe("Start practice");
   });

   it("a Problem with a submitted attempt is practiced even when never finished reading", () => {
      const card = resolvePractice(INDEX, signedIn({ premium: true, attempts: withAttempts(["problem.first", "problem.second"]) }));
      expect(card.title).toBe("You practiced every Problem that is open for practice.");
   });
});

describe("practice readiness is the server gate (integrator ruling 8122818526)", () => {
   it("a tagged and an untagged Problem in the most recent Track: the tagged one wins, even when it is later", () => {
      const items = [lesson("one"), problem("first", "free", true, []), problem("tagged")];
      const index: SearchIndex = {
         items,
         tracks: [{ slug: "main", title: "Main Track", modules: [{ key: "m1", title: "Module 1", items: ["lesson.one"] }, { key: "m2", title: "Module 2", items: ["problem.first", "problem.tagged"] }] }],
      };
      const card = resolvePractice(index, signedIn({ itemStates: withItems(["lesson.one"]) }));
      expect(card.title).toBe("Problem tagged");
      expect(card.primary).toEqual({ label: "Start practice", href: "/problems/tagged" });
   });

   it("no tag anywhere: read the first Problem with the honest line, never Start practice", () => {
      const index: SearchIndex = { items: INDEX.items.map((row) => ({ ...row, tags: [] })), tracks: INDEX.tracks };
      const card = resolvePractice(index, signedIn());
      expect(card.primary.label).toBe("Read the Problem");
      expect(card.note).toBe("Practice isn't open for these Problems yet.");
      expect(card.primary.label).not.toBe("Start practice");
   });

   it("every tagged one practiced while untagged ones are left: the open-for-practice line, not the untagged", () => {
      const items = [...INDEX.items.filter((row) => row.content_id !== "problem.second"), problem("second", "free", true, [])];
      const index: SearchIndex = { items, tracks: INDEX.tracks };
      const card = resolvePractice(index, signedIn({ attempts: withAttempts(["problem.first"]) }));
      expect(card.title).toBe("You practiced every Problem that is open for practice.");
   });

   it("a member is never offered a tagged Premium row — a Premium Problem has no practice today", () => {
      const card = resolvePractice(INDEX, signedIn({ premium: true, attempts: withAttempts(["problem.first"]) }));
      // problem.second is Premium and tagged: the only candidate left, and still not offered.
      expect(card.primary.label).not.toBe("Start practice");
   });
});

describe("progress, practice switched off (Devin Review 0006)", () => {
   it("a practice Problem in today's plan never reads Start practice — the reader would refuse it", () => {
      const card = resolveProgress({ ...signedIn(), practiceOn: false, todayItems: { kind: "answered", data: [{ label: "Practice: indexing", href: "/problems/first", done: false, action: "practice_problem", minutes: 30 }] } }, resolveLearn(INDEX, signedIn()));
      expect(card.primary.label).not.toBe("Start practice");
      expect(card.primary.label).toBe("Open");
   });
   it("a practice Problem still reads Start practice with practice on", () => {
      const card = resolveProgress({ ...signedIn(), todayItems: { kind: "answered", data: [{ label: "Practice: indexing", href: "/problems/first", done: false, action: "practice_problem", minutes: 30 }] } }, resolveLearn(INDEX, signedIn()));
      expect(card.primary.label).toBe("Start practice");
   });
});

describe("practice, all finished", () => {
   it("offers Interview mode again", () => {
      const card = resolvePractice(INDEX, signedIn({ premium: true, attempts: withAttempts(["problem.first", "problem.second"]) }));
      expect(card.primary.label).toBe("Practice again in Interview mode");
   });
   it("an incomplete attempts list never claims everything is practiced (integrator review 8120633072/6)", () => {
      const card = resolvePractice(INDEX, signedIn({ premium: true, attempts: withAttempts(["problem.first", "problem.second"], [], false) }));
      expect(card.title).not.toBe("You practiced every Problem that is open for practice.");
   });
});

describe("practice, read failed and switched off", () => {
   it("the attempts read down: browse all plus the honest line and Try again", () => {
      const card = resolvePractice(INDEX, { ...signedIn(), attempts: { kind: "failed" } });
      expect(card.title).toBe("Couldn't load your attempts.");
      expect(card.primary.label).toBe("Browse all Problems");
      expect(card.retry).toBe(true);
   });
   it("item state failing never decides whether attempts failed (integrator review 8120633072/2)", () => {
      const card = resolvePractice(INDEX, { ...signedIn(), itemStates: { kind: "failed" } });
      expect(card.title).not.toBe("Couldn't load your attempts.");
   });
   it("a failed catalog read retries even with practice off, so the card recovers when the catalog wakes", () => {
      const card = resolvePractice(null, { ...signedIn(), practiceOn: false });
      expect(card.retry).toBe(true);
      expect(card.title).toBe("Couldn't load Problems right now.");
   });

   it("switched off: read the first free Problem, the honest line, no start button", () => {
      const card = resolvePractice(INDEX, { ...base, practiceOn: false });
      expect(card.note).toBe("Practice isn't open yet. You can still read Problems.");
      expect(card.primary).toEqual({ label: "Read the Problem", href: "/problems/first" });
      expect(card.primary.label).not.toBe("Start practice");
   });
});

describe("progress", () => {
   it("signed out: the one line with Sign in and the redirect back to Progress (integrator review 8120633072/8)", () => {
      const card = resolveProgress(base, resolveLearn(INDEX, base));
      expect(card.title).toBe("Your plan, what is due and your interview notes, in one place.");
      expect(card.primary).toEqual({ label: "Sign in", href: "/login?redirect=%2Fprogress" });
   });

   it("a learner whose attempts are all submitted still started — practicedIds decides, never the open list (integrator 8121810794/1)", () => {
      const reads = { ...signedIn(), attempts: withAttempts(["problem.first"], []) };
      const card = resolveProgress(reads, resolveLearn(INDEX, reads));
      expect(card.note).not.toBe("Your plan fills in as you read and practice.");
   });

   it("a failed or incomplete read never claims nothing started: Learn's card without the line (integrator 8121810794/1)", () => {
      for (const reads of [
         { ...signedIn(), attempts: { kind: "failed" as const } },
         { ...signedIn(), itemStates: { kind: "failed" as const } },
         { ...signedIn(), attempts: withAttempts([], [], false) },
         { ...signedIn(), itemStates: withItems([], [], false) },
      ]) {
         const card = resolveProgress(reads, resolveLearn(INDEX, reads));
         // Never the nothing-started claim — the read knows nothing about starting. (A failed read's own honest
         // line, "Couldn't load your place.", is a different note and stays.)
         expect(card.note).not.toBe("Your plan fills in as you read and practice.");
      }
      // …while honestly empty reads still carry the nothing-started line.
      const empty = signedIn();
      expect(resolveProgress(empty, resolveLearn(INDEX, empty)).note).toBe("Your plan fills in as you read and practice.");
   });

   it("the preparation experience off is Learn's card (integrator review 8120633072/3)", () => {
      const learn = resolveLearn(INDEX, signedIn());
      const card = resolveProgress({ ...signedIn(), preparationOn: false }, learn);
      expect(card.title).toBe(learn.title);
      expect(card.note).toBeUndefined();
   });

   it("normal: the first item of today's plan with its own button", () => {
      const card = resolveProgress(signedIn({ todayItems: plan([{ label: "Practice a Problem", href: "/problems/first", done: false }]) }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Practice a Problem");
      expect(card.kicker).toBe("From today's plan");
      expect(card.detail).toBe("About 30 minutes");
      expect(card.primary.href).toBe("/problems/first");
   });

   it("skips finished items to the first unfinished", () => {
      const card = resolveProgress(
         signedIn({
            todayItems: plan([
               { label: "Done one", href: "/a", done: true },
               { label: "Open one", href: "/b", done: false },
            ]),
         }),
         resolveLearn(INDEX, signedIn())
      );
      expect(card.title).toBe("Open one");
   });

   it("nothing started: Learn's card plus the honest line", () => {
      const learn = resolveLearn(INDEX, signedIn());
      const card = resolveProgress(signedIn(), learn);
      expect(card.title).toBe(learn.title);
      expect(card.note).toBe("Your plan fills in as you read and practice.");
   });

   it("today done with nothing due: the done line, See By category at its anchor (integrator review 8120633072/4)", () => {
      const card = resolveProgress(signedIn({ itemStates: withItems(["lesson.one"]) }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Today is done. Nothing is due.");
      expect(card.primary).toEqual({ label: "See By category", href: "/progress#by-category" });
   });

   it("today done with something due: the first due item", () => {
      const card = resolveProgress(signedIn({ mistakesDue: mistakes(2), itemStates: withItems(["lesson.one"]) }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Revise: indexing");
      expect(card.primary.href).toBe("/progress/mistakes");
   });

   it("a failed revision read never becomes 'nothing is due' (integrator review 8120633072/3)", () => {
      const card = resolveProgress(signedIn({ mistakesDue: { kind: "failed" }, itemStates: withItems(["lesson.one"]) }), resolveLearn(INDEX, signedIn()));
      expect(card.title).not.toBe("Today is done. Nothing is due.");
   });

   it("read failed: the honest line with Try again and the Start reading secondary", () => {
      const card = resolveProgress({ ...signedIn(), todayItems: { kind: "failed" } }, resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Couldn't load your plan.");
      expect(card.retry).toBe(true);
      expect(card.secondary?.label).toBe("Start reading");
   });
});

describe("the Track-colour fields (the launch layout: kicker, slug and meter on Lesson offers only)", () => {
   it("signed out: the first Lesson carries the kicker, the slug and a zero meter — honestly, nothing is read", () => {
      const card = resolveLearn(INDEX, { ...base, signedIn: false });
      expect(card.kicker).toBe("Main Track · Lesson 1");
      expect(card.trackSlug).toBe("main");
      expect(card.meter).toEqual({ read: 0, total: 3 });
   });

   it("the Lesson in progress carries the meter of its own completed lessons", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: { kind: "answered", data: { recentIds: ["lesson.two"], completedIds: new Set(["lesson.one"]), completedComplete: true } } }));
      expect(card.kicker).toBe("Main Track · Lesson 2");
      expect(card.meter).toEqual({ read: 1, total: 3 });
   });

   it("a failed or unserved read never carries the meter — nothing honest can answer the count", () => {
      const failed = resolveLearn(INDEX, signedIn({ itemStates: { kind: "failed" } }));
      expect(failed.meter).toBeUndefined();
      const notServed = resolveLearn(INDEX, { ...signedIn(), itemStates: { kind: "notServed" } });
      expect(notServed.meter).toBeUndefined();
      expect(notServed.kicker).toBe("Main Track · Lesson 1");
   });

   it("Practice cards never carry a Track, whatever they offer", () => {
      const card = resolvePractice(INDEX, signedIn());
      expect(card.trackSlug).toBeUndefined();
      expect(card.meter).toBeUndefined();
      expect(card.kicker).toBeUndefined();
   });

   it("the Progress plan card: a Lesson entry wears the Track, a practice entry never does", () => {
      const lessonCard = resolveProgress(
         signedIn({ todayItems: plan([{ label: "Lesson one", href: "/lessons/one", done: false, action: "complete_catalog_item", contentId: "lesson.one", minutes: 25 }]) }),
         resolveLearn(INDEX, signedIn()),
         INDEX
      );
      expect(lessonCard.kicker).toBe("From today's plan · Main Track");
      expect(lessonCard.trackSlug).toBe("main");
      expect(lessonCard.detail).toBe("About 25 minutes");
      const practiceCard = resolveProgress(
         signedIn({ todayItems: plan([{ label: "Problem first", href: "/problems/first", done: false, action: "practice_problem", contentId: "problem.first", minutes: 40 }]) }),
         resolveLearn(INDEX, signedIn()),
         INDEX
      );
      // the Problem sits in a Track too, so its kicker names it honestly — but the colour never applies
      expect(practiceCard.trackSlug).toBeUndefined();
      expect(practiceCard.kicker).toBe("From today's plan · Main Track");
   });
});

describe("the card is never empty", () => {
   it("an empty catalog still resolves a card in every area", () => {
      const empty: SearchIndex = { items: [], tracks: [] };
      expect(resolveLearn(empty, base).primary.label).toBeTruthy();
      expect(resolvePractice(empty, base).primary.label).toBeTruthy();
      expect(resolveProgress(base, resolveLearn(empty, base)).primary.label).toBeTruthy();
   });
});
