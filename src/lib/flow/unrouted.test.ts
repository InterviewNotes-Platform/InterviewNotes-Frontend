import { describe, expect, it, vi } from "vitest";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";

// The router is forced to fail for every edge: What moves must still list them, and every one must
// ride unroutedEdgeIds — the text answer never depends on whether a line could be drawn.
vi.mock("./router", () => ({
   routeOrthogonal: () => null,
}));

import { buildFlowDiagramModel } from "./model";

function makeView(): ArchitectureInteractionView {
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
            { edge_id: "e-cb", source: "c", target: "b", direction: "bidirectional", semantics: "control", label: "reads back" },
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
                  explanation: "The client asks.",
                  active_node_ids: ["a", "b"],
                  active_edge_ids: ["e-ab", "e-cb"],
                  focus_node_ids: ["a"],
               },
            ],
         },
      ],
      component_inspector: [],
   };
}

describe("an edge the router cannot place", () => {
   it("carries no line but still appears in What moves and unroutedEdgeIds", async () => {
      const model = await buildFlowDiagramModel(makeView());
      expect(model).not.toBeNull();
      // Both edges fail to route: no lines at all.
      // The main-path spline still draws; the orthogonal edge carries no line.
      expect(model!.edges.map((edge) => edge.edgeId)).toEqual(["e-ab", "e-bc"]);
      expect(model!.unroutedEdgeIds).toEqual(["e-cb"]);
      // Both still move in the step's text.
      expect(model!.steps[0].whatMoves).toEqual([
         { source: "a", target: "b", label: "sends requests" },
         { source: "c", target: "b", label: "reads back" },
      ]);
   });
});
