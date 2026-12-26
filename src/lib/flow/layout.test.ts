import { describe, expect, it } from "vitest";
import { computeFlowLayout, mainPathEdgeIds, BOX_WIDTH, BOX_HEIGHT } from "./layout";
import type { Scene } from "@/components/learning/sceneTypes";

function sceneOf(nodeCount: number, edges: [string, string, string][], lanes = 3): Scene {
   return {
      lanes: Array.from({ length: lanes }, (_, i) => ({ lane_id: `lane-${i}`, label: `Lane ${i}`, order: i })),
      nodes: Array.from({ length: nodeCount }, (_, i) => ({
         node_id: `n${i}`,
         label: `Part ${i}`,
         lane_id: `lane-${i % lanes}`,
         kind: "component" as const,
         initial_state: "normal" as const,
      })),
      edges: edges.map(([id, source, target]) => ({
         edge_id: id,
         source,
         target,
         direction: "forward" as const,
         semantics: "data" as const,
      })),
   };
}

const chain = (length: number): [string, string, string][] =>
   Array.from({ length: length - 1 }, (_, i) => [`e${i}`, `n${i}`, `n${i + 1}`]);

describe("computeFlowLayout", () => {
   it("lays a small scene left to right without wrapping, every node placed, every box the fixed size", async () => {
      const layout = await computeFlowLayout(sceneOf(4, chain(4)));
      expect(layout.boxes).toHaveLength(4);
      for (const box of layout.boxes) {
         expect(box.width).toBe(BOX_WIDTH);
         expect(box.height).toBe(BOX_HEIGHT);
      }
      expect(layout.wrapped).toBe(false);
      const byX = [...layout.boxes].sort((a, b) => a.x - b.x).map((box) => box.nodeId);
      expect(byX).toEqual(["n0", "n1", "n2", "n3"]);
      expect(layout.routes).toHaveLength(3);
      for (const route of layout.routes) expect(route.points, route.edgeId).not.toBeNull();
   });

   it("wraps into rows when the unwrapped layout outgrows the frame, keeping the width inside it", async () => {
      // Six parts in a chain measure about 1,500 px unwrapped — over the 1,360 px frame — so the rows
      // split at a balanced point: the flow starts again at the left instead of scaling to unreadability
      // (integrator review of 265df460, item 1).
      const layout = await computeFlowLayout(sceneOf(6, chain(6)));
      expect(layout.wrapped).toBe(true);
      expect(layout.rows).toBe(2);
      expect(layout.width).toBeLessThan(1360);
      // Every row starts again at the left edge: some box sits near x 0 at each row's height.
      const minX = Math.min(...layout.boxes.map((box) => box.x));
      expect(minX).toBeLessThan(30);
   });

   it("wraps a long chain into as many rows as the width needs, never falling back to an unwrapped drawing", async () => {
      // Twenty parts in a chain measure several times the frame width unwrapped; the split rows stay
      // inside it and only the row-crossing connectors lose their splines for the orthogonal router.
      const layout = await computeFlowLayout(sceneOf(20, chain(20)));
      expect(layout.wrapped).toBe(true);
      expect(layout.rows).toBeGreaterThanOrEqual(2);
      expect(layout.width).toBeLessThan(1500);
      const rowCrossing = layout.routes.filter((route) => route.needsOrthogonal);
      expect(rowCrossing.length).toBeGreaterThanOrEqual(1);
      const sameRow = layout.routes.filter((route) => !route.needsOrthogonal);
      expect(sameRow.length).toBeGreaterThan(0);
   });

   it("gives non-main-path edges no spline points, so they route orthogonally when drawn", async () => {
      const scene = sceneOf(4, chain(4));
      // A backward edge is never on the forward fallback path.
      scene.edges.push({ edge_id: "back", source: "n3", target: "n0", direction: "bidirectional", semantics: "control" });
      const layout = await computeFlowLayout(scene);
      const back = layout.routes.find((route) => route.edgeId === "back")!;
      expect(back.points).toBeNull();
      expect(back.needsOrthogonal).toBe(true);
   });

   it("keeps the layout deterministic for the same scene", async () => {
      const scene = sceneOf(8, chain(8));
      const first = await computeFlowLayout(scene);
      const second = await computeFlowLayout(scene);
      expect(second.boxes).toEqual(first.boxes);
      expect(second.width).toBe(first.width);
   });
});

describe("mainPathEdgeIds", () => {
   it("uses the contract field when served and falls back to forward edges otherwise", () => {
      const scene = sceneOf(3, chain(3)) as Scene & { main_path?: string[] };
      expect([...mainPathEdgeIds(scene)].sort()).toEqual(["e0", "e1"]);
      scene.main_path = ["e1"];
      expect([...mainPathEdgeIds(scene)]).toEqual(["e1"]);
      // A bidirectional edge is never in the fallback main path.
      const both = sceneOf(2, [["e0", "n0", "n1"]]);
      both.edges[0].direction = "bidirectional";
      expect(mainPathEdgeIds(both).size).toBe(0);
   });
});
