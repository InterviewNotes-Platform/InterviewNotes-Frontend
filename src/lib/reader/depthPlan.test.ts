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

describe("the depth rows (RD-1 §3, integrator 8126617936)", () => {
   it("hints never form, join or count in a row, and are transparent inside a run (point 5)", () => {
      const chapters = [
         chapter("study-a", [
            {
               key: "mixed",
               title: null,
               presentation: "sections",
               sections: [section("d1", "deep_dive", "one two"), section("e1", "prompt", "three")],
               unitHints: new Map([["d1", [section("h1", "hint", "nine nine")]]]),
            },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      // The hint part exists for hiding but no row names it.
      expect(plan.parts.some((part) => part.hint)).toBe(true);
      for (const row of plan.rows) {
         expect(row.titles.join(" ")).not.toContain("Hints for");
      }
   });

   it("a run of consecutive same-band hidden parts inside a chapter makes one parts row (point 5)", () => {
      const chapters = [
         chapter("study-a", [
            {
               key: "mixed",
               title: null,
               presentation: "sections",
               sections: [section("e", "prompt", "zero"), section("d1", "deep_dive", "one two"), section("d2", "assumptions", "three four"), section("r1", "clarification", "five")],
            },
         ]),
      ];
      const plan = buildDepthPlan(chapters);
      const partsRows = plan.rows.filter((row) => row.scope === "parts");
      // one + Depth row for d1+d2, one + Ref row for r1 — per band, never escalated
      expect(partsRows).toHaveLength(2);
      expect(partsRows[0]).toMatchObject({ band: "depth", count: 2, words: 4, beforePartId: "d1" });
      expect(partsRows[1]).toMatchObject({ band: "reference", count: 1, beforePartId: "r1" });
   });

   it("a chapter whose parts all hide bands to its shallowest part and joins a chapter row (point 4)", () => {
      const chapters = [
         chapter("study-a", [{ key: "x", title: null, presentation: "sections", sections: [section("e", "prompt", "one")] }]),
         chapter("study-b", [{ key: "y", title: null, presentation: "sections", sections: [section("d", "deep_dive", "two")] }]),
         chapter("study-c", [{ key: "z", title: null, presentation: "sections", sections: [section("d2", "deep_dive", "three")] }]),
      ];
      const plan = buildDepthPlan(chapters);
      expect(plan.chapters.find((ch) => ch.id === "study-a")?.band).toBe("essentials");
      expect(plan.chapters.find((ch) => ch.id === "study-b")?.band).toBe("depth");
      const chapterRows = plan.rows.filter((row) => row.scope === "chapter");
      expect(chapterRows).toHaveLength(1);
      expect(chapterRows[0]).toMatchObject({ band: "depth", count: 2, titles: ["Title of study-b", "Title of study-c"], beforeChapterId: "study-b" });
   });

   it("a visible chapter breaks a chapter run and a row never crosses into it (point 4)", () => {
      const chapters = [
         chapter("study-a", [{ key: "x", title: null, presentation: "sections", sections: [section("d", "deep_dive", "one")] }]),
         chapter("study-b", [{ key: "y", title: null, presentation: "sections", sections: [section("e", "prompt", "two")] }]),
         chapter("study-c", [{ key: "z", title: null, presentation: "sections", sections: [section("d2", "deep_dive", "three")] }]),
      ];
      const plan = buildDepthPlan(chapters);
      const chapterRows = plan.rows.filter((row) => row.scope === "chapter");
      expect(chapterRows).toHaveLength(2);
      expect(chapterRows[0].count).toBe(1);
      expect(chapterRows[1].count).toBe(1);
   });
});
