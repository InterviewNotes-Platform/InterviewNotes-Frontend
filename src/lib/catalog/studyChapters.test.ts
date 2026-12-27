import { describe, expect, it } from "vitest";
import { composeStudyChapters, problemSummary } from "./studyChapters";
import type { CatalogSection, CatalogSpineEntry } from "./types";

const entry = (position: string, withheld: boolean | null = false): CatalogSpineEntry => ({
   position,
   kind: position === "reference_solution" || position === "self_review" ? "review_surface" : "interview_stage",
   withheld: position === "reference_solution" || position === "self_review" ? null : withheld,
});
const spineOf = (...positions: string[]) => positions.map((position) => entry(position));
const section = (id: string, type: string, spine_position?: string | null): CatalogSection => ({
   id,
   type,
   title: null,
   body: { format: "markdown@1" as const, text: id },
   ...(spine_position === undefined ? {} : { spine_position }),
});
const chapterIds = (input: Parameters<typeof composeStudyChapters>[0]) => composeStudyChapters(input).map(({ id }) => id);
const sectionIds = (input: Parameters<typeof composeStudyChapters>[0], chapterId: string) =>
   composeStudyChapters(input)
      .find(({ id }) => id === chapterId)
      ?.groups.flatMap(({ sections }) => sections.map(({ id }) => id));

describe("composeStudyChapters", () => {
   it("R-03: the walkthrough, evidence references and design quiz leave the open path and read as closed blocks in their spine place", () => {
      const result = composeStudyChapters({
         spine: spineOf("design", "reference_solution"),
         sections: [
            section("hld", "high_level_design", "design"),
            section("walk", "interaction_walkthrough", "design"),
            section("sources", "evidence_references", "reference_solution"),
            section("quiz", "design_quiz", "reference_solution"),
            section("ref", "reference_design", "reference_solution"),
         ],
      });
      const highLevel = result.find(({ id }) => id === "study-high-level-design")!;
      // The open groups carry no closed type…
      for (const group of highLevel.groups.filter(({ presentation }) => presentation === "sections")) {
         expect(group.sections.map(({ type }) => type)).not.toContain("interaction_walkthrough");
      }
      // …and the walkthrough sits in a disclosures group inside the same position's chapters.
      const walkGroup = result
         .filter((chapter) => chapter.position === "design")
         .flatMap((chapter) => chapter.groups)
         .find((group) => group.sections.some(({ id }) => id === "walk"));
      expect(walkGroup?.presentation).toBe("disclosures");
      const reference = result.find(({ position }) => position === "reference_solution")!;
      const closedGroup = reference.groups.find((group) => group.sections.some(({ id }) => id === "sources" || id === "quiz"));
      expect(closedGroup?.presentation).toBe("disclosures");
      expect(closedGroup?.sections.map(({ id }) => id)).toEqual(["sources", "quiz"]);
      // Spine order is untouched: positions still compose in the backend's order.
      expect(result.map(({ position }) => position)).toEqual(["design", "design", "reference_solution"]);
   });

   it("R-03: a group the extraction empties out disappears instead of rendering a bare heading", () => {
      const result = composeStudyChapters({
         spine: spineOf("frame"),
         sections: [section("prompt", "prompt", "frame"), section("quiz", "design_quiz", "frame")],
      });
      const frame = result.find(({ id }) => id === "study-problem")!;
      expect(frame.groups.every((group) => group.sections.length > 0)).toBe(true);
      const closed = frame.groups.find((group) => group.presentation === "disclosures");
      expect(closed?.sections.map(({ id }) => id)).toEqual(["quiz"]);
   });

   it("keeps the backend spine order between positions", () => {
      expect(
         chapterIds({
            spine: spineOf("requirements", "frame"),
            sections: [section("fr", "functional_requirements", "requirements"), section("prompt", "prompt", "frame")],
         })
      ).toEqual(["study-requirements", "study-problem"]);
   });

   it("composes the four Low-Level Design positions as single-group chapters in spine order (amendment §2.1)", () => {
      const result = composeStudyChapters({
         spine: spineOf("frame", "object_model", "interfaces_and_contracts", "behavior_and_state", "verification"),
         sections: [
            section("prompt", "prompt", "frame"),
            section("om", "object_model", "object_model"),
            section("ic", "interface_contracts", "interfaces_and_contracts"),
            section("bs", "behavior_and_state", "behavior_and_state"),
            section("vf", "verification", "verification"),
         ],
      });
      expect(result.map(({ id }) => id)).toEqual(["study-problem", "study-object-model", "study-interfaces-contracts", "study-behavior-state", "study-verification"]);
      // No position is dropped: every LLD stage with a released section composes a chapter.
      expect(result).toHaveLength(5);
   });

   it("orders the fallback composition of a spineless Low-Level Design document by the canonical positions (amendment §2.1)", () => {
      // An older backend sends no spine at all: the chapter order is the canonical list's, and the LLD stages
      // precede depth-and-trade-offs and the review surfaces rather than trailing them.
      expect(
         chapterIds({
            spine: [],
            sections: [
               section("fu", "follow_ups", null),
               section("vf", "verification", null),
               section("prompt", "prompt", null),
               section("om", "object_model", null),
               section("ic", "interface_contracts", null),
               section("bs", "behavior_and_state", null),
               section("dd", "deep_dive", null),
               section("ref", "reference_design", null),
            ],
         })
      ).toEqual([
         "study-problem",
         "study-object-model",
         "study-interfaces-contracts",
         "study-behavior-state",
         "study-verification",
         "study-deep-dives",
         "study-follow-ups",
         "study-reference-solution",
      ]);
   });

   it("groups high-level before low-level material inside design while keeping authored order inside a type", () => {
      const result = composeStudyChapters({
         spine: spineOf("design"),
         sections: [
            section("entities", "core_entities", "design"),
            section("hld-b", "high_level_design", "design"),
            section("interfaces", "interfaces", "design"),
            section("hld-a", "high_level_design", "design"),
         ],
      });
      expect(result.map(({ id }) => id)).toEqual(["study-high-level-design", "study-low-level-design"]);
      expect(sectionIds({ spine: spineOf("design"), sections: [section("entities", "core_entities", "design"), section("hld-b", "high_level_design", "design"), section("hld-a", "high_level_design", "design")] }, "study-high-level-design")).toEqual([
         "entities",
         "hld-b",
         "hld-a",
      ]);
      expect(sectionIds({ spine: spineOf("design"), sections: [section("interfaces", "interfaces", "design")] }, "study-low-level-design")).toEqual(["interfaces"]);
   });

   it("groups deep dives before trade-offs inside their shared spine position", () => {
      expect(
         chapterIds({
            spine: spineOf("depth_and_trade_offs"),
            sections: [section("trade", "trade_offs", "depth_and_trade_offs"), section("dive", "deep_dive", "depth_and_trade_offs")],
         })
      ).toEqual(["study-deep-dives", "study-trade-offs"]);
   });

   it("preserves released hints, follow-ups, reference and review material while the availability-aware Practice boundary is absent", () => {
      const input = {
         spine: spineOf("frame", "follow_ups", "reference_solution", "self_review"),
         sections: [
            section("hint", "hint", "frame"),
            section("follow", "follow_ups", "follow_ups"),
            section("reference", "reference_design", "reference_solution"),
            section("rubric", "rubric_dimension", "self_review"),
            section("mistakes", "common_mistakes", "self_review"),
         ],
      };
      expect(chapterIds(input)).toEqual(["study-problem", "study-follow-ups", "study-reference-solution", "study-seniority"]);
      expect(sectionIds(input, "study-problem")).toEqual(["hint"]);
      expect(sectionIds(input, "study-follow-ups")).toEqual(["follow"]);
      expect(sectionIds(input, "study-reference-solution")).toEqual(["reference"]);
      expect(sectionIds(input, "study-seniority")).toEqual(["rubric", "mistakes"]);
      const result = composeStudyChapters(input);
      expect(result[0].groups[0]).toMatchObject({ presentation: "hints", explain: true });
      expect(result[1].groups[0]).toMatchObject({ presentation: "disclosures" });
      expect(result[2].groups[0]).toMatchObject({ presentation: "disclosures" });
      expect(result[3].groups.map(({ presentation }) => presentation)).toEqual(["disclosures", "disclosures"]);
   });

   it("keeps alternatives open as static Study comparison material while the reference design stays closed", () => {
      const input = {
         spine: spineOf("reference_solution"),
         sections: [section("alternative", "alternative", "reference_solution"), section("reference", "reference_design", "reference_solution")],
      };
      expect(chapterIds(input)).toEqual(["study-reference-solution"]);
      expect(sectionIds(input, "study-reference-solution")).toEqual(["reference", "alternative"]);
      expect(composeStudyChapters(input)[0].groups.map(({ presentation }) => presentation)).toEqual(["disclosures", "sections"]);
   });

   it("keeps seniority expectations open and rubric material closed beside them", () => {
      const input = {
         spine: spineOf("self_review"),
         sections: [section("levels", "level_expectations", "self_review"), section("rubric", "rubric_dimension", "self_review")],
      };
      expect(chapterIds(input)).toEqual(["study-seniority"]);
      expect(sectionIds(input, "study-seniority")).toEqual(["levels", "rubric"]);
      expect(composeStudyChapters(input)[0].groups.map(({ presentation }) => presentation)).toEqual(["sections", "disclosures"]);
   });

   it("assigns unit hints to their released depth target and keeps hints over withheld targets at stage level", () => {
      const targeted = { ...section("hint-targeted", "hint", "depth_and_trade_offs"), link: { target: "dive", withheld: false } };
      const withheld = { ...section("hint-withheld", "hint", "depth_and_trade_offs"), link: { target: "missing", withheld: true } };
      const result = composeStudyChapters({
         spine: spineOf("depth_and_trade_offs"),
         sections: [section("dive", "deep_dive", "depth_and_trade_offs"), targeted, withheld],
      });
      const deep = result.find(({ id }) => id === "study-deep-dives");
      expect(deep?.groups.find(({ key }) => key === "hints")?.sections.map(({ id }) => id)).toEqual(["hint-withheld"]);
      expect(deep?.groups.find(({ key }) => key === "dives")?.unitHints?.get("dive")?.map(({ id }) => id)).toEqual(["hint-targeted"]);
   });

   it("puts the one hint explanation on the first unit sequence when it precedes later stage sequences", () => {
      const targeted = { ...section("hint-targeted", "hint", "depth_and_trade_offs"), link: { target: "dive", withheld: false } };
      const result = composeStudyChapters({
         spine: spineOf("depth_and_trade_offs", "follow_ups"),
         sections: [section("dive", "deep_dive", "depth_and_trade_offs"), targeted, section("hint-later", "hint", "follow_ups"), section("follow", "follow_ups", "follow_ups")],
      });
      const deep = result.find(({ id }) => id === "study-deep-dives")?.groups.find(({ key }) => key === "dives");
      const followHints = result.find(({ id }) => id === "study-follow-ups")?.groups.find(({ key }) => key === "hints");
      expect(deep?.explainUnit).toBe("dive");
      expect(followHints?.explain).not.toBe(true);
   });

   it("keeps a withheld interview position visible without inventing which chapter is locked", () => {
      const result = composeStudyChapters({ spine: [entry("design", true)], sections: [] });
      expect(result).toHaveLength(1);
      expect(result[0]).toMatchObject({ id: "study-design", title: "Design", withheld: true, groups: [] });
   });

   it("keeps unknown non-practice sections instead of dropping them", () => {
      const result = composeStudyChapters({
         spine: spineOf("design"),
         sections: [section("future", "p4_future_unit", "design")],
      });
      expect(result.map(({ id }) => id)).toEqual(["study-low-level-design"]);
      expect(sectionIds({ spine: spineOf("design"), sections: [section("future", "p4_future_unit", "design")] }, "study-low-level-design")).toEqual(["future"]);
   });

   it("puts unplaceable non-practice sections in additional material", () => {
      expect(
         chapterIds({
            spine: spineOf("frame"),
            sections: [section("loose", "prompt", "design")],
         })
      ).toEqual(["study-additional-material"]);
   });

   it("uses canonical type positions only as a legacy no-spine fallback", () => {
      expect(
         chapterIds({
            sections: [section("reference", "reference_design"), section("trade", "trade_offs"), section("prompt", "prompt"), section("dive", "deep_dive")],
         })
      ).toEqual(["study-problem", "study-deep-dives", "study-trade-offs", "study-reference-solution"]);
   });
});


describe("the reading-depth summary (RD-1)", () => {
   const summarySection = { id: "s-sum", type: "summary", title: null, spine_position: "reference_solution", body: { format: "markdown@1" as const, text: "The answer in short." } };

   it("never composes the summary into any chapter, and surfaces it for the closed place at the top", () => {
      const item = {
         sections: [
            { id: "s-prompt", type: "prompt", title: null, spine_position: "frame", body: { format: "markdown@1" as const, text: "Design it." } },
            { id: "s-ref", type: "reference_design", title: null, spine_position: "reference_solution", body: { format: "markdown@1" as const, text: "The reference." } },
            summarySection,
         ],
         spine: [
            { position: "frame", kind: "interview_stage" as const, withheld: false },
            { position: "reference_solution", kind: "review_surface" as const, withheld: null },
         ],
      };
      const chapters = composeStudyChapters(item);
      const all = chapters.flatMap((chapter) => chapter.groups.flatMap((group) => group.sections.map((section) => section.id)));
      expect(all).not.toContain("s-sum");
      expect(all).toContain("s-ref");
      expect(problemSummary(item.sections)?.id).toBe("s-sum");
   });

   it("a document without a summary surfaces none", () => {
      expect(problemSummary([{ id: "s1", type: "prompt", title: null, body: { format: "markdown@1" as const, text: "x" } }])).toBeNull();
   });
});
