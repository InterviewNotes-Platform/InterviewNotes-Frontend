import { describe, expect, it } from "vitest";
import type { Scene } from "@/components/learning/sceneTypes";
import { automaticNameMatches, comparisonName, learnerGraphText } from "./compare";
import { newId } from "@/lib/practice-graph/ids";
import type { DiagramDraft } from "@/lib/practice-graph/model";

function scene(labels: string[]): Scene {
   return {
      lanes: [{ lane_id: "one", label: "One", order: 1 }],
      nodes: labels.map((label, index) => ({ node_id: `r${index}`, label, lane_id: "one", kind: "component", initial_state: "normal" })),
      edges: [],
   };
}

function positionedDraft(labels: string[]): DiagramDraft {
   const nodes = labels.map((label, index) => ({ id: `n_0000000000000000000000000${index}`, type: "service" as const, subtype: null, label, explanation: "", boundary: null }));
   // These IDs are intentionally invalid for editing but valid for pure ordering tests is not acceptable; use real IDs below.
   const real = labels.map((label, index) => ({ id: newId("n", 1000 + index), type: "service" as const, subtype: null, label, explanation: "", boundary: null }));
   void nodes;
   return {
      graph: { schema: "in.arch-graph/1", nodes: real, edges: [], boundaries: [] },
      layout: {
         nodes: Object.fromEntries(real.map((node, index) => [node.id, { x: index % 2, y: Math.floor(index / 2), w: 140, h: 64 }])),
         edges: {},
      },
   };
}

describe("memory comparison names", () => {
   it("trims, collapses whitespace and folds case only", () => {
      expect(comparisonName("  Reader\n\tAPI  ")).toBe(comparisonName("reader api"));
   });

   it("pairs duplicate names one-to-one in rendered order and leaves extras unmatched", () => {
      const reference = scene(["API", "API", "Store"]);
      const mine = positionedDraft(["api", "api", "api"]);
      const matches = automaticNameMatches(reference, mine);
      expect(matches.learnerToReference.size).toBe(2);
      expect(new Set(matches.learnerToReference.values()).size).toBe(2);
      expect([...matches.learnerToReference.values()].sort()).toEqual(["r0", "r1"]);
      expect(matches.referenceToLearner.has("r2")).toBe(false);
   });

   it("does not match empty learner parts", () => {
      const matches = automaticNameMatches(scene(["", "API"]), positionedDraft(["", "API"]));
      expect(matches.referenceToLearner.has("r0")).toBe(false);
      expect(matches.referenceToLearner.has("r1")).toBe(true);
   });

   it("reads visible learner parts, connections and notes in rendered order without hidden artifacts", () => {
      const draft = positionedDraft(["API", "Store"]);
      const [api, store] = draft.graph.nodes;
      api.explanation = "Receives the request.";
      draft.graph.edges.push({ id: newId("e", 2000), from: api.id, to: store.id, kind: "request", tag: "writes", explanation: "Stores the request." });
      const text = learnerGraphText(draft).join(" ");
      expect(text).toContain("API is a service. Note: Receives the request.");
      expect(text).toContain("API has a request connection to Store named writes. Note: Stores the request.");
      expect(text).not.toContain("graph_hash");
   });

   it("includes visible boundary membership in the learner text", () => {
      const draft = positionedDraft(["API", "Store", "Reader"]);
      const [api, store] = draft.graph.nodes;
      const boundary = { id: newId("b", 2100), type: "trust" as const, label: "Inside the service" };
      draft.graph.boundaries.push(boundary);
      api.boundary = boundary.id;
      store.boundary = boundary.id;
      const text = learnerGraphText(draft).join(" ");
      expect(text).toContain("API, Store are inside Inside the service.");
   });

   it("describes an empty finished drawing honestly", () => {
      expect(learnerGraphText({ graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }, layout: { nodes: {}, edges: {} } })).toEqual(["The drawing has no parts."]);
   });
});
