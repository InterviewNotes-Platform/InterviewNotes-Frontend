/**
 * The one seam between the preparation screens and their data. Today the implementation is fixture-backed
 * synthetic data — the backend ships later (specs#494: screens may be built against these shapes with synthetic
 * data; merging waits for the backend). When the backend lands, a client implementing this interface replaces
 * the fixture and no screen changes. Every shape is the contract wire shape; a fixture that drifts from the
 * contract fails the guards in the tests, not in the browser.
 */

import type { FlashcardDeck, FlashcardDueRead, FlashcardOutcome } from "./flashcards";
import type { MixedMock, MockInterviewContent, MockInterviewCreateInput, MockInterviewList, MockLookbackLine, MockLookbackLineCreateInput, MockLookbackLineList, MockLookbackLinePatchInput, MockSession, ConfidenceCreateInput, ConfidencePatchInput, ConversationPlan, ConversationPlanCreateInput, ConversationPlanList, ConversationPlanPatchInput, ExternalProblemList, GoalProgress, InterviewJournalEntry, InterviewJournalEntryList, JournalEntryCreateInput, JournalEntryPatchInput, JournalOutcome, JournalStage, MistakeCreateInput, MistakeList, MistakePatchInput, MockSessionList, NextProblems, PlanStatus, PreparationConfidence, PreparationConfidenceList, PreparationDraft, PreparationDraftPutInput, PreparationGoalPatch, PreparationPlan, PreparationProfile, PrepMistake, PrepProgress, PreparationResourceView, RecentResourceList, ResourceViewInput, RevisionCompletion, RevisionCompletionInput, RevisionScheduleList, SkillEvidenceRead } from "./types";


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
   /** Records one non-catalog visit (POST /resource-views). Catalog item visits stay in item state — this is
       never the write for them. The caller treats failure as invisible: a view that did not record must never
       break the page it happened on. */
   recordResourceView(input: ResourceViewInput, options?: PreparationWriteOptions): Promise<PreparationResourceView>;
   listMistakes(options?: { status?: "active" | "resolved"; limit?: number; offset?: number }): Promise<MistakeList>;
   readMistake(mistakeId: string): Promise<PrepMistake>;
   createMistake(input: MistakeCreateInput, options?: PreparationWriteOptions): Promise<PrepMistake>;
   patchMistake(mistakeId: string, patch: MistakePatchInput): Promise<PrepMistake>;
   deleteMistake(mistakeId: string, version: number): Promise<void>;
   listConfidence(options?: { topicKey?: string; resourceKind?: string; resourceId?: string; limit?: number; offset?: number }): Promise<PreparationConfidenceList>;
   createConfidence(input: ConfidenceCreateInput, options?: PreparationWriteOptions): Promise<PreparationConfidence>;
   patchConfidence(confidenceId: string, patch: ConfidencePatchInput): Promise<PreparationConfidence>;
   /* ---- interview journal + conversation plans: behind the journal-communication flag (contract D4.6).
      Every list read pages with limit/offset; the total lets the screen answer the 200/100 bounds honestly. */
   listJournalEntries(options?: { limit?: number; offset?: number; stage?: JournalStage; outcome?: JournalOutcome }): Promise<InterviewJournalEntryList>;
   readJournalEntry(entryId: string): Promise<InterviewJournalEntry>;
   createJournalEntry(input: JournalEntryCreateInput, options?: PreparationWriteOptions): Promise<InterviewJournalEntry>;
   patchJournalEntry(entryId: string, patch: JournalEntryPatchInput): Promise<InterviewJournalEntry>;
   deleteJournalEntry(entryId: string, version: number): Promise<void>;
   listConversationPlans(options?: { limit?: number; offset?: number; status?: PlanStatus }): Promise<ConversationPlanList>;
   readConversationPlan(planId: string): Promise<ConversationPlan>;
   createConversationPlan(input: ConversationPlanCreateInput, options?: PreparationWriteOptions): Promise<ConversationPlan>;
   patchConversationPlan(planId: string, patch: ConversationPlanPatchInput): Promise<ConversationPlan>;
   deleteConversationPlan(planId: string, version: number): Promise<void>;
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
   /* ---- mock interviews (mock-rounds amendment 2026-12-31). The unified list, the atomic create and the
      content read are contract routes not yet on backend dev; every other method names a route that is. */
   listMockInterviews(options?: { limit?: number; offset?: number }): Promise<MockInterviewList>;
   readMockInterviewContent(): Promise<MockInterviewContent>;
   /** `GET /me/prep/preparation/mock-sessions/{id}` — one legacy single-round wrapper, on backend dev. */
   readMockSession(mockSessionId: string): Promise<MockSession>;
   /** `DELETE /me/prep/preparation/mock-sessions/{id}?version=` — removes a legacy single-round wrapper, on backend dev. */
   deleteMockSession(mockSessionId: string, version: number): Promise<void>;
   readMixedMock(mixedMockId: string): Promise<MixedMock>;
   /** Atomic whole-mock creation `in.prep-mixed-mock-create/2`: one write, no loose rounds when it fails. */
   createMockInterview(input: MockInterviewCreateInput, options?: PreparationWriteOptions): Promise<MixedMock>;
   /** "End the mock" — the server stores it as abandonment; neither route deletes learner work. */
   endMockInterview(mixedMockId: string): Promise<MixedMock>;
   deleteMockInterview(mixedMockId: string, version: number): Promise<void>;
   skipMockRound(mixedMockId: string, position: number): Promise<MixedMock>;
   /** Manual completion exists for coding and Behavioral wrappers only; design rounds end at their attempt boundary. */
   completeMockSession(mockSessionId: string): Promise<MockSession>;
   /** "End the round" for a started round — the work stays in its owning surface. */
   stopMockSession(mockSessionId: string): Promise<MockSession>;
   listMockLookbackLines(options?: { kind?: string; ticked?: boolean; mixedMockId?: string; mockSessionId?: string; limit?: number; offset?: number }): Promise<MockLookbackLineList>;
   createMockLookbackLine(input: MockLookbackLineCreateInput, options?: PreparationWriteOptions): Promise<MockLookbackLine>;
   patchMockLookbackLine(lineId: string, patch: MockLookbackLinePatchInput): Promise<MockLookbackLine>;
   deleteMockLookbackLine(lineId: string, version: number): Promise<void>;
   readFlashcardsDue(date?: string): Promise<FlashcardDueRead>;
   /**
    * One review on the fixed ladder. `expectedVersion` is 0 for a card with no row; the write answers 204
    * with no body — saved is the status alone. The outcome itself is ephemeral scheduling input — it is
    * never stored anywhere.
    */
   reviewFlashcard(itemId: string, cardId: string, outcome: FlashcardOutcome, expectedVersion: number): Promise<void>;
   /** `GET /me/practice/attempts/{id}/mock-round-drawing` (§12) — the read-only historical capture of a
       design round's drawing. Practice-artifact route keyed by the source practice attempt, so it survives
       the mock wrapper's deletion. A 404 means no capture exists — never a substitute empty drawing. */
   readMockRoundDrawing(attemptId: string): Promise<import("./types").MockRoundDrawingRead>;
   /** `POST .../mock-round-drawing/continue` — continuation as a separate new practice attempt. Guided
       self practice with the source's seniority: the body is empty because the empty-defaults create is
       the only shape the round screens offer. */
   continueMockRoundDrawing(attemptId: string, options?: PreparationWriteOptions): Promise<import("./types").MockRoundDrawingContinueResult>;
};
