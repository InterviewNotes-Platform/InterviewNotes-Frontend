import "server-only";

import type { CatalogResult } from "@/lib/catalog/types";
import { BEHAVIORAL_LESSONS, loadLessonQuestions, type CatalogQuestion, type CollectionLesson } from "./questions";
import type { TargetLevel } from "./types";

/*
 * The registry of preparation collections (P7-T58; contract `learning-progress/company-collections-contract.md` §8 and
 * `spec.md` §2.11). It is the only place a collection is declared; nothing is told apart by tag, level or slug pattern.
 */

/** A principle or theme of a company collection: the text of its Lesson `##` heading and its question identifiers in order. */
export type CollectionGroup = { title: string; questions: readonly string[] };

export type Collection = {
   /** Chosen here, unique in the registry. */
   id: string;
   title: string;
   /** A short name for tight places (the picker's collection switch); the accessible name stays `title`. */
   short: string;
   /** What a group is called: a level, a principle or a theme. */
   unit: { one: string; many: string };
   lessons: readonly CollectionLesson[];
   /** The seniority-level filter applies to the general Behavioral collection only. */
   levelFilter: boolean;
   /** Questions are `###` headings and the group is the nearest preceding `##`; otherwise questions are `##` headings. */
   grouped: boolean;
   /** The expected question identifiers per Lesson, in source order (the manifests of P7-T3.5 and of P7-T51 section 3). */
   manifest: Readonly<Record<string, readonly string[]>>;
   /** The groups of each Lesson, in source order, for a grouped collection; the workspace names an answer's group from these. */
   groups: Readonly<Record<string, readonly CollectionGroup[]>>;
};

const GENERAL_MANIFEST = {
   "lesson.behavioral-prep-sde-1": [
      "a-piece-of-work-that-was-clearly-yours", "being-stuck",
      "feedback-that-was-hard-to-hear", "a-mistake-that-affected-someone-else",
      "learning-something-quickly", "disagreeing-with-a-teammate",
      "more-work-than-time", "helping-someone-who-was-struggling",
      "requirements-that-weren-t-clear", "something-nobody-asked-for",
   ],
   "lesson.behavioral-prep-sde-2": [
      "a-project-you-owned-from-start-to-launch", "when-the-plan-slipped",
      "a-technical-disagreement-you-did-not-decide", "depending-on-a-team-with-other-priorities",
      "hard-feedback-for-a-peer", "improving-how-the-team-works",
      "a-serious-bug-or-incident", "turning-a-vague-goal-into-something-concrete",
      "helping-a-newer-engineer-get-productive", "shipping-sooner-or-shipping-more-carefully",
   ],
   "lesson.behavioral-prep-sde-3": [
      "a-technical-direction-several-teams-adopted", "changing-your-mind-after-others-had-built-on-it",
      "helping-strong-engineers-reach-a-decision", "a-problem-nobody-asked-you-to-solve",
      "an-unwelcome-technical-message", "developing-other-engineers",
      "a-project-that-failed-or-was-stopped", "deciding-with-incomplete-information",
      "delivery-pressure-and-technical-health", "a-reliability-problem-that-crossed-teams",
   ],
   "lesson.behavioral-prep-engineering-manager": [
      "feedback-that-was-hard-to-hear", "an-engineer-below-what-the-role-needs",
      "a-hiring-decision-you-would-make-differently", "conflict-between-two-engineers",
      "a-commitment-at-risk", "saying-no-to-a-partner",
      "helping-an-engineer-grow", "onboarding-someone-onto-the-team",
      "when-trust-or-morale-dropped", "a-decision-from-above-you-disagreed-with",
   ],
};

const AMAZON_GROUPS: readonly CollectionGroup[] = [
   { title: "Customer Obsession", questions: ["alp-customer-obsession-01", "alp-customer-obsession-02", "alp-customer-obsession-03"] },
   { title: "Ownership", questions: ["alp-ownership-01", "alp-ownership-02", "alp-ownership-03"] },
   { title: "Invent and Simplify", questions: ["alp-invent-and-simplify-01", "alp-invent-and-simplify-02", "alp-invent-and-simplify-03"] },
   { title: "Are Right, A Lot", questions: ["alp-are-right-a-lot-01", "alp-are-right-a-lot-02", "alp-are-right-a-lot-03"] },
   { title: "Learn and Be Curious", questions: ["alp-learn-and-be-curious-01", "alp-learn-and-be-curious-02", "alp-learn-and-be-curious-03"] },
   { title: "Hire and Develop the Best", questions: ["alp-hire-and-develop-the-best-01", "alp-hire-and-develop-the-best-02", "alp-hire-and-develop-the-best-03"] },
   { title: "Insist on the Highest Standards", questions: ["alp-insist-on-highest-standards-01", "alp-insist-on-highest-standards-02", "alp-insist-on-highest-standards-03"] },
   { title: "Think Big", questions: ["alp-think-big-01", "alp-think-big-02", "alp-think-big-03"] },
   { title: "Bias for Action", questions: ["alp-bias-for-action-01", "alp-bias-for-action-02", "alp-bias-for-action-03"] },
   { title: "Frugality", questions: ["alp-frugality-01", "alp-frugality-02", "alp-frugality-03"] },
   { title: "Earn Trust", questions: ["alp-earn-trust-01", "alp-earn-trust-02", "alp-earn-trust-03"] },
   { title: "Dive Deep", questions: ["alp-dive-deep-01", "alp-dive-deep-02", "alp-dive-deep-03"] },
   { title: "Have Backbone; Disagree and Commit", questions: ["alp-have-backbone-disagree-and-commit-01", "alp-have-backbone-disagree-and-commit-02", "alp-have-backbone-disagree-and-commit-03"] },
   { title: "Deliver Results", questions: ["alp-deliver-results-01", "alp-deliver-results-02", "alp-deliver-results-03"] },
   { title: "Strive to be Earth’s Best Employer", questions: ["alp-strive-to-be-earths-best-employer-01", "alp-strive-to-be-earths-best-employer-02", "alp-strive-to-be-earths-best-employer-03"] },
   { title: "Success and Scale Bring Broad Responsibility", questions: ["alp-broad-responsibility-01", "alp-broad-responsibility-02", "alp-broad-responsibility-03"] },
];

const GOOGLE_GROUPS: readonly CollectionGroup[] = [
   { title: "Collaboration, respect, and inclusion", questions: ["googleyness-collaboration-respect-inclusion-01", "googleyness-collaboration-respect-inclusion-02", "googleyness-collaboration-respect-inclusion-03"] },
   { title: "Navigating ambiguity and asking good questions", questions: ["googleyness-ambiguity-clarification-01", "googleyness-ambiguity-clarification-02", "googleyness-ambiguity-clarification-03"] },
   { title: "Learning and intellectual humility", questions: ["googleyness-learning-intellectual-humility-01", "googleyness-learning-intellectual-humility-02", "googleyness-learning-intellectual-humility-03"] },
   { title: "Adaptability and resilience", questions: ["googleyness-adaptability-resilience-01", "googleyness-adaptability-resilience-02", "googleyness-adaptability-resilience-03"] },
   { title: "Leadership without formal authority", questions: ["googleyness-leadership-without-authority-01", "googleyness-leadership-without-authority-02", "googleyness-leadership-without-authority-03"] },
   { title: "Responsible impact, integrity, and judgment", questions: ["googleyness-responsible-impact-integrity-01", "googleyness-responsible-impact-integrity-02", "googleyness-responsible-impact-integrity-03"] },
];

/*
 * ML Stories (specs `ml-ai-curriculum/integration/ml-stories-collection.md`, proposed with MLC): the six T7 Lessons
 * and their 17 authored `##` question identifiers, in Track and source order. Until the Lessons are cataloged and
 * published, their read fails and the collection is hidden, never shown empty.
 */
const ML_STORIES_LESSONS: readonly CollectionLesson[] = [
   { content_id: "lesson.model-won-offline-lost-online", slug: "model-won-offline-lost-online", level: null },
   { content_id: "lesson.metric-and-launch-disagreements", slug: "metric-and-launch-disagreements", level: null },
   { content_id: "lesson.ml-incidents-you-owned", slug: "ml-incidents-you-owned", level: null },
   { content_id: "lesson.research-to-production-handoffs", slug: "research-to-production-handoffs", level: null },
   { content_id: "lesson.responsible-ai-decisions", slug: "responsible-ai-decisions", level: null },
   { content_id: "lesson.leading-ml-platform-direction", slug: "leading-ml-platform-direction", level: null },
];

const ML_STORIES_MANIFEST = {
   "lesson.model-won-offline-lost-online": [
      "offline-win-online-loss", "keep-or-stop-a-model-launch", "offline-metric-misled", "changing-model-evaluation-practice",
   ],
   "lesson.metric-and-launch-disagreements": ["ml-launch-disagreement", "conflicting-model-metrics", "agreeing-model-launch-criteria"],
   "lesson.ml-incidents-you-owned": ["ml-incident-handled", "silent-model-failure", "preventing-ml-incidents"],
   "lesson.research-to-production-handoffs": ["prototype-to-production", "handoff-went-badly", "declining-a-result"],
   "lesson.responsible-ai-decisions": ["uneven-model-performance", "pushing-back-on-launch"],
   "lesson.leading-ml-platform-direction": ["setting-ml-direction", "reversing-ml-direction"],
};

const manifestOf = (groups: readonly CollectionGroup[]) => groups.flatMap(({ questions }) => questions);

export const COLLECTIONS: readonly Collection[] = [
   {
      id: "behavioral",
      title: "General Behavioral",
      short: "General",
      unit: { one: "level", many: "levels" },
      lessons: BEHAVIORAL_LESSONS,
      levelFilter: true,
      grouped: false,
      manifest: GENERAL_MANIFEST,
      groups: {},
   },
   {
      id: "amazon",
      title: "Amazon Leadership Principles",
      short: "Amazon",
      unit: { one: "principle", many: "principles" },
      lessons: [{ content_id: "lesson.amazon-leadership-principles", slug: "amazon-leadership-principles", level: null }],
      levelFilter: false,
      grouped: true,
      manifest: { "lesson.amazon-leadership-principles": manifestOf(AMAZON_GROUPS) },
      groups: { "lesson.amazon-leadership-principles": AMAZON_GROUPS },
   },
   {
      id: "google",
      title: "Googleyness & Leadership",
      short: "Google",
      unit: { one: "theme", many: "themes" },
      lessons: [{ content_id: "lesson.googleyness-and-leadership", slug: "googleyness-and-leadership", level: null }],
      levelFilter: false,
      grouped: true,
      manifest: { "lesson.googleyness-and-leadership": manifestOf(GOOGLE_GROUPS) },
      groups: { "lesson.googleyness-and-leadership": GOOGLE_GROUPS },
   },
   {
      id: "ml-stories",
      title: "ML and AI Behavioral Stories",
      short: "ML stories",
      unit: { one: "lesson", many: "lessons" },
      lessons: ML_STORIES_LESSONS,
      levelFilter: false,
      grouped: false,
      manifest: ML_STORIES_MANIFEST,
      groups: {},
   },
];

export const findCollection = (id: string) => COLLECTIONS.find((collection) => collection.id === id);

/** The collection an answer belongs to, derived from its `content_id`; undefined when no collection lists that Lesson. */
export const collectionOfContent = (contentId: string) =>
   COLLECTIONS.find(({ lessons }) => lessons.some(({ content_id }) => content_id === contentId));

/**
 * What the workspace lists need to name a company answer: per company Lesson, its collection title and the group of each
 * question. Plain data from the registry alone, so showing it adds no catalog read; a question not listed has no group.
 */
export const workspaceLabels = () =>
   Object.fromEntries(
      COLLECTIONS.filter(({ grouped }) => grouped).flatMap(({ title, lessons, groups }) =>
         lessons.map(({ content_id }) => [
            content_id,
            {
               collection: title,
               groups: Object.fromEntries((groups[content_id] ?? []).flatMap((group) => group.questions.map((question) => [question, group.title]))),
            },
         ])
      )
   ) as Record<string, { collection: string; groups: Record<string, string> }>;

/** What the workspace shows for a collection entry: its title and "16 principles · 48 questions", counted from the registry alone. */
export type CollectionSummary = { id: string; title: string; summary: string };

export const collectionSummaries = (): CollectionSummary[] =>
   COLLECTIONS.map(({ id, title, unit, grouped, lessons, groups, manifest }) => {
      const units = grouped ? Object.values(groups).reduce((sum, list) => sum + list.length, 0) : lessons.length;
      const questions = Object.values(manifest).reduce((sum, ids) => sum + ids.length, 0);
      return { id, title, summary: `${units} ${units === 1 ? unit.one : unit.many} · ${questions} ${questions === 1 ? "question" : "questions"}` };
   });

/**
 * Opens one collection: one catalog read per Lesson of that collection (four, one, one) and none for any other. A result
 * that is not `ok` means the collection is hidden, never shown empty or partial.
 */
export const loadCollectionQuestions = ({
   lessons,
   grouped,
}: Collection): Promise<CatalogResult<CatalogQuestion<TargetLevel | null>[]>> => loadLessonQuestions(lessons, grouped);

/** What the answer editor relates a saved answer to: every readable collection's questions, and the Lessons that could not be read. */
export type CollectionsRead = { questions: CatalogQuestion<TargetLevel | null>[]; unreadable: string[] };

/**
 * Every collection's questions, for telling whether a saved answer's question changed (spec section 2.1, "The snapshot"): one
 * catalog read per Lesson of every collection (six). Each collection is judged on its own: one that cannot be read lists its
 * Lessons as unreadable, so their answers show no relation, and the other collections' change notices still show.
 */
export async function loadAllCollectionQuestions(): Promise<CollectionsRead> {
   const results = await Promise.all(COLLECTIONS.map(loadCollectionQuestions));
   const read: CollectionsRead = { questions: [], unreadable: [] };
   results.forEach((result, index) => {
      if (result.status === "ok") read.questions.push(...result.data);
      else read.unreadable.push(...COLLECTIONS[index].lessons.map(({ content_id }) => content_id));
   });
   return read;
}
