import { describe, expect, it } from "vitest";
import { flashcardDueOn, flashcardIntervalDays, nextFlashcardStep, nextReviewLabel, FLASHCARD_LADDER_DAYS } from "./flashcards";

describe("the fixed flashcard ladder", () => {
   it("is exactly 1, 3, 7, 14, 30 days", () => {
      expect([...FLASHCARD_LADDER_DAYS]).toEqual([1, 3, 7, 14, 30]);
   });

   it("a new card at conceptual step 0: again and almost produce step 1, knew_it step 2", () => {
      expect(nextFlashcardStep(0, "again")).toBe(1);
      expect(nextFlashcardStep(0, "almost")).toBe(1);
      expect(nextFlashcardStep(0, "knew_it")).toBe(2);
   });

   it("an existing row: again resets to step 1, almost repeats, knew_it advances one", () => {
      expect(nextFlashcardStep(3, "again")).toBe(1);
      expect(nextFlashcardStep(3, "almost")).toBe(3);
      expect(nextFlashcardStep(3, "knew_it")).toBe(4);
   });

   it("knew_it at the top of the ladder stays at the top", () => {
      expect(nextFlashcardStep(5, "knew_it")).toBe(5);
   });

   it("the interval reads the ladder one-based", () => {
      expect(flashcardIntervalDays(1)).toBe(1);
      expect(flashcardIntervalDays(2)).toBe(3);
      expect(flashcardIntervalDays(3)).toBe(7);
      expect(flashcardIntervalDays(4)).toBe(14);
      expect(flashcardIntervalDays(5)).toBe(30);
   });

   it("the due date is the review date plus the interval, across month ends", () => {
      expect(flashcardDueOn("2026-12-28", 1)).toBe("2026-12-29");
      expect(flashcardDueOn("2026-12-28", 3)).toBe("2026-12-31");
      expect(flashcardDueOn("2026-12-30", 3)).toBe("2027-01-02");
      expect(flashcardDueOn("2026-12-28", 30)).toBe("2027-01-27");
   });

   it("the label is a plain count, never a streak or a score", () => {
      expect(nextReviewLabel(1)).toBe("Next: in 1 day");
      expect(nextReviewLabel(3)).toBe("Next: in 7 days");
      expect(nextReviewLabel(5)).toBe("Next: in 30 days");
   });
});
