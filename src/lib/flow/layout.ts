import "server-only";
import ELK from "elkjs/lib/elk.bundled.js";
import { boxHeightFor, flowNodeKind, wrapLabel } from "./labels";
import type { Scene, SceneEdge } from "@/components/learning/sceneTypes";

/**
 * The flow diagram's one geometry computation (RD-1 §6b item 1), server-only: elkjs must never reach a
 * browser bundle. Every node is laid out; only main-path edges are given to ELK — the contract's
 * `main_path` when served, every forward edge when it is not (the documented fallback until D2 accepts
 * the field). The computation is deterministic per scene, so callers memoize per scene content.
 *
 * Wrapping (item 1): a result wider than 1,360 px re-runs with MULTI_EDGE wrapping at aspectRatio 2.6;
 * still wider, the layer spacing steps 96 → 80 → 64 and the first result in at most two rows is kept.
 * When even that needs more rows the unwrapped layout is drawn and the frame's scale (item 7) absorbs it.
 */

export const BOX_WIDTH = 156;
export const BOX_HEIGHT = 70;
const FRAME_WIDTH = 1360;

export interface LayoutPoint {
   x: number;
   y: number;
}

export interface FlowNodeBox {
   nodeId: string;
   x: number;
   y: number;
   width: number;
   height: number;
}

export interface FlowEdgeRoute {
   edgeId: string;
   /** The ELK spline section as ordered points (start, bends…, end), or null when the edge was never
       given to ELK (not on the main path): those draw only while active and route orthogonally later. */
   points: LayoutPoint[] | null;
   /** True when the route crosses a wrap row boundary or carries more than 13 route points, and so must
       be re-routed orthogonally around the boxes (§6b item 3). */
   needsOrthogonal: boolean;
}

export interface FlowLayout {
   width: number;
   height: number;
   rows: number;
   wrapped: boolean;
   boxes: FlowNodeBox[];
   routes: FlowEdgeRoute[];
}

interface ElkSection {
   startPoint: LayoutPoint;
   endPoint: LayoutPoint;
   bendPoints?: LayoutPoint[];
}

const elk = new ELK();

const baseOptions = (layerSpacing: number) => ({
   "elk.algorithm": "layered",
   "elk.direction": "RIGHT",
   "elk.edgeRouting": "SPLINES",
   "elk.layered.edgeRouting.splines.mode": "SLOPPY",
   "elk.layered.spacing.nodeNodeBetweenLayers": String(layerSpacing),
   "elk.spacing.nodeNode": "28",
   "elk.layered.mergeEdges": "true",
   "elk.layered.nodePlacement.strategy": "BRANDES_KOEPF",
   "elk.layered.nodePlacement.bk.favorStraightEdges": "true",
   "elk.layered.nodePlacement.bk.fixedAlignment": "BALANCED",
});

const wrapOptions = {
   "elk.layered.wrapping.strategy": "MULTI_EDGE",
   "elk.layered.wrapping.additionalEdgeSpacing": "40",
   "elk.aspectRatio": "2.6",
};

/** The main path: the contract field when the scene serves it, otherwise every forward edge (D2 fallback). */
export function mainPathEdgeIds(scene: Scene & { main_path?: string[] }): Set<string> {
   if (Array.isArray(scene.main_path) && scene.main_path.length > 0) return new Set(scene.main_path);
   // The documented fallback is the forward edges. concept_flow scenes omit `direction` entirely — an
   // unannotated edge is the plain forward link of its narrative — so absence reads as forward here;
   // an empty main path would draw no lines at all, the broken outcome the fallback exists to prevent.
   return new Set(scene.edges.filter((edge) => edge.direction === "forward" || edge.direction === undefined).map((edge) => edge.edge_id));
}

function sectionPoints(section: ElkSection): LayoutPoint[] {
   return [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
}

/** Wrap rows share one y band; a route crosses a row when its lowest and highest points differ by more
    than one box row's pitch. Without ELK exposing row indexes this is the measurable proxy, and it is
    exactly the visual condition the orthogonal re-route exists for. */
const ROW_PITCH = BOX_HEIGHT + 28;
function crossesRow(points: LayoutPoint[]): boolean {
   const ys = points.map((point) => point.y);
   return Math.max(...ys) - Math.min(...ys) > ROW_PITCH;
}

async function lay(scene: Scene, pathIds: Set<string>, layerSpacing: number, wrap: boolean) {
   const graph = {
      id: "flow",
      layoutOptions: { ...baseOptions(layerSpacing), ...(wrap ? wrapOptions : {}) },
      children: scene.nodes.map((node) => {
         // ELK lays out each box's real height (design answer (b)): the label's line count decides it,
         // so rows stay aligned and no line ever lands on a cylinder cap.
         const lines = wrapLabel(node.label).lines.length;
         return { id: node.node_id, width: BOX_WIDTH, height: boxHeightFor(flowNodeKind(node), lines) };
      }),
      edges: scene.edges
         .filter((edge) => pathIds.has(edge.edge_id))
         .map((edge) => ({ id: edge.edge_id, sources: [edge.source], targets: [edge.target] })),
   };
   return elk.layout(graph as never).then((laid) => laid as unknown as {
      width: number;
      height: number;
      children: { id: string; x: number; y: number }[];
      edges: { id: string; sections?: ElkSection[] }[];
   });
}

function rowsIn(boxes: FlowNodeBox[]): number {
   // A wrap row is a horizontal band of boxes: group centerlines nearer than half a box height,
   // so rows created by edge wrapping count even when their centerlines drift off the pitch.
   const centers = boxes.map((box) => box.y + box.height / 2).sort((a, b) => a - b);
   let rows = 0;
   let last = -Infinity;
   for (const center of centers) {
      if (center - last >= BOX_HEIGHT / 2) {
         rows += 1;
         last = center;
      }
   }
   return rows;
}

function assemble(result: Awaited<ReturnType<typeof lay>>, scene: Scene, wrapped: boolean): FlowLayout {
   const boxes: FlowNodeBox[] = result.children.map((child) => {
      const node = scene.nodes.find((candidate) => candidate.node_id === child.id)!;
      return { nodeId: child.id, x: child.x, y: child.y, width: BOX_WIDTH, height: boxHeightFor(flowNodeKind(node), wrapLabel(node.label).lines.length) };
   });
   const routes: FlowEdgeRoute[] = scene.edges.map((edge: SceneEdge) => {
      const laid = result.edges.find((candidate) => candidate.id === edge.edge_id);
      const section = laid?.sections?.[0];
      if (!section) return { edgeId: edge.edge_id, points: null, needsOrthogonal: true };
      const points = sectionPoints(section);
      return { edgeId: edge.edge_id, points, needsOrthogonal: crossesRow(points) || points.length > 13 };
   });
   return { width: result.width, height: result.height, rows: rowsIn(boxes), wrapped, boxes, routes };
}

/**
 * Compute the flow layout for one scene. Deterministic: same scene in, same geometry out.
 */
export async function computeFlowLayout(scene: Scene & { main_path?: string[] }): Promise<FlowLayout> {
   const pathIds = mainPathEdgeIds(scene);
   const plain = assemble(await lay(scene, pathIds, 96, false), scene, false);
   if (plain.width <= FRAME_WIDTH) return plain;
   for (const spacing of [96, 80, 64]) {
      const wrapped = assemble(await lay(scene, pathIds, spacing, true), scene, true);
      if (wrapped.rows <= 2) return wrapped;
   }
   // Nothing wrapped into two rows: the unwrapped layout draws and the frame scale absorbs the width (§6b item 7).
   return plain;
}
