import { describe, expect, it } from "vitest";
import { chapterSegments, spliceFigures } from "./anchoredFigures";
import { architectureViews } from "./architectureView";
import { SERVED_R3 } from "./explorer.test";

/**
 * Contract v0 §15 transport and §6.1 concept_flow semantics: the array shape, per-element resilience, and the
 * rule that a missing capability boolean is never a denial for concept_flow — availability derives only from
 * the presence of the narrowed data blocks.
 */

const CONCEPT_FLOW = {
   schema: "educational-interaction@1",
   kind: "concept_flow",
   kind_version: 1,
   interaction_id: "interaction.lesson.demo.figure-a",
   title: "How the scheduler picks",
   summary: "A small figure.",
   owning_section_id: "the-loop",
   fallback: { section_id: "the-loop", mermaid_index: 0 },
   scene: {
      layout: "graph",
      lanes: [{ lane_id: "lane-a", label: "Requests", order: 1 }],
      nodes: [
         { node_id: "client", label: "Client", lane_id: "lane-a" },
         { node_id: "server", label: "Server", lane_id: "lane-a" },
      ],
      edges: [{ edge_id: "e1", source: "client", target: "server" }],
   },
};

describe("architectureViews transport narrowing (contract v0 §15)", () => {
   it("reads the array in served order and narrows each element independently", () => {
      const views = architectureViews([SERVED_R3, CONCEPT_FLOW]);
      expect(views).toHaveLength(2);
      expect(views[0].kind).toBe("architecture_flow");
      expect(views[1].kind).toBe("concept_flow");
   });
   it("treats absence, non-arrays and empty arrays as static Markdown only", () => {
      expect(architectureViews(undefined)).toEqual([]);
      expect(architectureViews(null)).toEqual([]);
      expect(architectureViews([])).toEqual([]);
      expect(architectureViews("not an array")).toEqual([]);
      expect(architectureViews({ schema: "educational-interaction@1" })).toEqual([]);
   });
   it("drops malformed elements individually without poisoning the well-formed ones", () => {
      const views = architectureViews([{ garbage: true }, CONCEPT_FLOW, null, 42]);
      expect(views).toHaveLength(1);
      expect(views[0].kind).toBe("concept_flow");
   });
   it("keeps the legacy singular object unread — a singular transport is not the contract", () => {
      expect(architectureViews(SERVED_R3)).toEqual([]);
   });
});

describe("concept_flow capability derivation (contract v0 §15/§6.1)", () => {
   it("derives static_diagram from the scene rather than a missing boolean", () => {
      const [view] = architectureViews([CONCEPT_FLOW]);
      expect(view.capabilities.static_diagram).toBe(true);
   });
   it("a missing capability object never denies: walkthrough derives from scenario presence", () => {
      const withSteps = {
         ...CONCEPT_FLOW,
         scenarios: [
            {
               scenario_id: "s1",
               kind: "normal_flow",
               title: "The loop",
               purpose: "Show the loop.",
               steps: [{ step_id: "st1", title: "Ask", explanation: "The client asks.", active_node_ids: ["client"], active_edge_ids: [], focus_node_ids: ["client"] }],
            },
         ],
         text_equivalent: [{ scenario_id: "s1", step_id: "st1", title: "Ask", body: "The client asks." }],
      };
      const [view] = architectureViews([withSteps]);
      expect(view.capabilities.walkthrough).toBe(true);
   });
   it("blocks absent from concept_flow stay off: requirement highlighting and decision pins", () => {
      const [view] = architectureViews([CONCEPT_FLOW]);
      expect(view.capabilities.requirement_highlighting).toBe(false);
      expect(view.capabilities.decision_pins).toBe(false);
   });
   it("what_if requires both parameters and outcomes", () => {
      const onlyParameters = { ...CONCEPT_FLOW, parameters: [{ parameter_id: "p1", label: "P", unit: "x", stops: [{ value: 1, label: "one" }], default_stop: 0 }] };
      expect(architectureViews([onlyParameters])[0].capabilities.what_if).toBe(false);
   });
   it("narrows the owning-section anchor and drops inconsistent ones", () => {
      const [anchored] = architectureViews([CONCEPT_FLOW]);
      expect(anchored.owning_section_id).toBe("the-loop");
      expect(anchored.fallback).toEqual({ section_id: "the-loop", mermaid_index: 0 });
      const mismatched = { ...CONCEPT_FLOW, fallback: { section_id: "other-section", mermaid_index: 0 } };
      expect(architectureViews([mismatched])[0].fallback).toBeUndefined();
      const bothOrdinals = { ...CONCEPT_FLOW, fallback: { section_id: "the-loop", mermaid_index: 0, table_index: 0 } };
      expect(architectureViews([bothOrdinals])[0].fallback).toBeUndefined();
   });
   it("architecture_flow keeps its explicit server booleans: missing stays denied", () => {
      const [view] = architectureViews([{ ...SERVED_R3, capabilities: {} }]);
      expect(view.capabilities.walkthrough).toBe(false);
      expect(view.capabilities.static_diagram).toBe(false);
   });
});

const LESSON_BODY = [
   "Opening prose before the chapters.",
   "",
   "## The loop {#the-loop}",
   "",
   "Words about the loop.",
   "",
   "```mermaid",
   "graph LR",
   "  A-->B",
   "```",
   "",
   "More words.",
   "",
   "## Another chapter {#another}",
   "",
   "| Column | Value |",
   "| ------ | ----- |",
   "| a      | 1     |",
   "",
   "Closing.",
].join("\n");

describe("concept_flow scene layout narrowing (contract v0 §6.1)", () => {
   it("a missing or out-of-vocabulary layout renders static — the whole figure", () => {
      const noLayout = { ...CONCEPT_FLOW, scene: { ...CONCEPT_FLOW.scene, layout: undefined } };
      expect(architectureViews([noLayout])).toEqual([]);
      const badLayout = { ...CONCEPT_FLOW, scene: { ...CONCEPT_FLOW.scene, layout: "starfield" } };
      expect(architectureViews([badLayout])).toEqual([]);
   });
   it("lanes, readout and trace are valid contract shapes but render static until their renderers exist", () => {
      for (const layout of ["lanes", "readout", "trace"]) {
         const unsupported = { ...CONCEPT_FLOW, scene: { ...CONCEPT_FLOW.scene, layout } };
         expect(architectureViews([unsupported])).toEqual([]);
      }
   });
   it("the graph layout narrows and renders", () => {
      expect(architectureViews([CONCEPT_FLOW])).toHaveLength(1);
   });
   it("narrows the concept_flow inspector shape: scales_with and failure_modes, no interfaces", () => {
      const withInspector = {
         ...CONCEPT_FLOW,
         component_inspector: [
            { node_id: "client", responsibility: "The asker.", scales_with: ["request rate"], failure_modes: ["misreading the loop"] },
            { node_id: "server", responsibility: "The answerer.", interfaces: ["should not narrow"], scales_with: ["concurrency"], failure_modes: ["overload"], linked_decision_ids: ["d1"] },
         ],
      };
      const [view] = architectureViews([withInspector]);
      expect(view.component_inspector).toHaveLength(2);
      expect(view.component_inspector![0].scales_with).toEqual(["request rate"]);
      expect(view.component_inspector![0].interfaces).toEqual([]);
      expect(view.component_inspector![1].linked_decision_ids).toEqual([]);
      expect(view.capabilities.component_inspector).toBe(true);
      expect(view.capabilities.keep_in_view).toBe(false);
   });
   it("drops concept_flow inspector rows that break the 1-3 bounds or name unknown nodes", () => {
      const rows = {
         ...CONCEPT_FLOW,
         component_inspector: [
            { node_id: "client", responsibility: "x", scales_with: ["a", "b", "c", "d"], failure_modes: ["m"] },
            { node_id: "ghost", responsibility: "x", scales_with: ["a"], failure_modes: ["m"] },
         ],
      };
      expect(architectureViews([rows])[0].component_inspector).toBeUndefined();
      expect(architectureViews([rows])[0].capabilities.component_inspector).toBe(false);
   });
   it("architecture_flow rows still require interfaces and never read scales_with", () => {
      const row = { node_id: "alpha", responsibility: "x", scales_with: ["ignored"], failure_modes: ["m"], interfaces: ["i"], linked_decision_ids: [] };
      const payload = { ...SERVED_R3, component_inspector: [row] };
      const [view] = architectureViews([payload]);
      expect(view.component_inspector![0].interfaces).toEqual(["i"]);
      expect(view.component_inspector![0].scales_with).toBeUndefined();
   });
   it("accepts recovery scenarios and per-step authored state_labels of at most three words", () => {
      const withRecovery = {
         ...CONCEPT_FLOW,
         scenarios: [
            {
               scenario_id: "drill",
               kind: "failure_drill",
               title: "The loop jams",
               purpose: "Show the failure.",
               failure_or_recovery: "The loop jams solid.",
               steps: [
                  {
                     step_id: "jam",
                     title: "The loop jams",
                     explanation: "Everything jams.",
                     active_node_ids: ["server"],
                     active_edge_ids: [],
                     focus_node_ids: ["server"],
                     node_states: { server: "overloaded" },
                     state_labels: { server: "jammed solid" },
                  },
               ],
            },
            {
               scenario_id: "rec",
               kind: "recovery",
               title: "Recovery: the loop clears",
               purpose: "Show the recovery.",
               steps: [{ step_id: "clear", title: "It clears", explanation: "The jam clears.", active_node_ids: ["server"], active_edge_ids: [], focus_node_ids: ["server"] }],
            },
         ],
         text_equivalent: [
            { scenario_id: "drill", step_id: "jam", title: "The loop jams", body: "Everything jams." },
            { scenario_id: "rec", step_id: "clear", title: "It clears", body: "The jam clears." },
         ],
      };
      const [view] = architectureViews([withRecovery]);
      expect(view.scenarios).toHaveLength(2);
      expect(view.scenarios![1].kind).toBe("recovery");
      expect(view.scenarios![0].steps[0].state_labels).toEqual({ server: "jammed solid" });
   });
   it("drops a concept_flow step whose non-normal state lacks an authored label (§6.1)", () => {
      // FE-3L failure labels are authored text: every node whose step state is not normal carries a
      // state_labels entry of at most three words. A step missing one is malformed transport — the
      // fixed vocabulary is the architecture_flow design and must not substitute for authored words.
      const payload = {
         ...CONCEPT_FLOW,
         scenarios: [
            {
               scenario_id: "s1",
               kind: "failure_drill",
               title: "t",
               purpose: "p",
               failure_or_recovery: "The server jams.",
               steps: [
                  {
                     step_id: "st",
                     title: "t",
                     explanation: "e",
                     active_node_ids: ["server"],
                     active_edge_ids: [],
                     focus_node_ids: ["server"],
                     node_states: { server: "overloaded" },
                  },
               ],
            },
         ],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }],
      };
      expect(architectureViews([payload])[0].capabilities.walkthrough).toBe(false);
   });
   it("drops a recovery scenario whose only preceding drill does not survive narrowing (§6.1)", () => {
      // The recovery answers a drill the reader can actually render: a drill that drops out of the narrowing
      // (here: an empty canonical step explanation) leaves the recovery nothing to follow, so it drops too —
      // the drill's mere presence in the raw payload is not enough.
      const brokenDrill = {
         scenario_id: "drill",
         kind: "failure_drill",
         title: "The loop jams",
         purpose: "p",
         failure_or_recovery: "The loop jams solid.",
         steps: [{ step_id: "jam", title: "t", explanation: "  ", active_node_ids: ["client"], active_edge_ids: [], focus_node_ids: ["client"] }],
      };
      const rec = {
         scenario_id: "rec",
         kind: "recovery",
         title: "Recovery: the loop clears",
         purpose: "p",
         steps: [{ step_id: "clear", title: "t", explanation: "e", active_node_ids: ["client"], active_edge_ids: [], focus_node_ids: ["client"] }],
      };
      const text = [
         { scenario_id: "drill", step_id: "jam", title: "t", body: "b" },
         { scenario_id: "rec", step_id: "clear", title: "t", body: "b" },
      ];
      const payload = { ...CONCEPT_FLOW, scenarios: [brokenDrill, rec], text_equivalent: text };
      expect(architectureViews([payload])[0].scenarios?.some((sc) => sc.kind === "recovery")).toBeFalsy();
      // control: a surviving drill before it keeps the recovery renderable.
      const goodDrill = { ...brokenDrill, steps: [{ ...brokenDrill.steps[0], explanation: "e" }] };
      const control = { ...CONCEPT_FLOW, scenarios: [goodDrill, rec], text_equivalent: text };
      expect(architectureViews([control])[0].scenarios?.some((sc) => sc.kind === "recovery")).toBe(true);
   });
   it("never accepts a recovery scenario in architecture_flow, where §8 allows the kind only for concept_flow", () => {
      // architecture_flow scenarios are normal_flow or failure_drill only; a recovery kind there is malformed
      // transport and drops rather than render under a concept-only contract shape.
      // The scenario shapes are otherwise valid for each kind's own graph, so only the kind gate can drop them.
      const drillOn = (node: string) => ({
         scenario_id: "drill",
         kind: "failure_drill",
         title: "The boundary fails",
         purpose: "p",
         failure_or_recovery: "The boundary fails.",
         steps: [{ step_id: "jam", title: "t", explanation: "e", active_node_ids: [node], active_edge_ids: [], focus_node_ids: [node] }],
      });
      const recOn = (node: string) => ({
         scenario_id: "rec",
         kind: "recovery",
         title: "Recovery: the boundary restores",
         purpose: "p",
         steps: [{ step_id: "clear", title: "t", explanation: "e", active_node_ids: [node], active_edge_ids: [], focus_node_ids: [node] }],
      });
      const text = [
         { scenario_id: "drill", step_id: "jam", title: "t", body: "b" },
         { scenario_id: "rec", step_id: "clear", title: "t", body: "b" },
      ];
      const arch = { ...SERVED_R3, scenarios: [drillOn("beta"), recOn("beta")], text_equivalent: text };
      const archView = architectureViews([arch])[0];
      expect(archView.scenarios?.some((sc) => sc.kind === "recovery")).toBeFalsy();
      // the valid drill still renders in architecture_flow — only the concept-only kind drops.
      expect(archView.scenarios?.some((sc) => sc.kind === "failure_drill")).toBe(true);
      // and the concept_flow positive control keeps accepting it.
      const concept = { ...CONCEPT_FLOW, scenarios: [drillOn("client"), recOn("client")], text_equivalent: text };
      expect(architectureViews([concept])[0].scenarios?.some((sc) => sc.kind === "recovery")).toBe(true);
   });
   it("drops a recovery scenario not titled Recovery: or not following a drill (§6.1)", () => {
      const drill = {
         scenario_id: "drill",
         kind: "failure_drill",
         title: "The loop jams",
         purpose: "p",
         failure_or_recovery: "The loop jams solid.",
         steps: [{ step_id: "jam", title: "t", explanation: "e", active_node_ids: ["server"], active_edge_ids: [], focus_node_ids: ["server"] }],
      };
      const rec = (title: string) => ({
         scenario_id: "rec",
         kind: "recovery",
         title,
         purpose: "p",
         steps: [{ step_id: "clear", title: "t", explanation: "e", active_node_ids: ["server"], active_edge_ids: [], focus_node_ids: ["server"] }],
      });
      const text = [
         { scenario_id: "drill", step_id: "jam", title: "t", body: "b" },
         { scenario_id: "rec", step_id: "clear", title: "t", body: "b" },
      ];
      const badTitle = { ...CONCEPT_FLOW, scenarios: [drill, rec("The loop clears")], text_equivalent: text };
      expect(architectureViews([badTitle])[0].scenarios?.some((sc) => sc.kind === "recovery")).toBeFalsy();
      const noDrill = { ...CONCEPT_FLOW, scenarios: [rec("Recovery: the loop clears")], text_equivalent: [{ scenario_id: "rec", step_id: "clear", title: "t", body: "b" }] };
      expect(architectureViews([noDrill])[0].scenarios).toBeUndefined();
      const good = { ...CONCEPT_FLOW, scenarios: [drill, rec("Recovery: the loop clears")], text_equivalent: text };
      expect(architectureViews([good])[0].scenarios).toHaveLength(2);
   });
   it("drops authored labels beyond three words or naming unknown nodes", () => {
      const payload = {
         ...CONCEPT_FLOW,
         scenarios: [
            {
               scenario_id: "s1",
               kind: "normal_flow",
               title: "t",
               purpose: "p",
               steps: [
                  {
                     step_id: "st",
                     title: "t",
                     explanation: "e",
                     active_node_ids: ["server"],
                     active_edge_ids: [],
                     focus_node_ids: ["server"],
                     state_labels: { server: "this label is far too long", ghost: "boo" },
                  },
               ],
            },
         ],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }],
      };
      expect(architectureViews([payload])[0].scenarios?.[0].steps[0].state_labels).toBeUndefined();
   });
});

describe("contract-exact narrowing (D4 review cues)", () => {
   const flow = (overrides: Record<string, unknown>) => ({ ...CONCEPT_FLOW, ...overrides });
   const step = (overrides: Record<string, unknown>) => ({
      step_id: "st", title: "t", explanation: "e",
      active_node_ids: ["server"], active_edge_ids: [], focus_node_ids: ["server"], ...overrides,
   });
   it("force-disables every architecture-only block for concept_flow (§6.1 absence list)", () => {
      // requirement_map, section_focus, decisions, depth_notes and section_checks are absent from concept_flow
      // (contract v0 §6.1); a served payload carrying them is malformed transport and must never turn on chrome.
      const payload = flow({
         requirement_map: [{ requirement_id: "FR-1", component_ids: ["server"], trace_note: "t" }],
         section_focus: { high_level_design: { component_ids: ["server"], caption: "c" } },
         decisions: [{ decision_id: "d1", title: "t", component_ids: ["server"], section_key: "high_level_design" }],
         depth_notes: [{ note_id: "n1", section_key: "high_level_design", level: "intermediate_adds", text: "x" }],
         section_checks: [{ check_id: "c1" }],
      });
      const [view] = architectureViews([payload]);
      expect(view.requirement_map).toBeUndefined();
      expect(view.section_focus).toBeUndefined();
      expect(view.decisions).toBeUndefined();
      expect(view.capabilities.requirement_highlighting).toBe(false);
      expect(view.capabilities.decision_pins).toBe(false);
      expect(view.capabilities.depth_notes).toBe(false);
   });
   it("architecture_flow still narrows the same blocks", () => {
      const payload = { ...SERVED_R3,
         requirement_map: [{ requirement_id: "FR-1", component_ids: ["alpha"], trace_note: "t" }],
         decisions: [{ decision_id: "d1", title: "t", component_ids: ["alpha"], section_key: "high_level_design" }],
      };
      const [view] = architectureViews([payload]);
      expect(view.requirement_map).toHaveLength(1);
      expect(view.decisions).toHaveLength(1);
   });
   it("drops a concept_flow inspector that does not cover every graph node exactly once (§6.1)", () => {
      // When present, the concept_flow inspector has exactly one row per graph node — a partial or
      // duplicated inspector is malformed transport, not a narrower inspector.
      const partial = flow({ component_inspector: [{ node_id: "server", responsibility: "r", scales_with: ["s"], failure_modes: ["f"] }] });
      expect(architectureViews([partial])[0].component_inspector).toBeUndefined();
      expect(architectureViews([partial])[0].capabilities.component_inspector).toBe(false);
   });
   it("force-disables comparisons for concept_flow (out of this slice; concept comparisons carry no decision)", () => {
      // §6.1 comparisons have no decision and a different shape; the architecture-shaped narrowing must not
      // activate comparison chrome for a concept flow. Lesson comparisons are a scoped follow-up.
      const payload = flow({ comparisons: [{ comparison_id: "c1", decision_id: "d1", chosen: "a", alternative: "b", serves: "s", costs: "c", better_when: "w" }] });
      const [view] = architectureViews([payload]);
      expect(view.comparisons).toBeUndefined();
      expect(view.capabilities.comparisons).toBe(false);
   });
   it("rejects concept/stage node kinds in architecture_flow and unknown kinds everywhere", () => {
      const conceptNode = { node_id: "gamma", label: "g", lane_id: "lane-a", kind: "concept" };
      const arch = { ...SERVED_R3, scene: { ...SERVED_R3.scene, nodes: [...SERVED_R3.scene.nodes, conceptNode] } };
      expect(architectureViews([arch])[0].scene).toBeUndefined();
      const unknownNode = { node_id: "gamma", label: "g", lane_id: "lane-a", kind: "whatever" };
      const conceptBad = flow({ scene: { ...CONCEPT_FLOW.scene, nodes: [...CONCEPT_FLOW.scene.nodes, unknownNode] } });
      expect(architectureViews([conceptBad])[0].scene).toBeUndefined();
      expect(architectureViews([conceptBad])[0].capabilities.static_diagram).toBe(false);
   });
   it("accepts concept/stage node kinds in concept_flow", () => {
      const stageNode = { node_id: "gamma", label: "g", lane_id: "lane-a", kind: "stage" };
      const good = flow({ scene: { ...CONCEPT_FLOW.scene, nodes: [...CONCEPT_FLOW.scene.nodes, stageNode] } });
      expect(architectureViews([good])[0]).not.toBeNull();
   });
   it("drops an architecture_flow scene naming a non-graph layout", () => {
      const lanesScene = { ...SERVED_R3, scene: { ...SERVED_R3.scene, layout: "lanes" } };
      expect(architectureViews([lanesScene])[0].scene).toBeUndefined();
   });
   it("derives keep_in_view false for concept_flow regardless of inspector rows", () => {
      const payload = flow({ component_inspector: [{ node_id: "server", responsibility: "r", scales_with: ["s"], failure_modes: ["f"] }] });
      expect(architectureViews([payload])[0].capabilities.keep_in_view).toBe(false);
   });
   it("drops a step whose focus nodes are not a subset of its active nodes", () => {
      const payload = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({ focus_node_ids: ["client"] })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([payload])[0].capabilities.walkthrough).toBe(false);
   });
   it("drops a failure drill without exactly one failure_or_recovery field, and a normal flow that carries one", () => {
      const drillless = flow({ scenarios: [{ scenario_id: "s1", kind: "failure_drill", title: "t", purpose: "p", steps: [step({})] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([drillless])[0].capabilities.walkthrough).toBe(false);
      const stray = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", failure_or_recovery: "stray", steps: [step({})] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([stray])[0].capabilities.walkthrough).toBe(false);
   });
   it("drops scenarios when text_equivalent is missing or not one-to-one in order", () => {
      const noText = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] }] });
      expect(architectureViews([noText])[0].capabilities.walkthrough).toBe(false);
      const wrongOrder = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({}), step({ step_id: "st2" })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st2", title: "t", body: "b" }, { scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([wrongOrder])[0].capabilities.walkthrough).toBe(false);
      const exact = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({}), step({ step_id: "st2" })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }, { scenario_id: "s1", step_id: "st2", title: "t", body: "b" }] });
      expect(architectureViews([exact])[0].capabilities.walkthrough).toBe(true);
      // §8: a text row whose title differs from its matching step title is a mismatched row, and the
      // backend validator rejects it — the same malformed transport must not render narrowed here.
      const retitled = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "different", body: "b" }] });
      expect(architectureViews([retitled])[0].capabilities.walkthrough).toBe(false);
   });
   it("drops a scenario whose id duplicates an earlier one, keeping the first (§8 unique identity)", () => {
      // The duplicate collides on the identity the narrowing relies on; the first occurrence survives and,
      // with rows exactly covering the surviving steps, still renders — isolating the drop itself.
      const dup = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s1", kind: "normal_flow", title: "t2", purpose: "p2", steps: [step({ step_id: "st2" })] },
         ],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([dup])[0].capabilities.walkthrough).toBe(true);
      expect(architectureViews([dup])[0].scenarios).toHaveLength(1);
   });
   it("drops a scenario carrying a step id already used in another scenario (§8 unique across the artifact)", () => {
      const dupStep = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s2", kind: "normal_flow", title: "t2", purpose: "p2", steps: [step({})] },
         ],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([dupStep])[0].scenarios).toHaveLength(1);
      expect(architectureViews([dupStep])[0].capabilities.walkthrough).toBe(true);
   });
   it("drops steps with empty or whitespace title or explanation, failing the scenario (§8 non-empty canonical rows)", () => {
      const emptyTitle = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({ title: "  " })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([emptyTitle])[0].capabilities.walkthrough).toBe(false);
      const emptyExplanation = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({ explanation: "" })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([emptyExplanation])[0].capabilities.walkthrough).toBe(false);
   });
   it("falls back statically when a text row title or body is empty (§8 non-empty canonical text)", () => {
      const emptyBody = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "  " }] });
      expect(architectureViews([emptyBody])[0].capabilities.walkthrough).toBe(false);
      const emptyRowTitle = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "", body: "b" }] });
      expect(architectureViews([emptyRowTitle])[0].capabilities.walkthrough).toBe(false);
   });
   it("drops a concept_flow scenario rendering a non-normal state without authored label support in this slice (§6.1)", () => {
      // This slice cannot render the authored state_labels the contract requires for non-normal concept
      // states, so the contract-safe fallback drops the scenario rather than render abnormal state bare.
      const nonNormal = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({ node_states: { server: "unavailable" } })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([nonNormal])[0].capabilities.walkthrough).toBe(false);
      // normal states carry no authored-label requirement and still render.
      const normalStates = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({ node_states: { server: "normal" } })] }],
         text_equivalent: [{ scenario_id: "s1", step_id: "st", title: "t", body: "b" }] });
      expect(architectureViews([normalStates])[0].capabilities.walkthrough).toBe(true);
      // architecture_flow renders its fixed state vocabulary, so non-normal states are unaffected there.
      expect(architectureViews([SERVED_R3])[0].capabilities.walkthrough).toBe(true);
   });
   it("keeps renderable sibling scenarios when one scenario drops, pairing rows against the survivors", () => {
      // A valid concept artifact whose drill carries authored labels (which this slice cannot yet render)
      // loses only the drill: the renderable normal flow keeps its walkthrough, with exactness enforced on
      // what survives rather than cascading to static fallback.
      const siblings = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s2", kind: "failure_drill", title: "t2", purpose: "p2", failure_or_recovery: "the boundary fails",
              steps: [step({ step_id: "st2", node_states: { server: "unavailable" } })] },
         ],
         text_equivalent: [
            { scenario_id: "s1", step_id: "st", title: "t", body: "b" },
            { scenario_id: "s2", step_id: "st2", title: "t", body: "b2" },
         ] });
      const view = architectureViews([siblings])[0];
      expect(view.capabilities.walkthrough).toBe(true);
      expect(view.scenarios).toHaveLength(1);
      expect(view.scenarios?.[0].scenario_id).toBe("s1");
      expect(view.text_equivalent).toHaveLength(1);
      // and exactness still bites for the survivors: a mismatched survivor row falls back statically.
      const mismatched = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s2", kind: "failure_drill", title: "t2", purpose: "p2", failure_or_recovery: "the boundary fails",
              steps: [step({ step_id: "st2", node_states: { server: "unavailable" } })] },
         ],
         text_equivalent: [
            { scenario_id: "s1", step_id: "st", title: "wrong", body: "b" },
            { scenario_id: "s2", step_id: "st2", title: "t", body: "b2" },
         ] });
      expect(architectureViews([mismatched])[0].capabilities.walkthrough).toBe(false);
      // in this slice the drill carrying authored labels renders: both siblings survive.
      const labeled = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s2", kind: "failure_drill", title: "t2", purpose: "p2", failure_or_recovery: "the boundary fails",
              steps: [step({ step_id: "st2", node_states: { server: "unavailable" }, state_labels: { server: "is down" } })] },
         ],
         text_equivalent: [
            { scenario_id: "s1", step_id: "st", title: "t", body: "b" },
            { scenario_id: "s2", step_id: "st2", title: "t", body: "b2" },
         ] });
      expect(architectureViews([labeled])[0].scenarios).toHaveLength(2);
   });
   it("falls back statically when a text row names a scenario or step the artifact never serves (§8 artifact exactness)", () => {
      // A row pairing with nothing in the artifact breaks one-to-one at the artifact level: backend validation
      // rejects such an artifact, so the narrowing must not silently drop the row and render. Rows pairing with
      // served-but-dropped scenarios stay valid pairings — the survivor case above still renders.
      const extraRow = flow({ scenarios: [
            { scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] },
            { scenario_id: "s2", kind: "failure_drill", title: "t2", purpose: "p2", failure_or_recovery: "the boundary fails",
              steps: [step({ step_id: "st2", node_states: { server: "unavailable" }, state_labels: { server: "is down" } })] },
         ],
         text_equivalent: [
            { scenario_id: "s1", step_id: "st", title: "t", body: "b" },
            { scenario_id: "s2", step_id: "st2", title: "t", body: "b2" },
            { scenario_id: "s1", step_id: "st-ghost", title: "t", body: "ghost" },
         ] });
      expect(architectureViews([extraRow])[0].capabilities.walkthrough).toBe(false);
      const ghostScenario = flow({ scenarios: [{ scenario_id: "s1", kind: "normal_flow", title: "t", purpose: "p", steps: [step({})] }],
         text_equivalent: [
            { scenario_id: "s1", step_id: "st", title: "t", body: "b" },
            { scenario_id: "s-ghost", step_id: "st", title: "t", body: "ghost" },
         ] });
      expect(architectureViews([ghostScenario])[0].capabilities.walkthrough).toBe(false);
   });
});

describe("chapterSegments id assignment", () => {
   it("consumes one server heading per chapter even when a chapter authors its own id", () => {
      const text = ["## First {#custom-first}", "alpha", "## Second", "beta", "## Third", "gamma"].join("\n");
      const segments = chapterSegments(text, ["custom-first", "server-second", "server-third"]);
      expect(segments.map((segment) => segment.id)).toEqual([null, "custom-first", "server-second", "server-third"]);
   });
});

describe("spliceFigures edge shapes", () => {
   it("closes a mermaid fence on a longer close, as CommonMark allows", () => {
      const text = ["```mermaid", "graph TD", "````", "", "after prose", "", "```", "code", "```"].join("\n");
      const pieces = spliceFigures(text, [{ kind: "mermaid", ordinal: 0 }]);
      expect(pieces.some((piece) => piece.type === "figure")).toBe(true);
      const after = pieces.map((piece) => (piece.type === "markdown" ? piece.text : "")).join("\n");
      expect(after).toContain("after prose");
      expect(after).toContain("code");
   });
   it("counts tables whose rows omit outer pipes, as GFM allows", () => {
      const text = ["header | other", "--- | ---", "a | b", "", "rest"].join("\n");
      const pieces = spliceFigures(text, [{ kind: "table", ordinal: 0 }]);
      expect(pieces.some((piece) => piece.type === "figure")).toBe(true);
      const after = pieces.map((piece) => (piece.type === "markdown" ? piece.text : "")).join("\n");
      expect(after).not.toContain("a | b");
      expect(after).toContain("rest");
   });
});

describe("spliceFigures table row extent", () => {
   it("does not swallow a heading containing a pipe into the table body", () => {
      const text = ["| h | o |", "| --- | --- |", "| a | b |", "### Details | more", "", "rest"].join("\n");
      const pieces = spliceFigures(text, [{ kind: "table", ordinal: 0 }]);
      const after = pieces.map((piece) => (piece.type === "markdown" ? piece.text : "")).join("\n");
      expect(after).toContain("### Details | more");
   });
   it("keeps rows whose first cell starts with a hash, which is not a heading", () => {
      // `#123 | Open` is a table row in GFM, not an ATX heading (a heading needs space or end after the marks).
      const text = ["#123 | Open", "--- | ---", "#456 | Closed", "", "rest"].join("\n");
      const pieces = spliceFigures(text, [{ kind: "table", ordinal: 0 }]);
      expect(pieces.some((piece) => piece.type === "figure")).toBe(true);
      const after = pieces.map((piece) => (piece.type === "markdown" ? piece.text : "")).join("\n");
      expect(after).not.toContain("#456");
   });
});

describe("chapterSegments callout headings", () => {
   it("consumes a server heading for a level-two line inside a directive without making it a chapter", () => {
      // The backend's rule counts every non-fence heading line, directives included; the rendered headings
      // inside callouts are real document headings, just not chapters.
      const text = [
         "## Chapter one {#chapter-one}",
         "intro",
         "::: callout",
         "## Inside the callout",
         ":::",
         "## Next chapter",
         "rest",
      ].join("\n");
      const segments = chapterSegments(text, ["chapter-one", "inside-the-callout", "server-next"]);
      expect(segments.map((segment) => segment.id)).toEqual([null, "chapter-one", "server-next"]);
   });
});

describe("chapterSegments", () => {
   it("splits on top-level ## headings and keeps the preamble", () => {
      const segments = chapterSegments(LESSON_BODY);
      expect(segments).toHaveLength(3);
      expect(segments[0].id).toBeNull();
      expect(segments[1].id).toBe("the-loop");
      expect(segments[2].id).toBe("another");
   });
   it("assigns server-derived ids in document order when the source has no authored id", () => {
      const body = LESSON_BODY.replace(" {#the-loop}", "");
      const segments = chapterSegments(body, ["the-loop", "another"]);
      expect(segments[1].id).toBe("the-loop");
      expect(segments[2].id).toBe("another");
   });
   it("ignores ## lines inside code fences and ::: directives", () => {
      const body = ["## Real {#real}", "", "```", "## not a heading", "```", "", "::: callout kind=note", "## not either", ":::", "", "text"].join("\n");
      const segments = chapterSegments(body);
      expect(segments).toHaveLength(2);
      expect(segments[1].lines.join("\n")).toContain("## not a heading");
      expect(segments[1].lines.join("\n")).toContain("## not either");
   });
});

describe("spliceFigures", () => {
   it("replaces exactly the ordinal mermaid fence, before and after intact", () => {
      const pieces = spliceFigures(LESSON_BODY, [{ kind: "mermaid", ordinal: 0 }]);
      const figures = pieces.filter((piece) => piece.type === "figure");
      expect(figures).toHaveLength(1);
      const markdown = pieces.filter((piece) => piece.type === "markdown").map((piece) => (piece as { text: string }).text);
      expect(markdown.join("")).not.toContain("graph LR");
      expect(markdown.join("\n")).toContain("Words about the loop.");
      expect(markdown.join("\n")).toContain("More words.");
   });
   it("honours the ordinal: the second fence, not the first", () => {
      const body = LESSON_BODY.replace("More words.", "```mermaid\ngraph TD\n  C-->D\n```\n\nMore words.");
      const pieces = spliceFigures(body, [{ kind: "mermaid", ordinal: 1 }]);
      const markdown = pieces.filter((piece) => piece.type === "markdown").map((piece) => (piece as { text: string }).text).join("\n");
      expect(markdown).toContain("graph LR");
      expect(markdown).not.toContain("graph TD");
   });
   it("replaces exactly the ordinal table", () => {
      const pieces = spliceFigures(LESSON_BODY, [{ kind: "table", ordinal: 0 }]);
      const markdown = pieces.filter((piece) => piece.type === "markdown").map((piece) => (piece as { text: string }).text).join("\n");
      expect(markdown).not.toContain("| a      | 1     |");
      expect(markdown).toContain("Closing.");
   });
   it("an anchor that resolves to nothing emits no figure piece — the static stays", () => {
      const pieces = spliceFigures(LESSON_BODY, [{ kind: "mermaid", ordinal: 5 }]);
      expect(pieces.filter((piece) => piece.type === "figure")).toHaveLength(0);
      expect(pieces.map((piece) => (piece.type === "markdown" ? piece.text : "")).join("\n")).toContain("graph LR");
   });
   it("two figures in one section keep their document positions without index drift", () => {
      const body = LESSON_BODY.replace("More words.", "```mermaid\ngraph TD\n  C-->D\n```\n\nMore words.");
      const pieces = spliceFigures(body, [
         { kind: "mermaid", ordinal: 0 },
         { kind: "mermaid", ordinal: 1 },
      ]);
      expect(pieces.filter((piece) => piece.type === "figure")).toHaveLength(2);
      const markdown = pieces.filter((piece) => piece.type === "markdown").map((piece) => (piece as { text: string }).text).join("\n");
      expect(markdown).not.toContain("graph");
      expect(markdown).toContain("Words about the loop.");
   });
   it("never counts fences inside code blocks", () => {
      const body = ["## S {#s}", "", "````", "```mermaid", "graph LR", "```", "````", "", "```mermaid", "graph TD", "```"].join("\n");
      const pieces = spliceFigures(body, [{ kind: "mermaid", ordinal: 0 }]);
      const markdown = pieces.filter((piece) => piece.type === "markdown").map((piece) => (piece as { text: string }).text).join("\n");
      expect(markdown).toContain("graph LR");
      expect(markdown).not.toContain("graph TD");
   });
});
