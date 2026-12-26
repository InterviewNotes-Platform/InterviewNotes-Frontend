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

/** The vertical room a row break gets: the connector that continues the flow routes through it. */
const ROW_GAP = 96;

/**
 * Split a too-wide plain layout into rows of roughly equal width (item 1): ELK's own wrapping either
 * does not wrap or wraps at its quantised edge positions, never at the balanced split the design
 * measured, so the rows are cut here — each row keeps its slice of the layered geometry rigidly, the
 * rows stack with a connector gap, and only the edges crossing a row boundary fall to the orthogonal
 * router. Split points snap into the gaps between boxes so no box is ever cut.
 */
function splitRows(result: Awaited<ReturnType<typeof lay>>, scene: Scene, rowCount: number): { width: number; height: number; children: { id: string; x: number; y: number }[]; edges: { id: string; sections?: ElkSection[]; crossRow?: boolean }[] } {
   const totalWidth = result.width;
   const ideal = totalWidth / rowCount;
   const heightOf = (id: string): number => {
      const node = scene.nodes.find((candidate) => candidate.node_id === id)!;
      return boxHeightFor(flowNodeKind(node), wrapLabel(node.label).lines.length);
   };
   // Split positions snapped into horizontal gaps: valid when no box spans them.
   const splits: number[] = [];
   for (let index = 1; index < rowCount; index += 1) {
      const target = ideal * index;
      let best = target;
      for (let delta = 0; delta <= 200; delta += 2) {
         const plus = target + delta;
         const minus = target - delta;
         if (!result.children.some((box) => box.x < plus && plus < box.x + BOX_WIDTH)) { best = plus; break; }
         if (!result.children.some((box) => box.x < minus && minus < box.x + BOX_WIDTH)) { best = minus; break; }
      }
      splits.push(best);
   }
   const boundaries = [0, ...splits, totalWidth + BOX_WIDTH];
   const rowOf = (x: number): number => {
      for (let index = 0; index < rowCount; index += 1) {
         if (x < boundaries[index + 1]) return index;
      }
      return rowCount - 1;
   };
   const rowAssignments = result.children.map((child) => rowOf(child.x + BOX_WIDTH / 2));
   const childRow = new Map(result.children.map((child, index) => [child.id, rowAssignments[index]]));
   // Split the edges first in raw row-local coordinates (x relative to the split boundary, y unchanged):
   // cross-row connectors fall to the orthogonal router, same-row lines keep their exact splines.
   const rawEdges = result.edges.map((edge) => {
      const section = edge.sections?.[0];
      if (!section) return { id: edge.id, sections: edge.sections, row: -1 };
      const sceneEdge = scene.edges.find((candidate) => candidate.edge_id === edge.id);
      const sourceRow = sceneEdge ? childRow.get(sceneEdge.source) ?? 0 : 0;
      const targetRow = sceneEdge ? childRow.get(sceneEdge.target) ?? 0 : 0;
      if (sourceRow !== targetRow) return { id: edge.id, crossRow: true, row: -1 };
      const xShift = boundaries[sourceRow];
      const translate = (point: LayoutPoint) => ({ x: point.x - xShift, y: point.y });
      return {
         id: edge.id,
         row: sourceRow,
         sections: [{ startPoint: translate(section.startPoint), endPoint: translate(section.endPoint), bendPoints: (section.bendPoints ?? []).map(translate) }],
      };
   });
   // Normalize every row over its boxes AND its kept lines (integrator re-check of 0a66c778): a row whose
   // boxes sat low in the unwrapped drawing otherwise keeps the empty space above them — the document
   // assistant carried a 314 px band — and later rows drift right of the first. The row's height comes
   // from the same range, because a line may run above or below the boxes.
   const rowMinX: number[] = Array.from({ length: rowCount }, () => Infinity);
   const rowMinY: number[] = Array.from({ length: rowCount }, () => Infinity);
   const rowMaxY: number[] = Array.from({ length: rowCount }, () => 0);
   result.children.forEach((child, index) => {
      const row = rowAssignments[index];
      rowMinX[row] = Math.min(rowMinX[row], child.x - boundaries[row]);
      rowMinY[row] = Math.min(rowMinY[row], child.y);
      rowMaxY[row] = Math.max(rowMaxY[row], child.y + heightOf(child.id));
   });
   for (const edge of rawEdges) {
      const section = edge.sections?.[0];
      if (!section || edge.row < 0) continue;
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
      for (const point of points) {
         rowMinX[edge.row] = Math.min(rowMinX[edge.row], point.x);
         rowMinY[edge.row] = Math.min(rowMinY[edge.row], point.y);
         rowMaxY[edge.row] = Math.max(rowMaxY[edge.row], point.y);
      }
   }
   const rowOffsets: number[] = [];
   let cursor = 0;
   for (let index = 0; index < rowCount; index += 1) {
      rowOffsets.push(cursor);
      cursor += rowMaxY[index] - rowMinY[index] + ROW_GAP;
   }
   const shiftX = rowMinX.map((value) => (Number.isFinite(value) ? value : 0));
   const shiftY = rowMinY.map((value) => (Number.isFinite(value) ? value : 0));
   const children = result.children.map((child, index) => {
      const row = rowAssignments[index];
      return { id: child.id, x: child.x - boundaries[row] - shiftX[row], y: child.y - shiftY[row] + rowOffsets[row] };
   });
   const width = Math.max(...children.map((child) => child.x + BOX_WIDTH));
   const height = cursor - ROW_GAP;
   const edges = rawEdges.map((edge) => {
      const section = edge.sections?.[0];
      if (!section || edge.row < 0) return { id: edge.id, sections: edge.sections, crossRow: edge.crossRow };
      const row = edge.row;
      const translate = (point: LayoutPoint) => ({ x: point.x - shiftX[row], y: point.y - shiftY[row] + rowOffsets[row] });
      return {
         id: edge.id,
         sections: [{ startPoint: translate(section.startPoint), endPoint: translate(section.endPoint), bendPoints: (section.bendPoints ?? []).map(translate) }],
      };
   });

   // Vertical compression (the owner's pilot finding, specs#479 8092073494): no horizontal band of the
   // drawing may be taller than the row gap unless it holds a box or a sideways segment of a kept line.
   // The occupied ranges are collected over the whole drawing — not per row — so a row's empty edge and
   // the row gap count as one band. Every empty band above the gap is mapped down to it with one
   // increasing mapping of y, applied to the boxes and to every point of the kept lines: lines passing
   // straight through get shorter, order and connections stay, box heights never change. A drawing
   // without such a band keeps exactly its present geometry by construction.
   const occupied: { top: number; bottom: number }[] = children.map((child) => ({
      top: child.y,
      bottom: child.y + heightOf(child.id),
   }));
   for (const edge of edges) {
      const section = edge.sections?.[0];
      if (!section) continue;
      const points = [section.startPoint, ...(section.bendPoints ?? []), section.endPoint];
      for (let index = 0; index + 1 < points.length; index += 1) {
         const a = points[index];
         const b = points[index + 1];
         if (Math.abs(a.y - b.y) < 1) {
            occupied.push({ top: a.y, bottom: a.y });
         }
      }
   }
   occupied.sort((one, two) => one.top - two.top);
   const bands: { top: number; bottom: number }[] = [];
   for (const range of occupied) {
      const last = bands[bands.length - 1];
      if (last && range.top <= last.bottom) last.bottom = Math.max(last.bottom, range.bottom);
      else bands.push({ top: range.top, bottom: range.bottom });
   }
   const gaps: { from: number; to: number }[] = [];
   for (let index = 0; index + 1 < bands.length; index += 1) {
      const from = bands[index].bottom;
      const to = bands[index + 1].top;
      if (to - from > ROW_GAP) gaps.push({ from, to });
   }
   if (gaps.length === 0) return { width, height, children, edges };
   // One increasing piecewise mapping of y: identity above the first band, compressing every tall empty
   // band to exactly the row gap. Continuity keeps every relative order; nothing ever moves down.
   const mapY = (y: number): number => {
      let lift = 0;
      for (const gap of gaps) {
         const compress = gap.to - gap.from - ROW_GAP;
         if (y >= gap.to) lift += compress;
         else if (y > gap.from + ROW_GAP) lift += Math.min(y - gap.from - ROW_GAP, compress);
      }
      return y - lift;
   };
   const mappedChildren = children.map((child) => ({ ...child, y: mapY(child.y) }));
   const mappedEdges = edges.map((edge) => {
      const section = edge.sections?.[0];
      if (!section) return edge;
      const translate = (point: LayoutPoint) => ({ x: point.x, y: mapY(point.y) });
      return {
         id: edge.id,
         crossRow: edge.crossRow,
         sections: [{ startPoint: translate(section.startPoint), endPoint: translate(section.endPoint), bendPoints: (section.bendPoints ?? []).map(translate) }],
      };
   });
   let bottom = 0;
   for (const child of mappedChildren) bottom = Math.max(bottom, child.y + heightOf(child.id));
   for (const edge of mappedEdges) {
      const section = edge.sections?.[0];
      if (!section) continue;
      for (const point of [section.startPoint, ...(section.bendPoints ?? []), section.endPoint]) bottom = Math.max(bottom, point.y);
   }
   return { width, height: Math.max(bottom, mapY(height)), children: mappedChildren, edges: mappedEdges };
}

function assemble(result: Awaited<ReturnType<typeof lay>>, scene: Scene, wrapped: boolean, rowCount = 1): FlowLayout {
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
   return { width: result.width, height: result.height, rows: rowCount, wrapped, boxes, routes };
}

/**
 * Compute the flow layout for one scene. Deterministic: same scene in, same geometry out.
 */
export async function computeFlowLayout(scene: Scene & { main_path?: string[] }): Promise<FlowLayout> {
   const pathIds = mainPathEdgeIds(scene);
   const plainResult = await lay(scene, pathIds, 96, false);
   if (plainResult.width <= FRAME_WIDTH) return assemble(plainResult, scene, false);
   // Too wide for the frame: split into as many balanced rows as the width needs. The split keeps every
   // same-row edge's spline exactly and re-routes only the few row-crossing connectors, where ELK's own
   // wrapping quantised to either no wrap or far too many rows and never hit the measured widths.
   const rowCount = Math.ceil(plainResult.width / FRAME_WIDTH);
   return assemble(splitRows(plainResult, scene, rowCount) as Awaited<ReturnType<typeof lay>>, scene, true, rowCount);
}
