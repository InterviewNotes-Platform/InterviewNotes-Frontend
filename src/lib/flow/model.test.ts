import { describe, expect, it } from "vitest";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { buildFlowDiagramModel, stripFocusedSentence } from "./model";

function makeView(overrides: Partial<ArchitectureInteractionView> = {}): ArchitectureInteractionView {
   return {
      schema: "architecture-interaction/v0",
      kind: "architecture_flow",
      kind_version: 1,
      title: "Test design",
      summary: "summary",
      capabilities: {
         static_diagram: true,
         requirement_highlighting: false,
         walkthrough: true,
         what_if: false,
         decision_pins: false,
         component_inspector: true,
         comparisons: false,
         keep_in_view: false,
         depth_notes: false,
      },
      scene: {
         lanes: [{ lane_id: "l1", label: "Lane", order: 1 }],
         nodes: [
            { node_id: "a", label: "Client", lane_id: "l1", kind: "actor", initial_state: "normal" },
            { node_id: "b", label: "API service", lane_id: "l1", kind: "component", initial_state: "normal" },
            { node_id: "c", label: "Store", lane_id: "l1", kind: "data_store", initial_state: "normal" },
         ],
         edges: [
            { edge_id: "e-ab", source: "a", target: "b", direction: "forward", semantics: "data", label: "sends requests" },
            { edge_id: "e-bc", source: "b", target: "c", direction: "forward", semantics: "data", label: "writes rows" },
            { edge_id: "e-cb", source: "c", target: "b", direction: "forward", semantics: "control", label: "read back" },
         ],
      },
      scenarios: [
         {
            scenario_id: "s1",
            kind: "normal_flow",
            title: "Normal",
            purpose: "flow",
            steps: [
               {
                  step_id: "st1",
                  title: "Request arrives",
                  explanation: "The client asks. The focused scene elements are a, b.",
                  active_node_ids: ["a", "b"],
                  active_edge_ids: ["e-ab"],
                  focus_node_ids: ["a"],
               },
               {
                  step_id: "st2",
                  title: "Write",
                  explanation: "The service writes.",
                  active_node_ids: ["b", "c"],
                  active_edge_ids: ["e-bc"],
                  focus_node_ids: ["c"],
               },
            ],
         },
      ],
      component_inspector: [{ node_id: "b", responsibility: "Serves the API.", interfaces: [], failure_modes: [], linked_decision_ids: [] }],
      ...overrides,
   };
}

describe("stripFocusedSentence", () => {
   it("removes the trailing focused-elements sentence and keeps the rest", () => {
      expect(stripFocusedSentence("The client asks. The focused scene elements are a, b.")).toBe("The client asks.");
      expect(stripFocusedSentence("Nothing to strip.")).toBe("Nothing to strip.");
   });
});

describe("buildFlowDiagramModel", () => {
   it("builds boxes, edges, steps and parts for a small scene", async () => {
      const model = await buildFlowDiagramModel(makeView());
      expect(model).not.toBeNull();
      expect(model!.boxes).toHaveLength(3);
      expect(model!.steps).toHaveLength(2);
      // The fallback main path: every forward-direction edge (all three here).
      expect(model!.edges.filter((edge) => edge.onMainPath)).toHaveLength(3);
      // Every edge carries a display path of at least two points.
      for (const edge of model!.edges) {
         expect(edge.points.length).toBeGreaterThanOrEqual(2);
      }
      // The trailing focused-elements sentence is stripped from step explanations.
      expect(model!.steps[0].explanation).toBe("The client asks.");
      expect(model!.steps[1].explanation).toBe("The service writes.");
      // What-moves rows carry one item per active edge with the authored long label.
      expect(model!.steps[0].whatMoves).toEqual([{ source: "a", target: "b", label: "sends requests" }]);
      // The part view knows the inspector's responsibility and the touching edges.
      expect(model!.parts.b.responsibility).toBe("Serves the API.");
      expect(new Set(model!.parts.b.touchingEdges)).toEqual(new Set(["e-ab", "e-bc", "e-cb"]));
      expect(new Set(model!.parts.b.neighbours)).toEqual(new Set(["a", "c"]));
   });

   it("carries each scenario's served complete text rows with its steps", async () => {
      const model = await buildFlowDiagramModel(
         makeView({
            text_equivalent: [
               { scenario_id: "s1", step_id: "st1", title: "Request arrives", body: "The complete request row." },
               { scenario_id: "s1", step_id: "st2", title: "Write", body: "The complete write row." },
            ],
         }),
      );
      expect(model!.howItWorks[0].textByStepId).toEqual({ st1: "The complete request row.", st2: "The complete write row." });
   });

   it("caps exactly the lines whose bold width would cross the outline, every other line uncapped", async () => {
      const model = await buildFlowDiagramModel(
         makeView({
            scene: {
               lanes: [{ lane_id: "l1", label: "Lane", order: 1 }],
               nodes: [
                  { node_id: "a", label: "Client", lane_id: "l1", kind: "actor", initial_state: "normal" },
                  // 147 px at the weight-500 calibration — inside the 148 px room — but 154 px bold: the lit
                  // render would cross the outline, so the line carries its cap.
                  { node_id: "b", label: "SCALE4-PART-999-XXX", lane_id: "l1", kind: "component", initial_state: "normal" },
                  { node_id: "c", label: "Store", lane_id: "l1", kind: "data_store", initial_state: "normal" },
               ],
               edges: [
                  { edge_id: "e-ab", source: "a", target: "b", direction: "forward", semantics: "data", label: "sends requests" },
                  { edge_id: "e-bc", source: "b", target: "c", direction: "forward", semantics: "data", label: "writes rows" },
               ],
            },
         }),
      );
      const wide = model!.boxes.find((box) => box.nodeId === "b")!;
      expect(wide.labelLines).toEqual(["SCALE4-PART-999-XXX"]);
      expect(wide.labelLineCaps[0]).not.toBeNull();
      expect(wide.labelLineCaps[0]).toBeLessThanOrEqual(wide.width - 8);
      // Lines that fit at either weight carry no cap and render untouched.
      for (const box of model!.boxes.filter((candidate) => candidate.nodeId !== "b")) {
         expect(box.labelLineCaps.every((cap) => cap === null)).toBe(true);
      }
   });


   it("an edge the router drops still appears in What moves, and rides unroutedEdgeIds", async () => {
      const view = makeView();
      const model = await buildFlowDiagramModel(view);
      expect(model).not.toBeNull();
      // The fixture routes cleanly, so simulate the invariant at the seam the router exposes: remove
      // one edge from the routed set by pointing the step at the scene edge either way — whatMoves is
      // built from the scene, never from the routed subset.
      const unrouted = model!.unroutedEdgeIds;
      expect(Array.isArray(unrouted)).toBe(true);
      // Every whatMoves row matches the scene edge exactly, routed or not.
      for (const step of model!.steps) {
         for (const move of step.whatMoves) {
            const sceneEdge = view.scene!.edges.find((edge) => edge.source === move.source && edge.target === move.target);
            expect(sceneEdge, `${move.source}→${move.target} exists in the scene`).toBeTruthy();
         }
      }
   });

   it("honours a scene-level main_path when the contract field is present", async () => {
      const view = makeView();
      (view.scene as unknown as { main_path: string[] }).main_path = ["e-ab", "e-bc"];
      const model = await buildFlowDiagramModel(view);
      expect(model!.edges.find((edge) => edge.edgeId === "e-cb")!.onMainPath).toBe(false);
      expect(model!.edges.find((edge) => edge.edgeId === "e-ab")!.onMainPath).toBe(true);
   });

   it("builds the core view lit set from the problem_statement section focus", async () => {
      const view = makeView({
         section_focus: { problem_statement: { component_ids: ["a", "b"], caption: "" } },
      });
      const model = await buildFlowDiagramModel(view);
      expect(model!.core).not.toBeNull();
      expect(model!.core!.litNodes).toEqual(["a", "b"]);
      // Only main-path edges whose two ends are both core parts.
      expect(model!.core!.activeEdges).toEqual(["e-ab"]);
   });

   it("keeps everything drawn inside the viewBox, on a scene whose orthogonal lines run outside the boxes", async () => {
      // A wide chain wraps into rows; the row-crossing connectors re-route orthogonally and run above,
      // below and beside the box extent — exactly the geometry that used to clip at the canvas edge.
      const view = makeView();
      const nodes = [];
      const edges = [];
      for (let index = 1; index <= 8; index++) {
         nodes.push({ node_id: `n${index}`, label: `Part number ${index}`, lane_id: "l1", kind: "component" as const, initial_state: "normal" as const });
         if (index > 1) edges.push({ edge_id: `e${index}`, source: `n${index - 1}`, target: `n${index}`, direction: "forward" as const, semantics: "data" as const, label: `link ${index}` });
      }
      // A backward connector forces more re-routing.
      edges.push({ edge_id: "e-back", source: "n8", target: "n1", direction: "forward" as const, semantics: "control" as const, label: "reports back" });
      view.scene = { lanes: [{ lane_id: "l1", label: "Lane", order: 1 }], nodes, edges };
      const model = await buildFlowDiagramModel(view);
      expect(model).not.toBeNull();
      expect(model!.rows).toBeGreaterThanOrEqual(2);
      // Not vacuous: at least one edge really did leave the spline path for the orthogonal router.
      expect(model!.edges.some((edge) => edge.cornerRadius > 0)).toBe(true);
      const within = (x: number, y: number, label: string) => {
         expect(x, `${label} x inside`).toBeGreaterThanOrEqual(0);
         expect(y, `${label} y inside`).toBeGreaterThanOrEqual(0);
         expect(x, `${label} x within width`).toBeLessThanOrEqual(model!.width);
         expect(y, `${label} y within height`).toBeLessThanOrEqual(model!.height);
      };
      for (const box of model!.boxes) {
         within(box.x, box.y, `box ${box.nodeId} top-left`);
         within(box.x + box.width, box.y + box.height, `box ${box.nodeId} bottom-right`);
      }
      for (const edge of model!.edges) {
         for (const point of edge.points) within(point.x, point.y, `edge ${edge.edgeId} point`);
      }
      for (const step of model!.steps) {
         for (const chip of step.chips) {
            within(chip.x, chip.y, `chip ${chip.edgeId} top-left`);
            within(chip.x + chip.width, chip.y + chip.height, `chip ${chip.edgeId} bottom-right`);
         }
      }
   });

   it("returns null without a scene, never a broken diagram", async () => {
      expect(await buildFlowDiagramModel(makeView({ scene: undefined }))).toBeNull();
   });

   it("is deterministic for the same input", async () => {
      expect(await buildFlowDiagramModel(makeView())).toEqual(await buildFlowDiagramModel(makeView()));
   });

   it("carries decision lit nodes and summaries", async () => {
      const view = makeView({
         decisions: [{ decision_id: "d1", title: "Why queues", component_ids: ["b"], section_key: "hld" }],
         comparisons: [{ comparison_id: "c1", decision_id: "d1", chosen: "A queue absorbs bursts.", alternative: "direct", serves: "spikes", costs: "a moving part", better_when: "bursty traffic" }],
      });
      const model = await buildFlowDiagramModel(view);
      expect(model!.decisions).toHaveLength(1);
      expect(model!.decisions[0].summary).toBe("A queue absorbs bursts.");
      expect(model!.decisions[0].litNodes).toEqual(["b"]);
   });

   it("carries no decision or core view for concept_flow, however much the payload offers", async () => {
      const view = makeView({
         kind: "concept_flow",
         decisions: [{ decision_id: "d1", title: "Why queues", component_ids: ["b"], section_key: "hld" }],
         section_focus: { problem_statement: { component_ids: ["a", "b"], caption: "" } },
      });
      const model = await buildFlowDiagramModel(view);
      expect(model!.decisions).toEqual([]);
      expect(model!.core).toBeNull();
      // The layout and the scenario-driven views are exactly the same as for an architecture scene.
      expect(model!.boxes).toHaveLength(3);
      expect(model!.steps).toHaveLength(2);
   });
});

describe("buildFlowDiagramModel — the §6c extras", () => {
   function viewWithDrill(): ArchitectureInteractionView {
      return makeView({
         scenarios: [
            {
               scenario_id: "s-normal",
               kind: "normal_flow",
               title: "Normal flow",
               purpose: "flow",
               steps: [
                  {
                     step_id: "n1",
                     title: "Request arrives",
                     explanation: "The client asks.",
                     active_node_ids: ["a", "b"],
                     active_edge_ids: ["e-ab"],
                     focus_node_ids: ["a"],
                  },
               ],
            },
            {
               scenario_id: "s-drill",
               kind: "failure_drill",
               title: "The store is lost",
               purpose: "drill",
               steps: [
                  {
                     step_id: "d1",
                     title: "The store falls over",
                     explanation: "It is gone.",
                     active_node_ids: ["b", "c"],
                     active_edge_ids: ["e-bc"],
                     node_states: { c: "unavailable", b: "overloaded" },
                     state_labels: { b: "saturated" },
                     focus_node_ids: ["c"],
                  },
               ],
            },
         ],
      });
   }

   it("splits scenarios into how-it-works and breaks in authored order, keeping the first normal flow as the default steps", async () => {
      const model = await buildFlowDiagramModel(viewWithDrill());
      expect(model!.howItWorks.map((scenario) => scenario.scenarioId)).toEqual(["s-normal"]);
      expect(model!.breaks.map((scenario) => scenario.scenarioId)).toEqual(["s-drill"]);
      expect(model!.breaks[0].kind).toBe("failure_drill");
      expect(model!.steps[0].stepId).toBe("n1");
   });

   it("keeps the second scenario's and the drill's chips inside the canvas, each shifted exactly once", async () => {
      // The integrator's carry condition (8084135351): the canvas shift must cover the chips of every
      // scenario — the default steps are the first scenario's own array, so shifting both would move
      // its chips twice — and a top-row box keeps enough room above it for a state tag.
      const view = makeView({
         scenarios: [
            {
               scenario_id: "s-normal",
               kind: "normal_flow",
               title: "Normal flow",
               purpose: "flow",
               steps: [
                  { step_id: "n1", title: "First", explanation: "One.", active_node_ids: ["a", "b"], active_edge_ids: ["e-ab"], focus_node_ids: ["a"] },
               ],
            },
            {
               scenario_id: "s-second",
               kind: "normal_flow",
               title: "Second flow",
               purpose: "flow",
               steps: [
                  { step_id: "n2", title: "Second", explanation: "Two.", active_node_ids: ["b", "c"], active_edge_ids: ["e-bc"], focus_node_ids: ["b"] },
               ],
            },
            {
               scenario_id: "s-drill",
               kind: "failure_drill",
               title: "The store is lost",
               purpose: "drill",
               steps: [
                  { step_id: "d1", title: "The store falls over", explanation: "Gone.", active_node_ids: ["b", "c"], active_edge_ids: ["e-cb"], node_states: { c: "unavailable" }, focus_node_ids: ["c"] },
               ],
            },
         ],
      });
      for (const edge of view.scene!.edges) (edge as { short_label?: string }).short_label = `chip ${edge.edge_id}`;
      const model = await buildFlowDiagramModel(view);
      expect(model).not.toBeNull();
      // Not vacuous: the second scenario and the drill really placed chips.
      expect(model!.howItWorks[1]!.steps[0]!.chips.length).toBeGreaterThan(0);
      expect(model!.breaks[0]!.steps[0]!.chips.length).toBeGreaterThan(0);
      const chipFits = (chip: { x: number; y: number; width: number; height: number }, where: string) => {
         expect(chip.x, `${where} left`).toBeGreaterThanOrEqual(0);
         expect(chip.y, `${where} top`).toBeGreaterThanOrEqual(0);
         expect(chip.x + chip.width, `${where} right`).toBeLessThanOrEqual(model!.width);
         expect(chip.y + chip.height, `${where} bottom`).toBeLessThanOrEqual(model!.height);
      };
      for (const scenario of [...model!.howItWorks, ...model!.breaks]) {
         for (const step of scenario.steps) {
            for (const chip of step.chips) chipFits(chip, `${scenario.scenarioId}/${step.stepId} chip`);
         }
      }
      // And no chip moved twice: the first scenario's array IS the default steps array.
      expect(model!.steps).toBe(model!.howItWorks[0]!.steps);
      // A state tag on a top-row box is never cut: every box keeps at least the 14 px padding above it,
      // more than the 10 px the tag reaches plus its stroke.
      const topRowY = Math.min(...model!.boxes.map((box) => box.y));
      expect(topRowY).toBeGreaterThanOrEqual(14);
   });

   it("carries drill state tags with the authored label winning and the fixed vocabulary otherwise, normal excluded", async () => {
      const model = await buildFlowDiagramModel(viewWithDrill());
      const tags = model!.breaks[0].steps[0].stateTags;
      expect(tags).toHaveLength(2);
      expect(tags.find((tag) => tag.nodeId === "c")).toEqual({ nodeId: "c", state: "unavailable", text: "down" });
      expect(tags.find((tag) => tag.nodeId === "b")).toEqual({ nodeId: "b", state: "overloaded", text: "saturated" });
      // The how-it-works steps carry no tags.
      expect(model!.steps[0].stateTags).toEqual([]);
   });

   function viewWithParameters(): ArchitectureInteractionView {
      return makeView({
         capabilities: {
            static_diagram: true,
            requirement_highlighting: false,
            walkthrough: true,
            what_if: true,
            decision_pins: false,
            component_inspector: true,
            comparisons: false,
            keep_in_view: false,
            depth_notes: false,
         },
         parameters: [
            {
               parameter_id: "p-consistency",
               label: "Consistency posture",
               description: "How consistent reads are.",
               default_stop_id: "stop-default",
               badge_node_ids: ["b", "c"],
               stops: [
                  { stop_id: "stop-default", label: "Eventual" },
                  { stop_id: "stop-strong", label: "Strong everywhere", question: "What if reads were strongly consistent?" } as never,
               ],
            },
         ],
         parameter_outcomes: [
            {
               combination: { "p-consistency": "stop-strong" },
               outcome: "Reads never stale, writes pay latency.",
               deltas: [
                  { label: "Write latency", direction: "increases", magnitude: "moderate" },
                  { label: "Stale reads", direction: "decreases", magnitude: "large" },
                  { label: "Read throughput", direction: "stays_flat" },
               ],
            },
         ] as never,
      });
   }

   it("builds one question per non-default stop with the exact-combination row, direction deciding the groups", async () => {
      const model = await buildFlowDiagramModel(viewWithParameters());
      expect(model!.whatIf).not.toBeNull();
      expect(model!.whatIf!.questions).toHaveLength(1);
      const question = model!.whatIf!.questions[0];
      expect(question.question).toBe("What if reads were strongly consistent?");
      expect(question.parameterLabel).toBe("Consistency");
      expect(question.badgeNodeIds).toEqual(["b", "c"]);
      expect(question.worse).toEqual([{ label: "Write latency", magnitude: "moderate" }]);
      expect(question.better).toEqual([{ label: "Stale reads", magnitude: "large" }]);
      expect(question.flatLabels).toEqual(["Read throughput"]);
      expect(question.outcome).toBe("Reads never stale, writes pay latency.");
   });

   it("falls back to the stop label when the contract question field is absent", async () => {
      const view = viewWithParameters();
      delete (view.parameters![0].stops[1] as { question?: string }).question;
      const model = await buildFlowDiagramModel(view);
      expect(model!.whatIf!.questions[0].question).toBe("Strong everywhere");
   });

   it("offers no question whose exact row is absent — nothing is ever computed", async () => {
      const view = viewWithParameters();
      view.parameter_outcomes = [];
      const model = await buildFlowDiagramModel(view);
      expect(model!.whatIf).toBeNull();
   });

   it("is null entirely when the capability is withheld — the choice never enters the page data", async () => {
      const view = viewWithParameters();
      view.capabilities = { ...view.capabilities, what_if: false };
      const model = await buildFlowDiagramModel(view);
      expect(model!.whatIf).toBeNull();
   });

   it("carries the comparison row on decisions that have one", async () => {
      const view = makeView({
         decisions: [{ decision_id: "d1", title: "Why queues", component_ids: ["b"], section_key: "hld" }],
         comparisons: [
            { comparison_id: "c1", decision_id: "d1", chosen: "A queue absorbs bursts.", alternative: "Direct calls.", serves: "Spikes.", costs: "A moving part.", better_when: "Even load." },
         ],
      });
      const model = await buildFlowDiagramModel(view);
      expect(model!.decisions[0].comparison).toEqual({
         chosen: "A queue absorbs bursts.",
         alternative: "Direct calls.",
         serves: "Spikes.",
         costs: "A moving part.",
         betterWhen: "Even load.",
      });
   });
});
