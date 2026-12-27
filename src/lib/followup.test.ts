import { describe, expect, it } from "vitest";
import { withoutFollowupIds } from "./followup";

describe("withoutFollowupIds (the follow-up display rule, owner decision 2026-12-27)", () => {
   it("hides one id", () => {
      expect(withoutFollowupIds("After follow-up fu-3: the cache key")).toBe("After a follow-up: the cache key");
   });
   it("hides several ids", () => {
      expect(withoutFollowupIds("After follow-up fu-3, fu-7: the cache key")).toBe("After a follow-up: the cache key");
   });
   it("a wrapped item may carry the line break between two ids (integrator 8123769294)", () => {
      expect(withoutFollowupIds("After follow-up fu-3,\nfu-7: the cache key")).toBe("After a follow-up: the cache key");
   });
   it("keeps exactly one space between the lead-in and the rest", () => {
      expect(withoutFollowupIds("After a follow-up x".length ? "After follow-up fu-3:  the cache key" : "")).toBe("After a follow-up: the cache key");
   });
   it("ordinary prose is never touched (integrator 8123769294/1)", () => {
      const cost = "After follow-up questions about cost, revisit the budget: the answer";
      expect(withoutFollowupIds(cost)).toBe(cost);
      const customer = "After follow-up with the customer: the answer";
      expect(withoutFollowupIds(customer)).toBe(customer);
   });
   it("never touches the words without an id", () => {
      expect(withoutFollowupIds("After follow-up: the cache key")).toBe("After follow-up: the cache key");
   });
   it("never touches text that does not begin with the prefix", () => {
      expect(withoutFollowupIds("Mentioned after follow-up fu-3: no")).toBe("Mentioned after follow-up fu-3: no");
      expect(withoutFollowupIds("A different line entirely")).toBe("A different line entirely");
   });
   it("only rewrites the beginning, never a later mention", () => {
      expect(withoutFollowupIds("The trade-off, after follow-up fu-3: explained")).toBe("The trade-off, after follow-up fu-3: explained");
   });
});
