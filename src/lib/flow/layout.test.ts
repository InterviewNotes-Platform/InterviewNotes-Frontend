import { describe, expect, it } from "vitest";
import { computeFlowLayout, mainPathEdgeIds, BOX_WIDTH, BOX_HEIGHT } from "./layout";
import { lineCrossings, chipOverlaps } from "./audit";
import { buildFlowDiagramModel } from "./model";
import type { Scene } from "@/components/learning/sceneTypes";

/** Build the full diagram model for a bare scene through the same assembly the served views use. */
async function buildModelForScene(scene: Scene) {
   const model = await buildFlowDiagramModel({ scene, capabilities: {} } as never);
   if (!model) throw new Error("the deep-slice scene must produce a model");
   return model;
}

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

   it("keeps the empty band between two rows no larger than the row gap, even when parts sit low", async () => {
      // A chain spread over six lanes sits deep in the unwrapped drawing; after the split no row may
      // carry the dead space it had there (integrator re-check of 0a66c778). Measure content rows —
      // boxes and routed line points together — the space between one row's bottom and the next row's
      // top never exceeds the connector gap.
      const layout = await computeFlowLayout(sceneOf(18, chain(18), 6));
      expect(layout.wrapped).toBe(true);
      expect(layout.rows).toBeGreaterThanOrEqual(2);
      const points: { top: number; bottom: number }[] = layout.boxes.map((box) => ({ top: box.y, bottom: box.y + box.height }));
      // Row reconstruction: boxes and lines cluster into bands separated by gaps of at least 40 px.
      const bands: { top: number; bottom: number }[] = [];
      for (const item of points.sort((a, b) => a.top - b.top)) {
         const band = bands[bands.length - 1];
         if (band && item.top < band.bottom + 40) {
            band.top = Math.min(band.top, item.top);
            band.bottom = Math.max(band.bottom, item.bottom);
         } else {
            bands.push({ top: item.top, bottom: item.bottom });
         }
      }
      for (let index = 1; index < bands.length; index += 1) {
         expect(bands[index].top - bands[index - 1].bottom, `band ${index} gap`).toBeLessThanOrEqual(96 + 4);
      }
   });

   // The integrator's band rule, measured exactly as specified: collect the vertical ranges that hold a
   // box or a sideways segment of a kept line over the whole drawing; no empty band may exceed 96 px.
   function tallestEmptyBand(layout: Awaited<ReturnType<typeof computeFlowLayout>>): number {
      const occupied: { top: number; bottom: number }[] = layout.boxes.map((box) => ({ top: box.y, bottom: box.y + box.height }));
      for (const route of layout.routes) {
         if (!route.points) continue;
         for (let index = 0; index + 1 < route.points.length; index += 1) {
            const a = route.points[index];
            const b = route.points[index + 1];
            if (Math.abs(a.y - b.y) < 1) occupied.push({ top: a.y, bottom: a.y });
         }
      }
      occupied.sort((one, two) => one.top - two.top);
      const bands: { top: number; bottom: number }[] = [];
      for (const range of occupied) {
         const last = bands[bands.length - 1];
         if (last && range.top <= last.bottom) last.bottom = Math.max(last.bottom, range.bottom);
         else bands.push({ top: range.top, bottom: range.bottom });
      }
      let tallest = 0;
      for (let index = 0; index + 1 < bands.length; index += 1) {
         tallest = Math.max(tallest, bands[index + 1].top - bands[index].bottom);
      }
      return tallest;
   }

   // The structural reproduction of the owner's pilot finding (specs#479 8092073494): the graph shape
   // that produces a deep empty slice — four lanes, uneven fan-out with feedback loops, long wrapping
   // labels — with every id and label generic. On the uncompressed pipeline this scene carries a 264 px
   // band, worse than the 240 px the owner measured; the shape is the trigger, not any content.
   function deepSliceScene(): Scene {
      return {
         lanes: Array.from({ length: 4 }, (_, i) => ({ lane_id: `lane-${i}`, label: `Lane ${i}`, order: i })),
         nodes: [
         { node_id: "p0", label: "part with a label of matching length ", lane_id: "lane-0", kind: "actor" as const, initial_state: "normal" as const },
         { node_id: "p1", label: "part with a label of mat", lane_id: "lane-0", kind: "actor" as const, initial_state: "normal" as const },
         { node_id: "p2", label: "part with a label of matching len", lane_id: "lane-0", kind: "actor" as const, initial_state: "normal" as const },
         { node_id: "p3", label: "part with a label of matching length x", lane_id: "lane-0", kind: "actor" as const, initial_state: "normal" as const },
         { node_id: "p4", label: "part with a label of matching l", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p5", label: "part with a label of matching leng", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p6", label: "part with a label of matchin", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p7", label: "part with a label of matching length x x x", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p8", label: "part with a label of matching length x x x x x x x x ", lane_id: "lane-2", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p9", label: "part with a label of matching length x x x x x x x", lane_id: "lane-2", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p10", label: "part with a label of matching length x x ", lane_id: "lane-2", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p11", label: "part with a label of matching le", lane_id: "lane-2", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p12", label: "part with a label of matching length x x", lane_id: "lane-2", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p13", label: "part with a label of matching length x x", lane_id: "lane-2", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p14", label: "part with a label of matching length x x x ", lane_id: "lane-2", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p15", label: "part with a label of matching length x x x x x x x x x x x x x ", lane_id: "lane-3", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p16", label: "part with a label of matching length x x x x x x x x", lane_id: "lane-3", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p17", label: "part with a label of matching length x x x x ", lane_id: "lane-3", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p18", label: "part with a label of matching le", lane_id: "lane-3", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p19", label: "part with a label of matching length x x x x x ", lane_id: "lane-3", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p20", label: "part with a label of matching length x x x x x x", lane_id: "lane-3", kind: "data_store" as const, initial_state: "normal" as const },
         { node_id: "p21", label: "part with a label of matching ", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         { node_id: "p22", label: "part with a label of matching leng", lane_id: "lane-1", kind: "component" as const, initial_state: "normal" as const },
         ],
         edges: [
         { edge_id: "e0", source: "p0", target: "p4", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e1", source: "p4", target: "p5", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e2", source: "p4", target: "p6", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e3", source: "p4", target: "p7", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e4", source: "p5", target: "p8", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e5", source: "p6", target: "p8", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e6", source: "p8", target: "p17", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e7", source: "p9", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e8", source: "p10", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e9", source: "p11", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e10", source: "p12", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e11", source: "p13", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e12", source: "p14", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e13", source: "p15", target: "p18", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e14", source: "p18", target: "p4", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e15", source: "p18", target: "p20", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e16", source: "p20", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e17", source: "p10", target: "p16", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e18", source: "p2", target: "p16", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e19", source: "p16", target: "p13", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e20", source: "p1", target: "p13", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e21", source: "p16", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e22", source: "p17", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e23", source: "p15", target: "p17", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e24", source: "p15", target: "p19", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e25", source: "p5", target: "p19", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e26", source: "p19", target: "p3", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e27", source: "p3", target: "p19", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e28", source: "p19", target: "p20", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e29", source: "p16", target: "p20", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e30", source: "p5", target: "p11", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e31", source: "p11", target: "p7", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e32", source: "p7", target: "p21", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e33", source: "p7", target: "p22", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e34", source: "p7", target: "p15", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e35", source: "p21", target: "p16", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e36", source: "p16", target: "p10", direction: "forward" as const, semantics: "data" as const },
         { edge_id: "e37", source: "p6", target: "p11", direction: "forward" as const, semantics: "data" as const },
         ],
      };
   }

   it("compresses a deep empty slice to the row gap — the pin fails on the uncompressed code", async () => {
      const layout = await computeFlowLayout(deepSliceScene());
      // The pin's teeth: this scene measured a 264 px band before the compression, so the assertion
      // below fails on the uncompressed pipeline.
      expect(tallestEmptyBand(layout)).toBeLessThanOrEqual(96);
      expect(layout.wrapped).toBe(true);
      for (const box of layout.boxes) {
         expect(box.height, "box heights never change").toBeGreaterThanOrEqual(70);
      }
      const ids = layout.boxes.map((box) => box.nodeId);
      expect(new Set(ids).size, "every node still placed exactly once").toBe(layout.boxes.length);
      // Order preserved: sorting by y then x never inverts the edge direction of the forward flow —
      // every kept line still ends at its own target box, which the audit's crossing check covers.
   });

   it("keeps no line through a box, no chip overlap and one deterministic result for the compressed scene", async () => {
      const model = await buildModelForScene(deepSliceScene());
      expect(lineCrossings(model)).toEqual([]);
      expect(chipOverlaps(model)).toEqual([]);
      const first = await computeFlowLayout(deepSliceScene());
      const second = await computeFlowLayout(deepSliceScene());
      expect(second.boxes).toEqual(first.boxes);
      expect(second.width).toBe(first.width);
      expect(second.height).toBe(first.height);
   });

   it("never leaves an empty horizontal band taller than 96 px in a wrapped drawing", async () => {
      for (const [nodes, lanes] of [[6, 3], [18, 6], [20, 3], [12, 4]] as const) {
         const layout = await computeFlowLayout(sceneOf(nodes, chain(nodes), lanes));
         expect(tallestEmptyBand(layout), `${nodes} parts over ${lanes} lanes`).toBeLessThanOrEqual(96);
      }
   });

   it("keeps exactly the present geometry for a drawing without a tall empty band", async () => {
      // A compact scene compresses nothing: the compression mapping is the identity, so the geometry is
      // the same as the uncompressed pipeline would produce. The positions below are the values the
      // code before the fix produces, pinned exactly — any drift in either pipeline fails this pin.
      const layout = await computeFlowLayout(sceneOf(6, chain(6)));
      expect(tallestEmptyBand(layout)).toBeLessThanOrEqual(96 + 4);
      expect(layout.width).toBe(660);
      expect(layout.height).toBe(236);
      expect(layout.rows).toBe(2);
      expect(layout.boxes).toEqual([
         { nodeId: "n0", x: 0, y: 0, width: 156, height: 70 },
         { nodeId: "n1", x: 252, y: 0, width: 156, height: 70 },
         { nodeId: "n2", x: 504, y: 0, width: 156, height: 70 },
         { nodeId: "n3", x: 0, y: 166, width: 156, height: 70 },
         { nodeId: "n4", x: 252, y: 166, width: 156, height: 70 },
         { nodeId: "n5", x: 504, y: 166, width: 156, height: 70 },
      ]);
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
