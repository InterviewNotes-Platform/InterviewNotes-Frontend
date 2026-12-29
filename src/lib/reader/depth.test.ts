import { describe, expect, it } from "vitest";
import { depthNames, depthOfSection, minutesFor, parseDepthChoice, visibleAt, wordCount } from "./depth";

describe("the reading depth of a section (RD-1 §2)", () => {
   it("lets the section's own server depth win over its type", () => {
      expect(depthOfSection({ type: "hint", depth: "essentials" })).toBe("essentials");
      expect(depthOfSection({ type: "prompt", depth: "reference" })).toBe("reference");
   });

   it("ignores an unknown future server value and falls back to the type", () => {
      expect(depthOfSection({ type: "hint", depth: "expert" })).toBe("reference");
      expect(depthOfSection({ type: "prompt", depth: null })).toBe("essentials");
   });

   it.each(["prompt", "scope_clarification", "functional_requirements", "non_functional_requirements", "high_level_design", "trade_offs", "common_mistakes", "ml_objective", "labels"])(
      "reads %s as Essentials by type",
      (type) => {
         expect(depthOfSection({ type, depth: null })).toBe("essentials");
      },
   );

   it.each(["clarification", "interaction_walkthrough", "evidence_references", "rubric_dimension", "design_quiz", "hint"])("reads %s as Reference by type", (type) => {
      expect(depthOfSection({ type, depth: null })).toBe("reference");
   });

   it("reads everything else as Depth", () => {
      expect(depthOfSection({ type: "deep_dive", depth: null })).toBe("depth");
      expect(depthOfSection({ type: "assumption", depth: null })).toBe("depth");
      expect(depthOfSection({ type: "a_type_nobody_knows", depth: null })).toBe("depth");
   });
});

describe("the cumulative visibility", () => {
   it("shows Essentials at every choice", () => {
      expect(visibleAt("essentials", "essentials")).toBe(true);
      expect(visibleAt("essentials", "depth")).toBe(true);
      expect(visibleAt("essentials", "reference")).toBe(true);
   });

   it("hides Depth at Essentials and Reference at everything but Reference", () => {
      expect(visibleAt("depth", "essentials")).toBe(false);
      expect(visibleAt("depth", "depth")).toBe(true);
      expect(visibleAt("reference", "essentials")).toBe(false);
      expect(visibleAt("reference", "depth")).toBe(false);
      expect(visibleAt("reference", "reference")).toBe(true);
   });
});

describe("the minutes count (RD-1 §1)", () => {
   it("counts words outside fenced code and diagrams", () => {
      const text = "The system serves reads.\n\n```mermaid\nflowchart LR\nA --> B\n```\n\nMore prose here.";
      expect(wordCount(text)).toBe(7);
   });

   it("counts words outside inline code", () => {
      expect(wordCount("Use `cache.get(key)` for reads")).toBe(3);
   });

   it("rounds at 200 words a minute, never below one for a body", () => {
      expect(minutesFor(0)).toBe(0);
      expect(minutesFor(30)).toBe(1);
      expect(minutesFor(200)).toBe(1);
      expect(minutesFor(299)).toBe(1);
      expect(minutesFor(300)).toBe(2);
      expect(minutesFor(1000)).toBe(5);
   });
});

describe("the stored choice", () => {
   it("accepts exactly the three choices", () => {
      expect(parseDepthChoice("essentials")).toBe("essentials");
      expect(parseDepthChoice("depth")).toBe("depth");
      expect(parseDepthChoice("reference")).toBe("reference");
      expect(parseDepthChoice("everything")).toBeNull();
      expect(parseDepthChoice(null)).toBeNull();
      expect(parseDepthChoice("")).toBeNull();
   });
});

describe("the accessible names (RD-1 §1)", () => {
   it("carry the minutes of each cumulative band", () => {
      expect(depthNames({ essentials: 4, depth: 9, reference: 12 })).toEqual({
         essentials: "Essentials only, about 4 minutes",
         depth: "Essentials and Depth, about 9 minutes",
         reference: "Everything, including Reference, about 12 minutes",
      });
   });
});
