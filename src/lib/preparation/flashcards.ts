/**
 * Catalogue flashcards (the expanded-preparation flashcards contract): shared editorial cards over one exact
 * catalogue paragraph, owner scheduling rows on the fixed ladder 1, 3, 7, 14, 30 days, outcomes exactly
 * `again` / `almost` / `knew_it`. Memory practice only — never evidence, mastery, streak or score. The backend
 * ships later; the screens read the fixture-backed repository like the rest of the preparation experience.
 */

/** Frontend `PREPARATION_FLASHCARDS_ENABLED`: on only when the build sets the variable to exactly "true", and
    meaningless unless the preparation experience itself is on. Default off, like the backend. */
export function preparationFlashcardsEnabled(): boolean {
   return (
      process.env.NEXT_PUBLIC_PREP_ENABLED === "true" &&
      process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED === "true" &&
      process.env.NEXT_PUBLIC_PREPARATION_FLASHCARDS_ENABLED === "true"
   );
}

/** The fixed scheduling ladder in days (contract §9): the only intervals that exist. */
export const FLASHCARD_LADDER_DAYS = [1, 3, 7, 14, 30] as const;

/** The closed outcome vocabulary, exactly as the backend names it. */
export const FLASHCARD_OUTCOMES = ["again", "almost", "knew_it"] as const;
export type FlashcardOutcome = (typeof FLASHCARD_OUTCOMES)[number];

/** The closed card kinds (contract §4): what the front asks, never a difficulty or a score. */
export const FLASHCARD_KINDS = ["why_part_exists", "condition_favors_option", "what_fails_first", "number_and_source"] as const;
export type FlashcardKind = (typeof FLASHCARD_KINDS)[number];

/** Where the card's paragraph stands: a typed section for Knowledge, the whole body for a Lesson. */
export type FlashcardSource = {
   section_id: string | null;
   /** One-based ordinal of linkable paragraphs in the source scope. */
   paragraph_index: number;
};

/** One shared editorial card as the deck read returns it, with the caller's scheduling state when present. */
export type Flashcard = {
   item_id: string;
   card_id: string;
   kind: FlashcardKind;
   front: string;
   back: string;
   source: FlashcardSource;
   /** The title of the section the card cites, for the "From:" link; the Lesson title when sectionless. */
   source_title: string;
   /** The owner row when one exists; absent means new at conceptual step 0. */
   state: FlashcardScheduling | null;
};

/** The owner scheduling row: identity and ladder position only — never card text, never outcome text. */
export type FlashcardScheduling = {
   step: number;
   /** `YYYY-MM-DD` in the owner's preparation timezone. */
   due_on: string;
   version: number;
};

/** `GET /me/prep/preparation/flashcards/items/{item_id}`: released cards in authored order; locked cards are a count and nothing more. */
export type FlashcardDeck = {
   item_id: string;
   cards: Flashcard[];
   locked_card_count: number;
};

/** `GET /me/prep/preparation/flashcards/due`: released published cards due on or before the date, in the contract order. */
export type FlashcardDueRead = {
   date: string;
   cards: Flashcard[];
};

/**
 * The ladder step a review produces (contract §9): a new card is conceptually at step 0, where `again` and
 * `almost` produce step 1 and `knew_it` step 2. On an existing row `again` resets to step 1, `almost` repeats
 * the step and `knew_it` advances one, never past the top of the ladder.
 */
export function nextFlashcardStep(currentStep: number, outcome: FlashcardOutcome): number {
   if (outcome === "again") return 1;
   if (currentStep === 0) return outcome === "knew_it" ? 2 : 1;
   if (outcome === "almost") return currentStep;
   return Math.min(currentStep + 1, FLASHCARD_LADDER_DAYS.length);
}

/** The interval in days for a ladder step, one-based: step 1 is one day, step 5 is thirty. */
export function flashcardIntervalDays(step: number): number {
   const clamped = Math.min(Math.max(step, 1), FLASHCARD_LADDER_DAYS.length);
   return FLASHCARD_LADDER_DAYS[clamped - 1];
}

/** The due date `days` after `from` (`YYYY-MM-DD`), as a plain date shift in the owner's timezone day-count. */
export function flashcardDueOn(from: string, days: number): string {
   const [year, month, day] = from.split("-").map(Number);
   const date = new Date(Date.UTC(year, month - 1, day + days));
   return date.toISOString().slice(0, 10);
}

/** What the learner hears after a choice, e.g. "Next: in 7 days" — a plain count, never a streak or a score. */
export function nextReviewLabel(step: number): string {
   const days = flashcardIntervalDays(step);
   return `Next: in ${days} ${days === 1 ? "day" : "days"}`;
}
