import { describe, expect, it } from "vitest";
import type { Scene } from "@/components/learning/sceneTypes";
import { deriveBuildup, type RequirementText } from "./buildup";

// Synthetic fixtures only (the public repository rule): two actors, four parts, one unmapped node.
const scene: Scene = {
   lanes: [{ lane_id: "l1", label: "The system", order: 1 }],
   nodes: [
      { node_id: "user", label: "The learner", lane_id: "l1", kind: "actor", initial_state: "normal" },
      { node_id: "web", label: "Web service", lane_id: "l1", kind: "component", initial_state: "normal" },
      { node_id: "cache", label: "Cache", lane_id: "l1", kind: "data_store", initial_state: "normal" },
      { node_id: "db", label: "Database", lane_id: "l1", kind: "data_store", initial_state: "normal" },
      { node_id: "queue", label: "Queue", lane_id: "l1", kind: "component", initial_state: "normal" },
   ],
   edges: [
      { edge_id: "e1", source: "user", target: "web", direction: "forward", semantics: "data" },
      { edge_id: "e2", source: "web", target: "cache", direction: "forward", semantics: "data" },
      { edge_id: "e3", source: "web", target: "db", direction: "forward", semantics: "data" },
      { edge_id: "e4", source: "queue", target: "web", direction: "forward", semantics: "data" },
   ],
};

const texts = new Map<string, RequirementText>([
   ["FR-1", { title: "read your own writes", sentence: "A reader sees their own write at once." }],
   ["FR-2", { title: null, sentence: "Writes are fast." }],
]);

describe("the build-up step derivation (RD-1 §4 rules 1–6)", () => {
   it("step 1 is the first requirement's new parts plus every actor, even unmapped ones", () => {
      const model = deriveBuildup(
         { scene, requirement_map: [{ requirement_id: "FR-1", component_ids: ["web", "cache"], trace_note: "The read path." }] },
         texts,
      )!;
      // 'user' is an actor and never mapped, so step 1 takes it; 'queue' is neither mapped nor an actor,
      // so the closing step takes it — two steps in all.
      expect(model.steps).toHaveLength(2);
      expect(model.steps[0].newNodeIds).toEqual(["user", "web", "cache"]);
   });

   it("unmapped non-actor nodes form the closing 'Also in the design' step", () => {
      const model = deriveBuildup(
         { scene, requirement_map: [{ requirement_id: "FR-1", component_ids: ["web", "cache", "db"], trace_note: "" }] },
         texts,
      )!;
      const closing = model.steps[model.steps.length - 1];
      expect(closing.title).toBe("Also in the design");
      expect(closing.newNodeIds).toEqual(["queue"]);
      expect(closing.requirementId).toBeNull();
   });

   it("a requirement with no new parts merges into the step before it as 'also covers'", () => {
      const model = deriveBuildup(
         {
            scene,
            requirement_map: [
               { requirement_id: "FR-1", component_ids: ["web"], trace_note: "" },
               { requirement_id: "FR-2", component_ids: ["web"], trace_note: "" },
            ],
         },
         texts,
      )!;
      expect(model.steps[0].alsoCovers).toEqual(["FR-2"]);
      expect(model.steps).toHaveLength(2); // the closing step for db/cache/queue
   });

   it("an NFR with no new parts is counted once at the end, never merged", () => {
      const model = deriveBuildup(
         {
            scene,
            requirement_map: [
               { requirement_id: "FR-1", component_ids: ["web"], trace_note: "" },
               { requirement_id: "NFR-1", component_ids: ["web"], trace_note: "" },
            ],
         },
         texts,
      )!;
      expect(model.coveredElsewhere).toBe(1);
      expect(model.steps[0].alsoCovers).toEqual([]);
   });

   it("the title is the requirement's short title in sentence case, else the id", () => {
      const model = deriveBuildup(
         {
            scene,
            requirement_map: [
               { requirement_id: "FR-1", component_ids: ["web"], trace_note: "" },
               { requirement_id: "FR-2", component_ids: ["cache"], trace_note: "" },
            ],
         },
         texts,
      )!;
      expect(model.steps[0].title).toBe("Read your own writes");
      expect(model.steps[1].title).toBe("FR-2");
      expect(model.steps[0].sentence).toBe("A reader sees their own write at once.");
   });

   it("a map that yields no steps returns null, so the switch never renders over an empty lane", () => {
      // Rows with empty component lists in a scene without actors and without unmapped nodes: nothing to
      // build up, so no build-up view at all (integrator review of the first head).
      // Only actors and rows without new parts: no step is ever created — actors join the first step, and
      // there is none — and the closing step never carries an actor, so nothing remains.
      const bare: Scene = {
         lanes: [{ lane_id: "l1", label: "The system", order: 1 }],
         nodes: [{ node_id: "user", label: "The learner", lane_id: "l1", kind: "actor", initial_state: "normal" }],
         edges: [],
      };
      expect(deriveBuildup({ scene: bare, requirement_map: [{ requirement_id: "FR-9", component_ids: [], trace_note: "" }] }, texts)).toBeNull();
   });

   it("new connections are the edges with both ends visible and at least one new end, written with node labels", () => {
      const model = deriveBuildup(
         {
            scene,
            requirement_map: [
               { requirement_id: "FR-1", component_ids: ["web"], trace_note: "" },
               { requirement_id: "FR-2", component_ids: ["cache"], trace_note: "" },
            ],
         },
         texts,
      )!;
      // Step 1: user + web appear — the user→web edge has both ends visible and both new.
      expect(model.steps[0].connections).toEqual([{ from: "The learner", to: "Web service" }]);
      // Step 2: cache arrives — web→cache connects, but web→db does not (db not visible yet).
      expect(model.steps[1].connections).toEqual([{ from: "Web service", to: "Cache" }]);
   });

   it("parts already shown are never added twice", () => {
      const model = deriveBuildup(
         {
            scene,
            requirement_map: [
               { requirement_id: "FR-1", component_ids: ["web", "cache"], trace_note: "" },
               { requirement_id: "FR-2", component_ids: ["cache", "db"], trace_note: "" },
            ],
         },
         texts,
      )!;
      expect(model.steps[1].newNodeIds).toEqual(["db"]);
      expect(model.steps[1].visibleNodeIds).toEqual(expect.arrayContaining(["user", "web", "cache", "db"]));
   });

   it("returns null without a requirement map", () => {
      expect(deriveBuildup({ scene, requirement_map: undefined }, texts)).toBeNull();
      expect(deriveBuildup({ scene, requirement_map: [] }, texts)).toBeNull();
   });
});
