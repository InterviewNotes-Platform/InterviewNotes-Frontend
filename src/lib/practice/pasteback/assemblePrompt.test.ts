import { describe, expect, it } from "vitest";
import { assembleCopyPrompt, PROMPT_CAP_UNITS, PROMPT_CLOSE_SENTINEL, PROMPT_OPEN_SENTINEL, type AssembleInput } from "./assemblePrompt";

const base: AssembleInput = {
   problemTitle: "Design a feed",
   category: "system_design",
   targetSeniority: "senior",
   promptText: ["Build the feed service.", "Scale to many readers."],
   stageWork: [
      { position: "frame", fields: { clarifying_questions: "Who reads?" } },
      { position: "design", fields: { notes: "sharded store" } },
   ],
   assumptions: ["Reads dominate writes"],
   interviewEvents: [
      { seq: 3, text: "Interviewer: what about fanout?" },
      { seq: 1, text: "Clarification revealed: traffic is global" },
   ],
   diagramNodes: [
      { id: "n2", type: "service", label: "Writer", explanation: "fanout on write" },
      { id: "n1", type: "database", label: "Store" },
   ],
   diagramEdges: [{ id: "e1", from: "n2", to: "n1", explanation: "writes through" }],
   diagramBoundaries: [{ id: "b1", type: "trust_boundary", label: "Edge of our network" }],
   freeLessons: [
      { code: "L-CONSISTENCY", title: "Consistency trade-offs" },
      { code: "L-CACHING", title: "Caching basics" },
   ],
};

describe("assembleCopyPrompt", () => {
   it("wraps the payload in the exact prompt sentinels", () => {
      const result = assembleCopyPrompt(base);
      expect(result.kind).toBe("ok");
      if (result.kind !== "ok") return;
      expect(result.prompt.startsWith(PROMPT_OPEN_SENTINEL + "\n")).toBe(true);
      expect(result.prompt.endsWith("\n" + PROMPT_CLOSE_SENTINEL)).toBe(true);
      expect(result.units).toBe(result.prompt.length);
   });

   it("emits the canonical stage-number list ascending for system_design", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      const list = result.prompt.split("Stage numbers for tags:\n")[1].split("\n\n")[0];
      expect(list).toBe("1 frame\n2 requirements\n3 design\n4 evaluate_and_scale\n5 depth_and_trade_offs\n6 follow_ups");
   });

   it("inserts ml_reasoning as stage 4 for ml_system_design", () => {
      const result = assembleCopyPrompt({ ...base, category: "ml_system_design" });
      if (result.kind !== "ok") throw new Error("expected ok");
      expect(result.prompt).toContain("4 ml_reasoning\n5 evaluate_and_scale\n6 depth_and_trade_offs\n7 follow_ups");
   });

   it("sorts the free-Lesson allowlist by code in UTF-16 order", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      const section = result.prompt.split("Free Lesson codes (code — title):\n")[1].split("\n\n")[0];
      expect(section).toBe("L-CACHING — Caching basics\nL-CONSISTENCY — Consistency trade-offs");
   });

   it("emits [none] when the allowlist is empty", () => {
      const result = assembleCopyPrompt({ ...base, freeLessons: [] });
      if (result.kind !== "ok") throw new Error("expected ok");
      expect(result.prompt).toContain("Free Lesson codes (code — title):\n[none]");
   });

   it("marks missing and empty-field stages as [empty] in canonical order", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      expect(result.prompt).toContain("Stage 1 (frame):\nClarifying questions:\nWho reads?");
      expect(result.prompt).toContain("Stage 2 (requirements):\n[empty]");
      expect(result.prompt).toContain("Stage 3 (design):\nOther saved notes:\nsharded store");
      expect(result.prompt).toContain("Stage 6 (follow_ups):\n[empty]");
   });

   it("introduces each stage field by its learner-visible label, with ML sub-section titles and the neutral label for a withheld sub-prompt", () => {
      const result = assembleCopyPrompt({
         ...base,
         category: "ml_system_design",
         mlSubsections: [{ key: "ml_objective", title: "Objective" }],
         stageWork: [
            { position: "frame", fields: { restate_task: "Rank stories." } },
            { position: "ml_reasoning", fields: { ml_objective: "Maximise watch time.", retired_probe: "kept but hidden" } },
            { position: "follow_ups", fields: { follow_up_answers: "Prepared." } },
         ],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      // Known fields carry their review-page labels, never their keys.
      expect(result.prompt).toContain("Restate the task:\nRank stories.");
      expect(result.prompt).toContain("Your answers to the follow-ups:\nPrepared.");
      expect(result.prompt).not.toContain("restate_task:");
      expect(result.prompt).not.toContain("follow_up_answers:");
      // An authored ML sub-section is introduced by its title.
      expect(result.prompt).toContain("Objective:\nMaximise watch time.");
      expect(result.prompt).not.toContain("ml_objective:");
      // A saved key no longer shown is covered by the neutral label: the withheld sub-prompt is not named.
      expect(result.prompt).toContain("Other saved notes:\nkept but hidden");
      expect(result.prompt).not.toContain("retired_probe:");
   });

   it("orders interview events by ascending sequence, not input order", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      const events = result.prompt.split("Visible interview events\n")[1].split("\n\nDiagram nodes")[0];
      expect(events.indexOf("traffic is global")).toBeLessThan(events.indexOf("fanout"));
   });

   it("sorts diagram nodes by stable element ID and edges by source then target", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      const nodes = result.prompt.split("Diagram nodes\n")[1].split("\n\nDiagram edges")[0];
      expect(nodes.indexOf("database: Store")).toBeLessThan(nodes.indexOf("service: Writer"));
   });

   it("emits [none] for empty subsections — a genuinely empty diagram stays copyable as [none]", () => {
      const result = assembleCopyPrompt({ ...base, assumptions: [], interviewEvents: [], diagramNodes: [], diagramEdges: [], diagramBoundaries: [] });
      if (result.kind !== "ok") throw new Error("expected ok");
      expect(result.prompt).toContain("Assumptions\n[none]");
      expect(result.prompt).toContain("Visible interview events\n[none]");
      expect(result.prompt).toContain("Diagram nodes\n[none]");
      expect(result.prompt).toContain("Diagram edges\n[none]");
      expect(result.prompt).toContain("Diagram boundaries\n[none]");
   });

   it("serializes diagram boundaries sorted by stable element ID after the edges", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramBoundaries: [
            { id: "b2", type: "trust_boundary", label: "Our network" },
            { id: "b1", type: "trust_boundary" },
         ],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      const section = result.prompt.split("Diagram boundaries\n")[1];
      expect(section.indexOf("trust_boundary: b1")).toBeLessThan(section.indexOf("trust_boundary: Our network"));
      expect(result.prompt.indexOf("Diagram edges")).toBeLessThan(result.prompt.indexOf("Diagram boundaries"));
   });

   it("v3: lists under each boundary the nodes inside it, named exactly as in Diagram nodes", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [
            { id: "n2", type: "service", label: "Writer", boundary: "b1" },
            { id: "n1", type: "database", label: "Store", boundary: "b1" },
            { id: "n3", type: "client", label: "Reader" },
         ],
         diagramBoundaries: [
            { id: "b1", type: "trust_boundary", label: "Edge of our network" },
            { id: "b2", type: "region", label: "Empty region" },
         ],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      const section = result.prompt.split("Diagram boundaries\n")[1];
      // Nodes sorted by stable element ID inside the boundary, one "- name" line each.
      expect(section).toContain("trust_boundary: Edge of our network\nContains:\n- Store\n- Writer");
      // A boundary holding no node says [none].
      expect(section).toContain("region: Empty region\nContains:\n[none]");
      // A node in no boundary appears in no Contains list.
      expect(section).not.toContain("- Reader");
   });

   it("v3: a boundary without a label next to one with a label, as the whole section text", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [
            { id: "n1", type: "service", label: "Writer", boundary: "b1" },
            { id: "n2", type: "database", label: "Store", boundary: "b2" },
         ],
         diagramBoundaries: [
            { id: "b1", type: "trust_boundary" },
            { id: "b2", type: "region", label: "Our network" },
         ],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      const section = result.prompt.split("Diagram boundaries\n")[1].split("\n[/INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]")[0];
      // The whole section, entry after entry: the unlabeled boundary falls back to its stable id, and exactly
      // one blank line separates the entries — neither zero nor two.
      expect(section).toBe(
         "trust_boundary: b1\nContains:\n- Writer" +
            "\n\n" +
            "region: Our network\nContains:\n- Store"
      );
   });

   it("v3: a duplicated label inside a boundary carries the same id suffix as in Diagram nodes", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [
            { id: "n1", type: "service", label: "Store", boundary: "b1" },
            { id: "n2", type: "database", label: "Store" },
         ],
         diagramBoundaries: [{ id: "b1", type: "trust_boundary" }],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      const section = result.prompt.split("Diagram boundaries\n")[1];
      expect(section).toContain("Contains:\n- Store (n1)");
   });

   it("carries the v2 instruction text verbatim, including the summary key and the stage-tag rule", () => {
      const result = assembleCopyPrompt(base);
      if (result.kind !== "ok") throw new Error("expected ok");
      for (const verbatim of [
         '"summary" is one plain-text string of one or two sentences about the answer as a whole.',
         "A string over 500 characters will not be shown with the others.",
         "End each string in \"gaps\" with exactly one tag [stage N] for the learner stage it concerns most",
         "Expect more depth on failure cases, trade-offs and operations as the target seniority rises.",
         "use single quotes instead of double quotes and do not use line breaks",
      ]) {
         expect(result.prompt).toContain(verbatim);
      }
      // The v1 shape is gone: keys are exactly the five of the v2 object.
      expect(result.prompt).toContain('The object has exactly the keys "format", "summary", "strengths", "gaps" and "next_steps".');
   });

   it("a payload near the 64,000-unit bound still assembles, and one over it does not", () => {
      // Grow the stage text until the payload sits just under the bound: assembling at the boundary
      // is exact arithmetic, never silent truncation.
      // Measure the empty payload, then fill to just below the bound: boundary arithmetic is exact.
      const empty = assembleCopyPrompt({ ...base, stageWork: [] });
      if (empty.kind !== "ok") throw new Error("expected ok");
      // The field intro (its learner-visible label, not its key) is a constant overhead per field,
      // so one measured correction lands exactly: both result kinds carry the unit count.
      let fill = 64_000 - empty.units - 10;
      const assemble = (count: number) => assembleCopyPrompt({ ...base, stageWork: [{ position: "frame", fields: { notes: "x".repeat(count) } }] });
      fill -= assemble(fill).units - (64_000 - 10);
      const probe = assemble(fill);
      expect(probe.kind).toBe("ok");
      if (probe.kind !== "ok") return;
      expect(probe.units).toBeLessThanOrEqual(64_000);
      expect(probe.units).toBeGreaterThan(63_000);
      const over = assemble(fill + 20);
      expect(over.kind).toBe("over_cap");
   });

   it("returns over_cap without a payload beyond the contract bound", () => {
      const huge = assembleCopyPrompt({ ...base, problemTitle: "x".repeat(PROMPT_CAP_UNITS) });
      expect(huge.kind).toBe("over_cap");
      expect(huge).not.toHaveProperty("prompt");
   });

   it("is deterministic for identical input", () => {
      const a = assembleCopyPrompt(base);
      const b = assembleCopyPrompt(base);
      expect(a).toEqual(b);
   });

   it("never includes coordinates, layout or provider content", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [{ id: "n1", type: "service", label: "L" }],
      });
      if (result.kind !== "ok") throw new Error("expected ok");
      expect(result.prompt).not.toMatch(/\bx\s*[:=]\s*\d/);
      expect(result.prompt).not.toContain("rubric");
   });

   it("disambiguates duplicate node labels in nodes and edge endpoints", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [
            { id: "n1", type: "service", label: "API", explanation: "first" },
            { id: "n2", type: "service", label: "API", explanation: "second" },
         ],
         diagramEdges: [{ id: "e1", from: "n1", to: "n2", explanation: "calls" }],
      });
      expect(result.kind).toBe("ok");
      if (result.kind !== "ok") return;
      expect(result.prompt).toContain("service: API (n1)");
      expect(result.prompt).toContain("service: API (n2)");
      expect(result.prompt).toContain("API (n1) -> API (n2)");
   });

   it("falls back to the stable id for blank node labels in nodes and edge endpoints", () => {
      const result = assembleCopyPrompt({
         ...base,
         diagramNodes: [{ id: "n9", type: "queue", label: "  ", explanation: "" }],
         diagramEdges: [{ id: "e1", from: "n9", to: "n9", explanation: "" }],
      });
      expect(result.kind).toBe("ok");
      if (result.kind !== "ok") return;
      expect(result.prompt).toContain("queue: n9");
      expect(result.prompt).toContain("n9 -> n9");
   });
});
