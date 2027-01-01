import { describe, expect, it } from "vitest";
import { EMPTY_PROGRESS, fixturePreparationRepository, FIXTURE_GOALS, FIXTURE_NEXT_PROBLEMS, FIXTURE_PLAN, FIXTURE_PROFILE, FIXTURE_PROGRESS, FIXTURE_RECENT } from "./fixture";
import { isGoalProgress, isNextProblems, isPreparationPlan, isPreparationProfile, isPrepProgress, isRecentResourceList } from "./guards";
import { PREP_CATEGORIES } from "./types";

describe("the synthetic preparation fixture", () => {
   it("is contract-shaped on every read, so a drift fails here and never reaches a screen", () => {
      expect(isPreparationProfile(FIXTURE_PROFILE)).toBe(true);
      expect(isGoalProgress(FIXTURE_GOALS)).toBe(true);
      expect(isPrepProgress(FIXTURE_PROGRESS)).toBe(true);
      expect(isNextProblems(FIXTURE_NEXT_PROBLEMS)).toBe(true);
      expect(isPreparationPlan(FIXTURE_PLAN)).toBe(true);
      expect(isRecentResourceList(FIXTURE_RECENT)).toBe(true);
   });

   it("carries every category exactly once in contract order, even with no evidence", () => {
      expect(FIXTURE_PROGRESS.categories.map((row) => row.category)).toEqual([...PREP_CATEGORIES]);
   });

   it("uses only the contract's evidence vocabulary — no mastery or strength states anywhere", () => {
      const states = [
         ...FIXTURE_PROGRESS.categories.map((row) => row.evidence.state),
         ...FIXTURE_PROGRESS.skill_labels.map((row) => row.state),
         ...FIXTURE_PROGRESS.topic_keys.map((row) => row.state),
      ];
      for (const state of states) expect(["weak", "observed_no_weak_signal", "not_enough_evidence"]).toContain(state);
   });

   it("keeps unclear evidence out of the observation minimum", () => {
      for (const row of [...FIXTURE_PROGRESS.skill_labels, ...FIXTURE_PROGRESS.topic_keys]) {
         expect(row.observation_count).toBe(row.positive_count + row.negative_count);
      }
   });

   it("the empty-evidence variant is honest everywhere: not_enough_evidence, no rows, every input missing", () => {
      expect(isPrepProgress(EMPTY_PROGRESS)).toBe(true);
      expect(EMPTY_PROGRESS.categories.every((row: { evidence: { state: string } }) => row.evidence.state === "not_enough_evidence")).toBe(true);
      expect(EMPTY_PROGRESS.skill_labels).toEqual([]);
      expect(EMPTY_PROGRESS.topic_keys).toEqual([]);
      expect(EMPTY_PROGRESS.missing_inputs).toHaveLength(5);
   });

   it("the repository hands out the fixture shapes for the active learner and the new learner's own answers for the new one", async () => {
      const repository = fixturePreparationRepository();
      expect(await repository.readProfile()).toEqual(FIXTURE_PROFILE);
      expect(await repository.readProgress()).toEqual(FIXTURE_PROGRESS);
      const fresh = fixturePreparationRepository("new");
      expect(await fresh.readProgress()).toEqual(EMPTY_PROGRESS);
      expect((await fresh.readProfile()).target_role).toBeNull();
      expect((await fresh.readPlan()).days_out[0].entries).toEqual([]);
      expect((await fresh.readNextProblems()).evidence_state).toBe("not_enough_evidence");
   });

   it("self-reported and server-execution labels are exactly the contract's per input kind", () => {
      for (const row of [...FIXTURE_PROGRESS.skill_labels, ...FIXTURE_PROGRESS.topic_keys, ...FIXTURE_PROGRESS.categories.map((category) => ({ ...category.evidence, inputs: category.evidence.inputs }))]) {
         for (const input of row.inputs) {
            if (input.kind === "external_execution") {
               expect(input.self_reported).toBe(true);
               expect(input.server_execution).toBe("not_executed");
            } else if (input.kind === "final_evaluation" || input.kind === "practice_self_review") {
               expect(input.self_reported).toBe(false);
               expect(input.server_execution).toBe("not_applicable");
            }
         }
      }
   });
});

describe("the wire guards", () => {
   it("reject a body outside the contract as a whole rather than reading it partially", () => {
      expect(isPrepProgress({ ...FIXTURE_PROGRESS, schema_version: "in.prep-progress/2" })).toBe(false);
      expect(isPrepProgress({ ...FIXTURE_PROGRESS, categories: FIXTURE_PROGRESS.categories.slice(1) })).toBe(true);
      expect(isPreparationPlan(null)).toBe(false);
      expect(isNextProblems({ ...FIXTURE_NEXT_PROBLEMS, evidence_state: "strong" })).toBe(false);
      // The backend types preferred_categories as strings with a format rule, not a closed list: an unknown
      // value must not fail the profile and with it the home (integrator review 8104847773) — the screens show only known ones.
      expect(isPreparationProfile({ ...FIXTURE_PROFILE, preferred_categories: ["algorithms"] })).toBe(true);
      expect(isPreparationProfile({ ...FIXTURE_PROFILE, preferred_categories: [42] })).toBe(false);
      expect(isPreparationProfile({ ...FIXTURE_PROFILE, version: "4" })).toBe(false);
   });

   it("reject unknown reason codes and malformed resource references", () => {
      const bad = {
         ...FIXTURE_NEXT_PROBLEMS,
         items: [{ ...FIXTURE_NEXT_PROBLEMS.items[0], reasons: [{ code: "invented_reason" }] }],
      };
      expect(isNextProblems(bad)).toBe(false);
      const emptyWeakLabel = {
         ...FIXTURE_NEXT_PROBLEMS,
         items: [{ ...FIXTURE_NEXT_PROBLEMS.items[0], reasons: [{ code: "weak_dimension_evidence", label: "" }] }],
      };
      expect(isNextProblems(emptyWeakLabel)).toBe(false);
      const badRef = {
         ...FIXTURE_NEXT_PROBLEMS,
         items: [{ ...FIXTURE_NEXT_PROBLEMS.items[0], resource: { kind: "catalog_item", id: "x", schema_version: "in.prep-resource/2" } }],
      };
      expect(isNextProblems(badRef)).toBe(false);
   });
});
