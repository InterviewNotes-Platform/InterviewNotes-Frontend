import { describe, expect, it } from "vitest";
import type { StudyChapter } from "@/lib/catalog/studyChapters";
import type { CatalogSection } from "@/lib/catalog/types";
import { buildDepthPlan } from "./depthPlan";

function section(id: string, type: string, words: string, depth?: string): CatalogSection {
   return { id, type, title: null, body: { format: "markdown@1", text: words }, ...(depth ? { depth } : {}) };
}

function chapter(id: string, groups: StudyChapter["groups"]): StudyChapter {
   return { id, title: `Title of ${id}`, position: "design", withheld: false, groups };
}

describe("the depth plan (RD-1 §1–3)", () => {
   it("walks chapters and groups in render order", () => {
      const chapters = [
         chapter("study-a", [{ key: "statement", title: null, presentation: "sections", sections: [section("s1", "prompt", "one two three")] }]),
         chapter("study-b", [{ key: "deep", title: null, presentation: "sections", sections: [section("s2", "deep_dive", "four five")] }]),
      ];
      const plan = buildDepthPlan(chapters);
      expect(plan.parts.map((part) => part.id)).toEqual(["s1", "s2"]);
      expect(plan.parts[0]).toMatchObject({ depth: "essentials", words: 3, chapterId: "study-a" });
      expect(plan.parts[1]).toMatchObject({ depth: "depth", words: 2, chapterId: "study-b" });
   });

   it("counts a hint sequence as one closed reference block", () => {
      const chapters = [
         chapter("study-a", [
            { key: "hints", title: null, presentation: "hints", sections: [section("h1", "hint", "one two"), section("h2", "hint", "three four")] },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      expect(plan.parts).toHaveLength(1);
      expect(plan.parts[0]).toMatchObject({ id: "h1", depth: "reference", words: 4 });
      expect(plan.parts[0].title).toBe("Hints for Title of study-a (2)");
   });

   it("gives a unit's own hints their own part before the unit", () => {
      const chapters = [
         chapter("study-a", [
            {
               key: "clarifications",
               title: null,
               presentation: "disclosures",
               sections: [section("c1", "clarification", "five")],
               unitHints: new Map([["c1", [section("h1", "hint", "one two three")]]]),
            },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      expect(plan.parts.map((part) => part.id)).toEqual(["h1", "c1"]);
   });

   it("counts a follow-up's branches inside its parent", () => {
      const chapters = [
         chapter("study-a", [
            {
               key: "followUps",
               title: null,
               presentation: "disclosures",
               sections: [section("f1", "follow_ups", "one")],
               branches: new Map([["f1", [section("b1", "follow_ups", "two three")]]]),
            },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      expect(plan.parts).toHaveLength(1);
      expect(plan.parts[0].words).toBe(3);
   });

   it("totals the minutes cumulatively and the additions per band", () => {
      const many = (n: number) => Array.from({ length: n }, () => "word").join(" ");
      const chapters = [
         chapter("study-a", [
            {
               key: "mixed",
               title: null,
               presentation: "sections",
               sections: [section("e", "prompt", many(200)), section("d", "deep_dive", many(400))],
            },
            { key: "hints", title: null, presentation: "hints", sections: [section("h", "hint", many(200))] },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      // 200 words essentials = 1 min; +400 depth words = 3 total; +200 reference = 4 total.
      expect(plan.minutes).toEqual({ essentials: 1, depth: 3, reference: 4 });
      expect(plan.additions).toEqual({ essentials: 1, depth: 2, reference: 1 });
   });

   it("ignores words inside fenced code and diagrams", () => {
      const chapters = [
         chapter("study-a", [
            { key: "statement", title: null, presentation: "sections", sections: [section("s", "prompt", "real words\n```mermaid\nmany diagram tokens here\n```")] },
         ]),
      ];
      expect(buildDepthPlan(chapters).parts[0].words).toBe(2);
   });
});
