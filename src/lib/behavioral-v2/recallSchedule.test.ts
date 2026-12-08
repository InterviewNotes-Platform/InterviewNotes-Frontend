import { describe, expect, it } from "vitest";

import { nextRecallSchedule } from "./recallSchedule";

describe("nextRecallSchedule", () => {
   it("uses the spec's bounded deterministic formula", () => {
      expect(nextRecallSchedule(1, 2.5, "again")).toEqual([1, 2.3]);
      expect(nextRecallSchedule(1, 2.5, "hard")).toEqual([2, 2.35]);
      expect(nextRecallSchedule(1, 2.5, "good")).toEqual([3, 2.5]);
      expect(nextRecallSchedule(1, 2.5, "easy")).toEqual([4, 2.65]);
   });

   it("exposes the low-ease ordering exactly instead of hiding it", () => {
      expect(nextRecallSchedule(1, 1.3, "good")).toEqual([3, 1.3]);
      expect(nextRecallSchedule(1, 1.3, "easy")).toEqual([2, 1.45]);
   });
});
