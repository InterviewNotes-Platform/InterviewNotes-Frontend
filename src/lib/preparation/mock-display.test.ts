import { describe, expect, it } from "vitest";
import { isOpenMixedMock, MOCK_ROUND_STATE_TEXT, MOCK_ROUND_TYPE_TEXT, mockPlannedMinutes, mockRoundsLine } from "./mock-display";
import { MOCK_ROUND_STATES, PREP_CATEGORIES } from "./types";

describe("the mock display text", () => {
   it("has wording for every round state and every category the wire can carry", () => {
      for (const state of MOCK_ROUND_STATES) expect(MOCK_ROUND_STATE_TEXT[state].length).toBeGreaterThan(0);
      for (const category of PREP_CATEGORIES) expect(MOCK_ROUND_TYPE_TEXT[category].length).toBeGreaterThan(0);
   });

   it("a never-started round reads differently from one still to come", () => {
      expect(MOCK_ROUND_STATE_TEXT.unstarted).not.toBe(MOCK_ROUND_STATE_TEXT.pending);
   });

   it("no state wording judges quality", () => {
      for (const state of MOCK_ROUND_STATES) expect(MOCK_ROUND_STATE_TEXT[state]).not.toMatch(/well|good|bad|pass|fail|score/i);
   });

   it("a mock is open only while it is configured or active", () => {
      expect(isOpenMixedMock("configured")).toBe(true);
      expect(isOpenMixedMock("active")).toBe(true);
      expect(isOpenMixedMock("completed")).toBe(false);
      expect(isOpenMixedMock("abandoned")).toBe(false);
   });

   it("the rounds line joins category and minutes without judgement", () => {
      const line = mockRoundsLine([
         { position: 1, category: "system_design", state: "completed", duration_minutes: 45 },
         { position: 2, category: "behavioral", state: "unstarted", duration_minutes: 15 },
      ]);
      expect(line).toBe("System design 45 · Behavioral 15");
      expect(mockPlannedMinutes([{ duration_minutes: 45 }, { duration_minutes: 15 }])).toBe(60);
   });
});
