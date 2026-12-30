/**
 * The one seam between the preparation screens and their data. Today the implementation is fixture-backed
 * synthetic data — the backend ships later (specs#494: screens may be built against these shapes with synthetic
 * data; merging waits for the backend). When the backend lands, a client implementing this interface replaces
 * the fixture and no screen changes. Every shape is the contract wire shape; a fixture that drifts from the
 * contract fails the guards in the tests, not in the browser.
 */

import type { FlashcardDeck, FlashcardDueRead, FlashcardOutcome } from "./flashcards";
import type { ConfidenceCreateInput, ConfidencePatchInput, ExternalProblemList, GoalProgress, MistakeCreateInput, MistakeList, MistakePatchInput, MockSessionList, NextProblems, PreparationConfidence, PreparationConfidenceList, PreparationDraft, PreparationDraftPutInput, PreparationGoalPatch, PreparationPlan, PreparationProfile, PrepMistake, PrepProgress, RecentResourceList, RevisionCompletion, RevisionCompletionInput, RevisionScheduleList, SkillEvidenceRead } from "./types";

export type PreparationWriteOptions = {
   /** Supply the same key for every retry of one user action; a fresh one is generated when omitted. */
   idempotencyKey?: string;
};

export type PreparationRepository = {
   readProfile(): Promise<PreparationProfile>;
   updateProfile(patch: PreparationGoalPatch): Promise<PreparationProfile>;
   readGoalProgress(date?: string): Promise<GoalProgress>;
   readProgress(date?: string): Promise<PrepProgress>;
   /** B1 read 1: immutable skill evidence drilldown; never a score or merged evidence family. */
   readSkillEvidence(): Promise<SkillEvidenceRead>;
   readNextProblems(options?: { limit?: number; category?: "system_design" | "ml_system_design" | "low_level_design"; date?: string }): Promise<NextProblems>;
   readPlan(options?: { startDate?: string; days?: number }): Promise<PreparationPlan>;
   readRecentResources(): Promise<RecentResourceList>;
   listMistakes(options?: { status?: "active" | "resolved"; limit?: number; offset?: number }): Promise<MistakeList>;
   readMistake(mistakeId: string): Promise<PrepMistake>;
   createMistake(input: MistakeCreateInput, options?: PreparationWriteOptions): Promise<PrepMistake>;
   patchMistake(mistakeId: string, patch: MistakePatchInput): Promise<PrepMistake>;
   deleteMistake(mistakeId: string, version: number): Promise<void>;
   listConfidence(options?: { topicKey?: string; resourceKind?: string; resourceId?: string; limit?: number; offset?: number }): Promise<PreparationConfidenceList>;
   createConfidence(input: ConfidenceCreateInput, options?: PreparationWriteOptions): Promise<PreparationConfidence>;
   patchConfidence(confidenceId: string, patch: ConfidencePatchInput): Promise<PreparationConfidence>;
   readDraft(draftKey: string): Promise<PreparationDraft>;
   putDraft(draftKey: string, input: PreparationDraftPutInput): Promise<PreparationDraft>;
   deleteDraft(draftKey: string, version: number): Promise<void>;
   completeRevision(mistakeId: string, input: RevisionCompletionInput, options?: PreparationWriteOptions): Promise<RevisionCompletion>;
   readRevisionSchedule(): Promise<RevisionScheduleList>;
   listExternalProblems(options?: { limit?: number; offset?: number }): Promise<ExternalProblemList>;
   listMockSessions(options?: { limit?: number; offset?: number }): Promise<MockSessionList>;
   /** The shared editorial deck for one catalogue item: released cards in authored order, locked cards a count only. */
   readFlashcardDeck(itemId: string): Promise<FlashcardDeck>;
   /**
    * Every released published card due on or before today — the read paginates (`limit` at most 100), and a
    * sitting must cover every due card, so the seam pages through them all before answering.
    */
   readFlashcardsDue(date?: string): Promise<FlashcardDueRead>;
   /**
    * One review on the fixed ladder. `expectedVersion` is 0 for a card with no row; the write answers 204
    * with no body — saved is the status alone. The outcome itself is ephemeral scheduling input — it is
    * never stored anywhere.
    */
   reviewFlashcard(itemId: string, cardId: string, outcome: FlashcardOutcome, expectedVersion: number): Promise<void>;
};
