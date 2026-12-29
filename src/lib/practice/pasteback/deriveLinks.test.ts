import { describe, expect, it } from "vitest";
import { deriveLessonToken, deriveStageTag } from "./deriveLinks";

describe("deriveStageTag", () => {
   it("recognizes an in-range final tag", () => {
      expect(deriveStageTag("No caching story [stage 3]", "system_design")).toEqual({
         stageNumber: 3,
         position: "design",
         raw: "No caching story [stage 3]",
      });
   });

   it("maps ml stage numbers through the shifted list", () => {
      expect(deriveStageTag("x [stage 4]", "ml_system_design")?.position).toBe("ml_reasoning");
      expect(deriveStageTag("x [stage 5]", "ml_system_design")?.position).toBe("evaluate_and_scale");
   });

   it("rejects out-of-range, malformed and non-final tags", () => {
      expect(deriveStageTag("x [stage 7]", "system_design")).toBeNull();
      expect(deriveStageTag("x [stage 0]", "system_design")).toBeNull();
      expect(deriveStageTag("x [stage 03]", "system_design")).toBeNull();
      expect(deriveStageTag("x [Stage 2]", "system_design")).toBeNull();
      expect(deriveStageTag("x [stage 2] extra", "system_design")).toBeNull();
      expect(deriveStageTag("[stage 2] x", "system_design")).toBeNull();
   });

   it("trims outer whitespace before testing the suffix", () => {
      expect(deriveStageTag("gap text [stage 1]  \n", "system_design")?.stageNumber).toBe(1);
   });
});

describe("deriveLessonToken", () => {
   const allowlist = [{ code: "L-CACHING" }, { code: "L-CONSISTENCY" }];

   it("recognizes an exact whitespace-delimited token", () => {
      expect(deriveLessonToken("Read L-CACHING before retrying", allowlist)).toEqual({ code: "L-CACHING", tokenIndex: 1 });
   });

   it("rejects unknown, case-shifted and punctuation-attached tokens", () => {
      expect(deriveLessonToken("Read l-caching", allowlist)).toBeNull();
      expect(deriveLessonToken("Read L-CACHING.", allowlist)).toBeNull();
      expect(deriveLessonToken("Read L-CACHING,then", allowlist)).toBeNull();
      expect(deriveLessonToken("Read L-INVENTED", allowlist)).toBeNull();
   });

   it("links nothing when the allowlist is empty", () => {
      expect(deriveLessonToken("Read L-CACHING", [])).toBeNull();
   });
});
