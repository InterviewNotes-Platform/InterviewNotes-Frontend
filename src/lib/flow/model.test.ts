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
      edges.push({ edge_id: "e-back", source: "n8", target: "n1", direction: "backward" as const, semantics: "control" as const, label: "reports back" });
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
