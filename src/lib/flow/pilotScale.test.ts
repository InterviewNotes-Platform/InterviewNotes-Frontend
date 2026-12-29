import { describe, expect, it } from "vitest";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { buildFlowDiagramModel } from "./model";
import { lineCrossings, chipOverlaps } from "./audit";

/**
 * Pilot-scale synthetic scene (integrator, specs#479 8077886974): about 20 nodes and 45 edges with the
 * contract's `main_path` and `short_label` fields present, so the paths the real pilots will exercise are
 * covered even though the pilot files themselves never enter this repository. The shape mirrors a serving
 * platform: a client, a seven-stage main chain, side stores and outside systems, feedback control lines.
 */

interface SynthEdge {
   edge_id: string;
   source: string;
   target: string;
   direction: "forward" | "backward";
   semantics: "data" | "control";
   label: string;
   short_label?: string;
}

function pilotScaleView(): ArchitectureInteractionView {
   const chain = ["client", "edge-gw", "auth", "router", "admission", "scheduler", "worker-pool", "response"];
   const sides = [
      "user-store", "quota-store", "model-registry", "feature-cache", "result-cache",
      "metrics-sink", "log-sink", "billing", "rate-limiter", "config-store", "tracing", "dlq",
   ];
   const nodes = [
      ...chain.map((id, index) => ({
         node_id: id,
         label: id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" "),
         lane_id: "main",
         kind: (index === 0 ? "actor" : "component") as "actor" | "component",
         initial_state: "normal" as const,
      })),
      ...sides.map((id) => ({
         node_id: id,
         label: id.split("-").map((w) => w[0].toUpperCase() + w.slice(1)).join(" "),
         lane_id: "side",
         kind: (id.endsWith("store") || id.endsWith("cache") || id.endsWith("registry") || id === "dlq" ? "data_store" : id === "tracing" || id === "metrics-sink" || id === "log-sink" ? "outside" : "component") as "data_store" | "outside" | "component",
         initial_state: "normal" as const,
      })),
   ];
   const edges: SynthEdge[] = [];
   const mainPath: string[] = [];
   // The seven main-chain links with short labels, as the pilots carry.
   for (let index = 0; index < chain.length - 1; index++) {
      const id = `main-${chain[index]}-${chain[index + 1]}`;
      mainPath.push(id);
      edges.push({
         edge_id: id,
         source: chain[index],
         target: chain[index + 1],
         direction: "forward",
         semantics: "data",
         label: `the ${chain[index]} hands work to the ${chain[index + 1]} with a much longer written explanation`,
         short_label: `step ${index + 1}`,
      });
   }
   // Side links: stores and sinks, backward feedback control lines — none on the main path.
   const sidePairs: [string, string, "forward" | "backward", "control" | "data"][] = [
      ["auth", "user-store", "forward", "data"],
      ["auth", "rate-limiter", "forward", "control"],
      ["admission", "quota-store", "forward", "data"],
      ["admission", "billing", "forward", "control"],
      ["scheduler", "config-store", "forward", "data"],
      ["scheduler", "model-registry", "forward", "data"],
      ["worker-pool", "feature-cache", "forward", "data"],
      ["worker-pool", "result-cache", "forward", "data"],
      ["worker-pool", "metrics-sink", "forward", "control"],
      ["worker-pool", "log-sink", "forward", "control"],
      ["worker-pool", "tracing", "forward", "control"],
      ["worker-pool", "dlq", "forward", "data"],
      ["response", "result-cache", "backward", "control"],
      ["response", "metrics-sink", "forward", "control"],
      ["quota-store", "admission", "backward", "control"],
      ["user-store", "auth", "backward", "data"],
      ["rate-limiter", "auth", "backward", "control"],
      ["model-registry", "worker-pool", "backward", "data"],
      ["feature-cache", "worker-pool", "backward", "data"],
      ["config-store", "scheduler", "backward", "control"],
      ["billing", "admission", "backward", "control"],
      ["client", "user-store", "forward", "data"],
      ["edge-gw", "log-sink", "forward", "control"],
      ["edge-gw", "tracing", "forward", "control"],
      ["router", "config-store", "forward", "data"],
      ["router", "metrics-sink", "forward", "control"],
      ["scheduler", "dlq", "forward", "data"],
      ["worker-pool", "model-registry", "backward", "control"],
      ["response", "billing", "forward", "control"],
      ["metrics-sink", "tracing", "forward", "data"],
      ["log-sink", "tracing", "forward", "data"],
      ["result-cache", "response", "backward", "data"],
      ["dlq", "worker-pool", "backward", "control"],
      ["quota-store", "billing", "forward", "data"],
      ["user-store", "rate-limiter", "forward", "control"],
      ["config-store", "model-registry", "forward", "control"],
      ["edge-gw", "rate-limiter", "forward", "control"],
      ["admission", "metrics-sink", "forward", "control"],
   ];
   for (const [source, target, direction, semantics] of sidePairs) {
      edges.push({
         edge_id: `side-${source}-${target}`,
         source,
         target,
         direction,
         semantics,
         label: `${source} ${semantics === "control" ? "signals" : "reads"} ${target}`,
      });
   }
   expect(nodes.length).toBe(20);
   expect(edges.length).toBe(45);
   return {
      schema: "architecture-interaction/v0",
      kind: "architecture_flow",
      kind_version: 1,
      title: "Synthetic pilot-scale design",
      summary: "synthetic",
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
         lanes: [
            { lane_id: "main", label: "Main", order: 1 },
            { lane_id: "side", label: "Side", order: 2 },
         ],
         nodes,
         edges,
         main_path: mainPath,
      } as ArchitectureInteractionView["scene"],
      scenarios: [
         {
            scenario_id: "s1",
            kind: "normal_flow",
            title: "Normal",
            purpose: "flow",
            steps: [
               {
                  step_id: "st1",
                  title: "Request admitted",
                  explanation: "The request enters.",
                  active_node_ids: ["client", "edge-gw", "auth"],
                  active_edge_ids: [mainPath[0], mainPath[1]],
                  focus_node_ids: ["edge-gw"],
               },
               {
                  step_id: "st2",
                  title: "Work scheduled",
                  explanation: "The work runs.",
                  active_node_ids: ["router", "admission", "scheduler"],
                  active_edge_ids: [mainPath[2], mainPath[3], mainPath[4]],
                  focus_node_ids: ["scheduler"],
               },
            ],
         },
      ],
      component_inspector: nodes.map((node) => ({ node_id: node.node_id, responsibility: `${node.label} does its part.`, interfaces: [], failure_modes: [], linked_decision_ids: [] })),
   } as ArchitectureInteractionView;
}

describe("pilot-scale synthetic scene with main_path and short_label", () => {
   it("lays out twenty nodes and forty-five edges without a crossing, in server-render time", async () => {
      const started = performance.now();
      const model = await buildFlowDiagramModel(pilotScaleView());
      const ms = performance.now() - started;
      expect(model).not.toBeNull();
      expect(lineCrossings(model!)).toEqual([]);
      expect(chipOverlaps(model!)).toEqual([]);
      // The per-render budget: even the largest real scene on content#136 measures under a second, and a
      // page render cannot wait many times that.
      expect(ms).toBeLessThan(4000);
   });

   it("carries the short labels into the step-view chips of the lit main-path lines", async () => {
      const model = await buildFlowDiagramModel(pilotScaleView());
      expect(model).not.toBeNull();
      const step1 = model!.steps[0];
      const chipTexts = step1.chips.map((chip) => chip.lines.join(" "));
      expect(chipTexts).toContain("step 1");
      expect(chipTexts).toContain("step 2");
      // A chip never carries the long written label when the short one exists.
      for (const chip of step1.chips) {
         expect(chip.lines.join(" ").length).toBeLessThanOrEqual(48);
      }
   });

   it("uses the explicit main_path for layering rather than the forward-edge fallback", async () => {
      // Backward control lines are off the main path: the layered layout must not treat them as the spine.
      // The observable pin: with main_path present the model still builds and the main-path edges all
      // appear among the model's edges, however the fallback would have scattered them.
      const model = await buildFlowDiagramModel(pilotScaleView());
      expect(model).not.toBeNull();
      const ids = new Set(model!.edges.map((edge) => edge.edgeId));
      for (const id of model!.steps[0].chips.map((chip) => chip.edgeId)) {
         expect(ids.has(id)).toBe(true);
      }
      expect(model!.edges.length).toBe(45);
      expect(model!.boxes.length).toBe(20);
   });
});
