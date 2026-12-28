/**
 * The one seam between the preparation screens and their data. Today the implementation is fixture-backed
 * synthetic data — the backend ships later (specs#494: screens may be built against these shapes with synthetic
 * data; merging waits for the backend). When the backend lands, a client implementing this interface replaces
 * the fixture and no screen changes. Every shape is the contract wire shape; a fixture that drifts from the
 * contract fails the guards in the tests, not in the browser.
 */

import type { FlashcardDeck, FlashcardDueRead, FlashcardOutcome, FlashcardScheduling } from "./flashcards";
import type { ExternalProblemList, GoalProgress, MistakeList, MockSessionList, NextProblems, PreparationPlan, PreparationProfile, PrepProgress, RecentResourceList, RevisionScheduleList } from "./types";

export type PreparationRepository = {
   readProfile(): Promise<PreparationProfile>;
   readGoalProgress(date?: string): Promise<GoalProgress>;
   readProgress(date?: string): Promise<PrepProgress>;
   readNextProblems(options?: { limit?: number; category?: "system_design" | "ml_system_design" | "low_level_design"; date?: string }): Promise<NextProblems>;
   readPlan(options?: { startDate?: string; days?: number }): Promise<PreparationPlan>;
   readRecentResources(): Promise<RecentResourceList>;
   listMistakes(options?: { status?: "active" | "resolved"; limit?: number; offset?: number }): Promise<MistakeList>;
   readRevisionSchedule(): Promise<RevisionScheduleList>;
   listExternalProblems(options?: { limit?: number; offset?: number }): Promise<ExternalProblemList>;
   listMockSessions(options?: { limit?: number; offset?: number }): Promise<MockSessionList>;
   /** The shared editorial deck for one catalogue item: released cards in authored order, locked cards a count only. */
   readFlashcardDeck(itemId: string): Promise<FlashcardDeck>;
   /** The released published cards due on or before today, in the contract order. */
   readFlashcardsDue(date?: string): Promise<FlashcardDueRead>;
   /**
    * One review on the fixed ladder. `expectedVersion` is 0 for a card with no row; the answer is the new
    * scheduling state. The outcome itself is ephemeral scheduling input — it is never stored anywhere.
    */
   reviewFlashcard(itemId: string, cardId: string, outcome: FlashcardOutcome, expectedVersion: number): Promise<FlashcardScheduling>;
};
