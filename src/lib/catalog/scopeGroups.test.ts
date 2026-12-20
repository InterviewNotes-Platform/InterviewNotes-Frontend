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

   it("returns null when a lead carries a second sentence, so trailing prose never becomes a struck chip", () => {
      // The last comma item must not absorb a following sentence about what the system does.
      expect(parseScopeGroups("**In scope.** features.\n\n**Out of scope.** Budget pacing, reporting. The system still records every delivery for later use.")).toBeNull();
      expect(parseScopeGroups("**In scope.** Features. It also logs.\n\n**Out of scope.** things.")).toBeNull();
      expect(parseScopeGroups("**In scope.** Really? No.\n\n**Out of scope.** things.")).toBeNull();
   });

   it("returns null when a lead uses a semicolon, since the items are no longer a plain comma list", () => {
      expect(parseScopeGroups("**In scope.** features; serving.\n\n**Out of scope.** things.")).toBeNull();
      expect(parseScopeGroups("**In scope.** features.\n\n**Out of scope.** pacing; reporting.")).toBeNull();
   });

   it("returns null when an item is a clause rather than a noun phrase, so carve-outs never render as exclusions", () => {
      for (const clause of ["except where the owner consents", "which the ranking service owns", "unless the caller retries", "including the audit log", "but not the archive", "however the fallback", "although cached", "where replication applies", "while the worker drains"]) {
         expect(parseScopeGroups(`**In scope.** features.\n\n**Out of scope.** pacing, ${clause}.`), clause).toBeNull();
      }
   });

   it("returns null when an item carries unbalanced brackets", () => {
      expect(parseScopeGroups("**In scope.** features (serving.\n\n**Out of scope.** things.")).toBeNull();
      expect(parseScopeGroups("**In scope.** features.\n\n**Out of scope.** pacing) nightly.")).toBeNull();
      expect(parseScopeGroups("**In scope.** features [serving.\n\n**Out of scope.** things.")).toBeNull();
   });

   it("still parses plain lists whose items legitimately contain balanced brackets", () => {
      const groups = parseScopeGroups("**In scope.** Feature flags (per user), serving.\n\n**Out of scope.** pacing.");
      expect(groups?.inScope).toEqual(["Feature flags (per user)", "serving"]);
   });
});
