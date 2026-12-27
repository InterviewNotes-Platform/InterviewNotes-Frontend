import { describe, expect, it } from "vitest";
import { withoutFollowupIds } from "./followup";

describe("withoutFollowupIds (the follow-up display rule, owner decision 2026-12-27)", () => {
   it("hides one id", () => {
      expect(withoutFollowupIds("After follow-up fu-3: the cache key")).toBe("After a follow-up: the cache key");
   });
   it("hides several ids", () => {
      expect(withoutFollowupIds("After follow-up fu-3, fu-7: the cache key")).toBe("After a follow-up: the cache key");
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
