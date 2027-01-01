import type { MockInterviewRoundSummary, MockRoundState, MixedMockState, PrepCategory } from "./types";

/*
 * Display text for the mock-interview surfaces, kept in one place so the list, the detail page and the
 * in-round screen agree. State is activity only: the wording says what happened, never how well.
 */

// Keyed on the preparation category rather than the round-type closed set: legacy single-round mocks
// carry categories the atomic create no longer offers, and the unified list shows them as they are.
export const MOCK_ROUND_TYPE_TEXT: Record<PrepCategory, string> = {
   coding: "Coding",
   system_design: "System design",
   ml_system_design: "ML system design",
   low_level_design: "Low-level design",
   behavioral: "Behavioral",
};

/**
 * Round state wording. `pending` is a round still to come in a running mock; `unstarted` is one that never
 * ran because the mock ended first — the two read differently because they mean different things.
 */
export const MOCK_ROUND_STATE_TEXT: Record<MockRoundState, string> = {
   pending: "Not started",
   active: "In progress",
   completed: "Done",
   skipped: "Skipped",
   abandoned: "Stopped",
   unstarted: "Never started",
   unavailable: "Not available",
};

export const MIXED_MOCK_STATE_TEXT: Record<MixedMockState, string> = {
   configured: "Set up, not started",
   active: "In progress",
   completed: "Done",
   abandoned: "Ended early",
};

/** A mock stays open — the clock may still be running or rounds remain — until it is completed or ended. */
export function isOpenMixedMock(state: MixedMockState): boolean {
   return state === "configured" || state === "active";
}

/** The rounds line of a list row: "Coding 45 · System design 60". */
export function mockRoundsLine(rounds: MockInterviewRoundSummary[]): string {
   return rounds.map((round) => `${MOCK_ROUND_TYPE_TEXT[round.category]} ${round.duration_minutes}`).join(" · ");
}

/** Whole-mock minutes planned — a sum of the round minutes, stated as planned time, never as achievement. */
export function mockPlannedMinutes(rounds: { duration_minutes: number }[]): number {
   return rounds.reduce((total, round) => total + round.duration_minutes, 0);
}

export function roundPositionLabel(round: MockInterviewRoundSummary, index: number): string {
   return `Round ${index + 1}: ${MOCK_ROUND_TYPE_TEXT[round.category]}, ${round.duration_minutes} min — ${MOCK_ROUND_STATE_TEXT[round.state]}`;
}

