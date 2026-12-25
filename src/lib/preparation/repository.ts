/**
 * The one seam between the preparation screens and their data. Today the implementation is fixture-backed
 * synthetic data — the backend ships later (specs#494: screens may be built against these shapes with synthetic
 * data; merging waits for the backend). When the backend lands, a client implementing this interface replaces
 * the fixture and no screen changes. Every shape is the contract wire shape; a fixture that drifts from the
 * contract fails the guards in the tests, not in the browser.
 */

import type { ExternalProblemList, GoalProgress, MistakeList, MockSessionList, NextProblems, PreparationPlan, PreparationProfile, PrepProgress, RecentResource, RevisionScheduleEntry } from "./types";

export type PreparationRepository = {
   readProfile(): Promise<PreparationProfile>;
   readGoalProgress(date?: string): Promise<GoalProgress>;
   readProgress(date?: string): Promise<PrepProgress>;
   readNextProblems(options?: { limit?: number; category?: "system_design" | "ml_system_design"; date?: string }): Promise<NextProblems>;
   readPlan(options?: { startDate?: string; days?: number }): Promise<PreparationPlan>;
   readRecentResources(): Promise<RecentResource[]>;
   listMistakes(options?: { status?: "active" | "resolved"; limit?: number; offset?: number }): Promise<MistakeList>;
   readRevisionSchedule(): Promise<RevisionScheduleEntry[]>;
   listExternalProblems(options?: { limit?: number; offset?: number }): Promise<ExternalProblemList>;
   listMockSessions(options?: { limit?: number; offset?: number }): Promise<MockSessionList>;
};
