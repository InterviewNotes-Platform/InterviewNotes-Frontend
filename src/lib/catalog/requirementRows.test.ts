import { describe, expect, it } from "vitest";
import { parseRequirementRows } from "./requirementRows";

describe("parseRequirementRows", () => {
   it("parses numbered FR rows and bulleted NFR rows with their ids, titles and bodies", () => {
      const fr = parseRequirementRows(
         "1. **FR-1: score eligible ads online.** For each ad request, score every eligible ad.\n2. **FR-2: emit calibrated probabilities.** Produce click probabilities.",
      );
      expect(fr).toEqual([
         { id: "FR-1", title: "score eligible ads online", body: "For each ad request, score every eligible ad." },
         { id: "FR-2", title: "emit calibrated probabilities", body: "Produce click probabilities." },
      ]);
      const nfr = parseRequirementRows("- **NFR-LAT: serving latency.** Click scoring must finish within the budget.");
      expect(nfr).toEqual([{ id: "NFR-LAT", title: "serving latency", body: "Click scoring must finish within the budget." }]);
   });

   it("returns null for prose, partial structure, multi-line rows and empty bodies so the section falls back to markdown", () => {
      expect(parseRequirementRows("Plain prose without any rows.")).toBeNull();
      expect(parseRequirementRows("")).toBeNull();
      expect(parseRequirementRows("1. **FR-1: a row.** Body.\n\nA trailing paragraph.")).toBeNull();
      expect(parseRequirementRows("1. **FR-1: a row.** Body.\n   continuation of the row")).toBeNull();
      expect(parseRequirementRows("- a plain bullet without a bold id")).toBeNull();
      expect(parseRequirementRows("1. **no colon inside the bold.** body")).toBeNull();
      // Indentation is significant in Markdown: an indented row-shaped line is a nested item or code content, not a top-level row.
      expect(parseRequirementRows("1. **FR-1: a row.** Body.\n  2. **FR-2: nested-looking.** Body.")).toBeNull();
      expect(parseRequirementRows("    1. **FR-1: code-shaped.** Body.")).toBeNull();
   });
});
