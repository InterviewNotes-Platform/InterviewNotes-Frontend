import { describe, expect, it } from "vitest";
import { resolveLearn, resolvePractice, resolveProgress, type LearnerReads } from "./resolve";
import type { SearchIndex } from "@/lib/search/searchIndex";

/*
 * Every state of the big card (owner-approved Design A, 2026-12-27), tested at the resolution: normal, signed out,
 * nothing started, all finished, loading (the frame's own), read failed and practice switched off. The resolution
 * is positional over reads that already exist — these pins are the fixed match list, so a reordering fails them.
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
const problem = (id: string, access: "free" | "premium" = "free", track = true) => ({
   content_id: `problem.${id}`,
   type: "problem" as const,
   slug: id,
   title: `Problem ${id}`,
   summary: "",
   tags: [],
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

const base: LearnerReads = {
   signedIn: false,
   itemStates: null,
   openAttempts: [],
   premium: false,
   practiceOn: true,
   cardsDue: null,
   todayItems: [],
   progressDue: null,
};

const signedIn = (over: Partial<LearnerReads> = {}): LearnerReads => ({
   ...base,
   signedIn: true,
   itemStates: { recentIds: [], completedIds: new Set() },
   ...over,
});

describe("learn, signed out", () => {
   it("offers the first Lesson of the first Track with the sign-in secondary", () => {
      const card = resolveLearn(INDEX, base);
      expect(card.title).toBe("Lesson one");
      expect(card.primary).toEqual({ label: "Start reading", href: "/lessons/one" });
      expect(card.signIn?.label).toBe("Sign in to keep your place");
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
});

describe("learn, normal", () => {
   it("first match: the Lesson in progress — visited, not completed — is Continue reading", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: { recentIds: ["lesson.two", "problem.first"], completedIds: new Set() } }));
      expect(card.title).toBe("Lesson two");
      expect(card.primary).toEqual({ label: "Continue reading", href: "/lessons/two" });
   });

   it("a completed lesson is not the lesson in progress", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: { recentIds: ["lesson.one"], completedIds: new Set(["lesson.one"]) } }));
      // Falls through to the next unread of the most recently read Track: lesson two.
      expect(card.title).toBe("Lesson two");
      expect(card.primary.label).toBe("Continue reading");
   });

   it("a Premium lesson in progress is skipped for a free reader", () => {
      const card = resolveLearn(INDEX, signedIn({ itemStates: { recentIds: ["lesson.three", "lesson.two"], completedIds: new Set() } }));
      expect(card.title).toBe("Lesson two");
   });

   it("a member may continue a Premium lesson", () => {
      const card = resolveLearn(INDEX, signedIn({ premium: true, itemStates: { recentIds: ["lesson.three"], completedIds: new Set() } }));
      expect(card.title).toBe("Lesson three");
   });
});

describe("learn, all finished", () => {
   const finished = signedIn({ itemStates: { recentIds: ["lesson.three"], completedIds: new Set(["lesson.one", "lesson.two", "lesson.three"]) }, premium: true });
   it("reviews the due cards first", () => {
      const card = resolveLearn(INDEX, { ...finished, cardsDue: 3 });
      expect(card.title).toBe("Review 3 cards");
   });
   it("one card agrees singular", () => {
      expect(resolveLearn(INDEX, { ...finished, cardsDue: 1 }).title).toBe("Review 1 card");
   });
   it("else browses Knowledge", () => {
      const card = resolveLearn(INDEX, finished);
      expect(card.primary.label).toBe("Browse Knowledge");
   });
});

describe("learn, read failed", () => {
   it("the catalog down reads its own line", () => {
      const card = resolveLearn(null, base);
      expect(card.note).toBe("Couldn't load Tracks right now.");
      expect(card.retry).toBe(true);
   });
   it("the learner-state read down is the signed-out card plus the honest line", () => {
      const card = resolveLearn(INDEX, { ...signedIn(), itemStates: null });
      expect(card.note).toBe("Couldn't load your place.");
      expect(card.retry).toBe(true);
      expect(card.primary.href).toBe("/lessons/one");
   });
});

describe("practice, signed out", () => {
   it("offers the first free Problem to read, with the sign-in secondary", () => {
      const card = resolvePractice(INDEX, base);
      expect(card.primary).toEqual({ label: "Read the Problem", href: "/problems/first" });
      expect(card.signIn?.label).toBe("Sign in to practice");
   });
});

describe("practice, normal", () => {
   it("first match: the most recently saved open attempt, with the Interview-mode secondary when it exists", () => {
      const card = resolvePractice(INDEX, signedIn({ openAttempts: [{ contentId: "problem.first", attemptHref: "/practice/attempts/abc", interviewHref: "/practice/attempts/abc?mode=interview" }] }));
      expect(card.title).toBe("Problem first");
      expect(card.primary).toEqual({ label: "Continue", href: "/practice/attempts/abc" });
      expect(card.secondary).toEqual({ label: "Interview mode", href: "/practice/attempts/abc?mode=interview" });
   });

   it("else the next not-started Problem of the most recently read Track", () => {
      const card = resolvePractice(INDEX, signedIn({ itemStates: { recentIds: ["lesson.one"], completedIds: new Set() } }));
      expect(card.title).toBe("Problem first");
      expect(card.primary).toEqual({ label: "Start practice", href: "/problems/first" });
   });

   it("a started-but-free-track problem completed falls to hub order", () => {
      const card = resolvePractice(INDEX, signedIn({ itemStates: { recentIds: ["lesson.one"], completedIds: new Set(["problem.first"]) } }));
      // problem.first is completed; problem.second is premium — a free reader has nothing and reaches the all-finished line.
      expect(card.title).toBe("Every Problem is practiced.");
   });
});

describe("practice, all finished", () => {
   it("offers Interview mode again", () => {
      const card = resolvePractice(INDEX, signedIn({ premium: true, itemStates: { recentIds: ["problem.second"], completedIds: new Set(["problem.first", "problem.second"]) } }));
      expect(card.primary.label).toBe("Practice again in Interview mode");
   });
});

describe("practice, read failed and switched off", () => {
   it("the attempts read down: browse all plus the honest line and Try again", () => {
      const card = resolvePractice(INDEX, { ...signedIn(), openAttempts: null });
      expect(card.note).toBe("Couldn't load your attempts.");
      expect(card.primary.label).toBe("Browse all Problems");
      expect(card.retry).toBe(true);
   });
   it("switched off: read the first free Problem, the honest line, no start button", () => {
      const card = resolvePractice(INDEX, { ...base, practiceOn: false });
      expect(card.note).toBe("Practice isn't open yet. You can still read Problems.");
      expect(card.primary).toEqual({ label: "Read the Problem", href: "/problems/first" });
      expect(card.primary.label).not.toBe("Start practice");
   });
});

describe("progress", () => {
   it("signed out: the one line with Sign in and no redirect", () => {
      const card = resolveProgress(base, resolveLearn(INDEX, base));
      expect(card.title).toBe("Your plan, what is due and your interview notes, in one place.");
      expect(card.primary).toEqual({ label: "Sign in", href: "/login" });
   });

   it("normal: the first unfinished item of Today with its own button", () => {
      const card = resolveProgress(signedIn({ todayItems: [{ label: "Practice a Problem", href: "/problems/first", done: false }] }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Practice a Problem");
      expect(card.primary.href).toBe("/problems/first");
   });

   it("skips finished items to the first unfinished", () => {
      const card = resolveProgress(
         signedIn({
            todayItems: [
               { label: "Done one", href: "/a", done: true },
               { label: "Open one", href: "/b", done: false },
            ],
         }),
         resolveLearn(INDEX, signedIn())
      );
      expect(card.title).toBe("Open one");
   });

   it("nothing started: Learn's card plus the honest line", () => {
      const learn = resolveLearn(INDEX, signedIn());
      const card = resolveProgress(signedIn({ todayItems: [] }), learn);
      expect(card.title).toBe(learn.title);
      expect(card.note).toBe("Your plan fills in as you read and practice.");
   });

   it("today done with nothing due: the done line and See By category", () => {
      const card = resolveProgress(signedIn({ todayItems: [], itemStates: { recentIds: ["lesson.one"], completedIds: new Set() } }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Today is done. Nothing is due.");
      expect(card.primary.label).toBe("See By category");
   });

   it("today done with something due: the first due item", () => {
      const card = resolveProgress(signedIn({ todayItems: [], progressDue: { label: "Revise: indexing", href: "/progress/mistakes" }, itemStates: { recentIds: ["lesson.one"], completedIds: new Set() } }), resolveLearn(INDEX, signedIn()));
      expect(card.title).toBe("Revise: indexing");
   });

   it("read failed: the honest line with Try again and the Start reading secondary", () => {
      const card = resolveProgress({ ...signedIn(), todayItems: null }, resolveLearn(INDEX, signedIn()));
      expect(card.note).toBe("Couldn't load your plan.");
      expect(card.retry).toBe(true);
      expect(card.secondary?.label).toBe("Start reading");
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
