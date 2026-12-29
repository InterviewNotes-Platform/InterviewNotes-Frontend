import { describe, expect, it } from "vitest";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { flowModelFor } from "./flowModelCache";

function makeView(capabilities: Partial<ArchitectureInteractionView["capabilities"]> = {}): ArchitectureInteractionView {
   return {
      schema: "architecture-interaction/v0",
      kind: "architecture_flow",
      kind_version: 1,
      title: "Cache test design",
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
         ...capabilities,
      },
      scene: {
         lanes: [{ lane_id: "l1", label: "Lane", order: 1 }],
         nodes: [
            { node_id: "a", label: "Client", lane_id: "l1", kind: "actor", initial_state: "normal" },
            { node_id: "b", label: "API service", lane_id: "l1", kind: "component", initial_state: "normal" },
         ],
         edges: [{ edge_id: "e-ab", source: "a", target: "b", direction: "forward", semantics: "data", label: "sends requests" }],
      },
      scenarios: [],
      component_inspector: [],
   };
}

describe("the bounded server-side model cache", () => {
   it("returns the same finished model for the same served view across requests", async () => {
      const view = makeView({ what_if: true });
      const first = await flowModelFor(view);
      const second = await flowModelFor(view);
      expect(first).not.toBeNull();
      // One computation ever: the identical object, not an equal re-layout.
      expect(second).toBe(first);
   });

   it("never serves a version with less access a model built with more", async () => {
      const rich = makeView({ what_if: true, comparisons: true });
      const poor = makeView({ what_if: false, comparisons: false });
      const richModel = await flowModelFor(rich);
      const poorModel = await flowModelFor(poor);
      // The capabilities differ, so the keys differ: no sharing across access versions.
      expect(poorModel).not.toBe(richModel);
   });
});
