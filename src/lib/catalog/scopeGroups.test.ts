import { describe, expect, it } from "vitest";
import { parseScopeGroups } from "./scopeGroups";

describe("parseScopeGroups", () => {
   it("parses the converted in/out-of-scope leads into item lists and keeps following paragraphs as markdown", () => {
      const groups = parseScopeGroups(
         "**In scope.** The objective and labels, features, serving, and evaluation.\n\n**Out of scope.** Auction design, budget pacing.\n\n**Related.** [Calibration](ref:knowledge.calibration) covers the correction.",
      );
      expect(groups).toEqual({
         inScope: ["The objective and labels", "features", "serving", "evaluation"],
         outOfScope: ["Auction design", "budget pacing"],
         rest: "**Related.** [Calibration](ref:knowledge.calibration) covers the correction.",
      });
   });

   it("returns null when either half is missing, out of order or prose-shaped, so the section falls back", () => {
      expect(parseScopeGroups("Plain scope prose.")).toBeNull();
      expect(parseScopeGroups("**In scope.** Only the in half.")).toBeNull();
      expect(parseScopeGroups("**Out of scope.** First.\n\n**In scope.** Second.")).toBeNull();
      expect(parseScopeGroups("**In scope.** items\ncontinued on a second line\n\n**Out of scope.** things.")).toBeNull();
      expect(parseScopeGroups("**In scope.** .\n\n**Out of scope.** things.")).toBeNull();
      expect(parseScopeGroups("**In scope.** one,, two.\n\n**Out of scope.** things.")).toBeNull();
   });
});
