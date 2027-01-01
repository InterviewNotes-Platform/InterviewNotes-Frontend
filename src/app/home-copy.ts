import type { Metadata } from "next";
import { TRACKS_ENTRY } from "@/lib/primary-navigation";

// Tracks are the primary product, Knowledge supports them (P2 spec §5.3). STATS labels and the library-fact card
// copy are fixed; every inventory number is scanned from the published catalog at request time (scanLibraryItems),
// and an item the public catalog does not count has no card. Prices: spec §5.1. Provenance: core-experience/design-brief.md §8.
// Inventory facts are product counts only; no learner, employer or outcome claims are made.
export const HOME_METADATA: Metadata = {
   title: "InterviewNotes: ML interview preparation",
   description:
      "Structured learning tracks and reusable technical knowledge for ML and AI engineering interviews, in one connected library.",
   openGraph: {
      title: "InterviewNotes: ML interview preparation",
      description: "Structured learning tracks and reusable technical knowledge for ML and AI engineering interviews, in one connected library.",
      siteName: "InterviewNotes",
      type: "website",
      images: [{ url: "https://interviewnotes.io/og-image.png", width: 1200, height: 630, alt: "InterviewNotes — structured learning for ML and AI engineering interviews" }],
   },
   twitter: {
      card: "summary_large_image",
      title: "InterviewNotes: ML interview preparation",
      description: "Structured learning tracks and reusable technical knowledge for ML and AI engineering interviews, in one connected library.",
      images: ["https://interviewnotes.io/og-image.png"],
   },
};

export const HERO = {
   eyebrow: "Your complete interview prep",
   /** The h1 reads `${lead} ${subject} ${tail}`; the page animates the subject, assistive technology reads this text. */
   lead: "Crack Your Next",
   subject: "ML and AI engineering",
   tail: "Interview",
   /** Rendered as `${before}<strong>${emphasis}</strong>${after}`. */
   intro: {
      before: "One platform for ",
      emphasis: "ML System Design, LLM Platforms & GenAI",
      after: " interviews. Everything you need to land your dream ML/AI offer.",
   },
   primaryAction: { label: "Browse Tracks", href: TRACKS_ENTRY },
   /** Shown only when the API confirms the free Lesson (S6-HOME-4); its destination is that Lesson, so it is not set here. */
   freeChapterLabel: "Read a free chapter",
};

/** The highlighted subject cycles through these in order and wraps from the last to the first, until the hero is paused; the first is also the still state (reduced motion) and the screen-reader subject. P6-D-40. */
export const HERO_TOPICS = [HERO.subject, "ML platform design", "LLM platform design", "GenAI native design", "ML system design"] as const;

/**
 * The hero stage's words (P6-D-50): fixed copy taken from the GenAI System Design Track as the catalog describes it, so
 * the stage needs no catalog read and is never about another Track. No counts, durations, completion or access claims.
 * When the Track's catalog wording changes, change it here too.
 */
export const STAGE = {
   trackLabel: "Track",
   chooseTrack: { title: "Choose a Track", note: "Follow it module by module" },
   track: {
      title: "GenAI System Design",
      summary:
         "For engineers preparing for ML and GenAI system design interviews, from how a model request behaves to the trade-offs senior interviewers probe. Covers cost, grounding, evaluation, serving and failure, with a worked design problem to apply them.",
   },
   lessonsLabel: "Lessons",
   lessons: [
      "Anatomy of a model request: tokens, context and latency",
      "Grounding answers in your own data",
      "Evaluating output you cannot unit-test",
      "Serving a model within a latency and cost budget",
      "Containing failure: checks, fallbacks and human review",
   ],
   /** What the Track covers, in its own summary's words. */
   topics: ["Cost", "Grounding", "Evaluation", "Serving", "Failure"],
   problemLabel: "Problem",
   problem: {
      title: "Design a live incident summary that an on-call engineer can trust",
      summary: "Design a system that condenses chat, alerts and deploy events from a live incident into a handoff summary, and decide how to tell whether the summary can be trusted.",
   },
   knowledgeLabel: "Knowledge",
   /** Knowledge entries the Track's Lessons and Problems link to. */
   knowledge: [
      { title: "Hybrid search with rank fusion", summary: "Run lexical (BM25) and vector retrieval on the same query and merge the two ranked lists with reciprocal rank fusion." },
      { title: "Comparing two system versions on an evaluation set", summary: "How to put an interval on a pass rate, compare two versions scored on the same cases with a paired analysis, and plan how many cases a comparison needs." },
   ],
   knowledgeStrip: "The key-value cache: what it stores, what it costs and what it limits",
   note: { kind: "Pattern", title: "Chunking long inputs for models" },
   path: ["Tracks", "Knowledge", "Problems"],
   library: "How it works",
   windowTabs: ["Tracks", "Knowledge", "Problems"],
   /** The Track's first Lesson, step by step, with the Knowledge entries beside it. */
   diagram: {
      follow: "ANATOMY OF A MODEL REQUEST",
      nodes: ["Tokenize", "Context window", "Prefill", "Decode"],
      lookup: "KNOWLEDGE",
      lookupNodes: ["Chunking", "Hybrid search", "KV cache", "Eval sets"],
      link: "linked",
   },
};

/** Subject areas the library covers; descriptive chips, not links. */
export const HERO_AREAS = ["GenAI & Agentic Patterns", "ML Platform & MLOps", "LLM Platform Design", "ML System Design"] as const;

/** The homepage's inventory numbers are counted from the published catalog the page already reads, never written down
 * here: a fixed number would go stale the next publication. Item types without a public count (flashcards, quiz
 * questions, interactions) do not appear at all. They are product inventory facts, not learner, outcome or employer claims. */
export const STATS_DISCLOSURE = { label: "Library", text: "Counts of the published library; not learner or outcome statistics." };

/** The counted types, in display order; each key is the catalog item type whose count the figure shows. */
export const STATS = [
   { key: "problem", label: "Worked Design Problems" },
   { key: "lesson", label: "Lessons" },
   { key: "knowledge", label: "Knowledge Topics" },
] as const;

export const TRACKS = {
   label: "Tracks",
   heading: "Choose Your Track",
   lead: "Tracks are the way in: pick one, work through its modules, and explore the lessons, knowledge and practice problems inside it.",
   steps: ["Select a track", "Work through its modules", "Explore lessons, knowledge and problems"],
   /** The cards come from the published catalog Tracks; nothing here describes a particular Track (S6-HOME-3). */
   cardAction: "Explore",
   empty: "No Tracks are published yet.",
   /** Shown with a link to Knowledge when the Track list cannot be read (S6-HOME-2). */
   unavailable: "Tracks could not be loaded right now.",
   /** While the Track list is still on its way. Says nothing about the catalog: no count, no title. */
   pending: "Loading Tracks.",
   pendingSlow: "Still loading. The server may be starting, which can take up to a minute. Tracks will appear here as soon as it is ready.",
   stalled: "Tracks are taking longer than usual to load.",
   retry: "Try again",
   retrying: "Trying again",
   retryFailed: "Tracks could not be loaded yet.",
   noscript: "Tracks are still loading, and this page cannot refresh itself without JavaScript. Reload the page in a minute to see them.",
   /** The fallback while the cards are on their way: the Tracks page itself (P8-D-074). Same destination as the hero's primary action. */
   browse: { label: "Browse Tracks", href: TRACKS_ENTRY },
   noscriptRetry: "Reload the page to try again.",
};

/** The explorer's own group ids (lib/catalog/knowledge.ts); a test holds each href to `explorerHref`. */
/** The optional role strip (Option A, owner 2026-11-28): no selection is required and Tracks stay the way in. */
export const ROLES = {
   label: "Optional",
   heading: "Preparing for a specific role?",
   lead: "A few published places to start for each role. The Tracks above remain the full path.",
};

export const KNOWLEDGE = {
   label: "Knowledge",
   heading: "Build the Foundations",
   lead: "Reusable technical knowledge behind every track. Each topic stands on its own and links to the lessons that rely on it.",
   /** The editorial groups of the Knowledge explorer (P2 spec §2.3). Technologies & Research is
       omitted while the group has no published entries; restore it here when it does. */
   groups: [
      { key: "core-concepts", href: "/knowledge?group=core-concepts", title: "Core Concepts", description: "The concepts and key terms behind ML and GenAI systems, explained one at a time." },
      { key: "patterns", href: "/knowledge?group=patterns", title: "Patterns", description: "Reusable design patterns you can apply across interview problems." },
      { key: "quick-references", href: "/knowledge?group=quick-references", title: "Quick References", description: "Short references to scan before an interview." },
   ],
   action: { label: "Browse Knowledge", href: "/knowledge" },
};

/** Factual product information in the testimonial-wall layout. These are not endorsements: no person, employer,
 * outcome, satisfaction or comparative claim appears here. Inventory counts are scanned from the published catalog;
 * item types without a public count (flashcards, quiz questions, interactions) have no card. */
export const TESTIMONIALS_SECTION = {
   label: "Library facts",
   heading: "What the Library Contains",
   lead: "Factual product information only: published-library inventory and implemented product behavior, not customer endorsements or outcome claims.",
   cardLabel: "Product fact",
};

/** The inventory cards' fixed wording, keyed by the catalog item type whose scanned count fills role and initials. */
export const TESTIMONIAL_COUNT_CARDS = [
   { key: "problem", name: "Problems", company: "worked designs", quote: "Interview problems include visible requirements, design decisions, follow-ups and reference material." },
   { key: "lesson", name: "Lessons", company: "lessons", quote: "Lessons cover ML system design, platform engineering, GenAI and behavioral interview topics." },
   { key: "knowledge", name: "Knowledge", company: "topics", quote: "Topics cover core concepts, patterns and quick references used across the library." },
] as const;

/** The behavior cards: no counts, so they stand whether or not the inventory scan answered. */
export const TESTIMONIAL_BEHAVIOR_CARDS = [
   { name: "Access", role: "Premium", company: "label", initials: "AP", quote: "Premium material is labelled, and Premium sections are withheld from readers without access." },
   { name: "Practice", role: "Diagram", company: "workspace", initials: "PW", quote: "Practice includes a diagram workspace, staged hints, submission review and a reference reveal." },
] as const;

export interface TestimonialCard {
   name: string;
   role: string;
   company: string;
   initials: string;
   quote: string;
}

/** The wall's cards for one inventory answer: count cards first when the scan answered, then the behavior cards. */
export function testimonialCards(counts: { problem: number; lesson: number; knowledge: number } | null): TestimonialCard[] {
   const counted = counts
      ? TESTIMONIAL_COUNT_CARDS.map(({ key, name, company, quote }) => {
           const value = String(counts[key]);
           return { name, role: value, company, initials: value, quote };
        })
      : [];
   return [...counted, ...TESTIMONIAL_BEHAVIOR_CARDS];
}

/** Informational pricing (P2 spec §5.1, P6-D-37: no "Planned" label). No discount, trial, tax, refund, guarantee or billing term is defined. */
export const PRICING = {
   label: "Pricing",
   heading: "Simple, Transparent Pricing",
   lead: "Three plans are planned for the full library. Paid access is not available yet, and nothing is for sale today.",
   listLabel: "Pricing plans",
   plans: [
      { name: "Annual", amount: "$50", unit: "/year" },
      { name: "3-year", amount: "$100", unit: "/3 years" },
      { name: "Lifetime", amount: "$150", unit: "/lifetime" },
   ],
   included: {
      label: "Every plan",
      points: ["Every Track, Lesson and Knowledge topic in one library", "Premium material open once paid access launches", "Premium content is labelled wherever it appears"],
   },
   note: "For information only. Paid access is not currently available, and nothing is for sale.",
   free: {
      label: "Free",
      title: "Start with free content",
      body: "Read free content to judge the depth for yourself. Premium content is labelled wherever it appears.",
      action: { label: "Start Learning", href: TRACKS_ENTRY },
   },
};

const BEHAVIORAL_LEVELS = "The Behavioral Track has a Lesson for each of four levels: SDE-1, SDE-2, SDE-3 and first-line engineering manager.";
const TRACKS_QUESTION = "What interview types does InterviewNotes cover?";

/** FAQ answer 1 from the catalog, so a newly published Track is named without a deploy; no completeness claim. */
export function tracksFaqAnswer(titles: readonly string[]): string {
   const named = titles.length ? `The published Tracks are ${new Intl.ListFormat("en-GB").format(titles)}.` : "The Tracks section lists what is published.";
   const behavioral = titles.includes("Behavioral Interview Preparation") ? ` ${BEHAVIORAL_LEVELS}` : "";
   return `${named}${behavioral} Each Track shows what is published.`;
}

export const FAQ = {
   label: "FAQ",
   heading: "Frequently Asked Questions",
   items: [
      {
         q: TRACKS_QUESTION,
         a: tracksFaqAnswer([]),
      },
      {
         q: "How is the content structured?",
         a: "Each track is broken into modules and lessons that build on each other, from foundational concepts to interview-style problems. Knowledge topics stand on their own and link to the lessons that rely on them.",
      },
      {
         q: "Can I try it for free?",
         a: "Yes. Some Lessons are free to read, so you can judge the depth for yourself, and premium content is labelled wherever it appears.",
      },
      {
         q: "What does Premium include?",
         a: "Paid access is planned, not available yet. It is planned to open the premium material across the full library; see the Pricing section for where that stands. Nothing is for sale today.",
      },
      {
         q: "How often is new content added?",
         a: "We add new lessons and tracks over time. Each section shows what is available today.",
      },
   ],
};

/** Browse Tracks only: no waitlist or unavailable action (DF-9). */
export const CLOSING = {
   heading: "Pick a Track and start reading",
   action: { label: "Browse Tracks", href: TRACKS_ENTRY },
};
