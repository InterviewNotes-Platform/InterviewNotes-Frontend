import "server-only";
import type { ArchitectureInteractionView, Scene, SceneEdge } from "@/components/learning/sceneTypes";
import { placeChips, type ChipPlacement, type ChipRequest } from "./chips";
import { computeFlowLayout, mainPathEdgeIds, type FlowEdgeRoute, type FlowLayout, type LayoutPoint } from "./layout";
import { flowNodeKind, wrapLabel } from "./labels";
export { wrapLabel } from "./labels";
import { routeOrthogonal } from "./router";

/**
 * The complete server-computed model behind the flow diagram (RD-1 §6b). Everything interactive is
 * resolved here — geometry, lit sets, chips, "What moves" rows — so the client only switches visibility
 * and the first paint needs no JavaScript. The model is plain serializable data crossing to the client
 * island as props; elkjs never leaves the server.
 */

export interface FlowBoxModel {
   nodeId: string;
   label: string;
   labelLines: string[];
   kind: "component" | "data_store" | "actor" | "outside";
   x: number;
   y: number;
   width: number;
   height: number;
}

export interface FlowEdgeModel {
   edgeId: string;
   source: string;
   target: string;
   /** The long authored label, shown in "What moves". */
   label: string | null;
   shortLabel: string | null;
   control: boolean;
   twoWay: boolean;
   onMainPath: boolean;
   /** Final display path in layout coordinates — spline or orthogonal, already re-routed. */
   points: LayoutPoint[];
   /** Corner rounding for orthogonal routes; 0 for splines. */
   cornerRadius: number;
}

export interface FlowStepModel {
   stepId: string;
   title: string;
   explanation: string;
   litNodes: string[];
   activeEdges: string[];
   chips: ChipPlacement[];
   whatMoves: { source: string; target: string; label: string | null }[];
}

export interface FlowPartModel {
   nodeId: string;
   name: string;
   responsibility: string | null;
   neighbours: string[];
   touchingEdges: string[];
   chips: ChipPlacement[];
}

export interface FlowDecisionModel {
   decisionId: string;
   title: string;
   summary: string | null;
   litNodes: string[];
}

export interface FlowDiagramModel {
   width: number;
   height: number;
   rows: number;
   boxes: FlowBoxModel[];
   edges: FlowEdgeModel[];
   steps: FlowStepModel[];
   parts: Record<string, FlowPartModel>;
   decisions: FlowDecisionModel[];
   /** The revision-sheet core view (§6a): present when the scene's problem_statement focus exists. */
   core: { litNodes: string[]; activeEdges: string[] } | null;
   /** Edges of the scene the orthogonal router could not place: they draw no line but still appear in
       What moves. Surfaced for the audit table (integrator review, item 7). */
   unroutedEdgeIds: string[];
   nodeCount: number;
   stepCount: number;
}

/** Strip D4's trailing "The focused scene elements are …" sentence until the content loses it (spec item 4). */
export function stripFocusedSentence(text: string): string {
   return text.replace(/\s*The focused scene elements are[^.]*\.\s*$/, "").trim();
}

/** Assemble every display route: ELK splines for the main path, orthogonal re-routes where flagged. */
function resolveRoutes(scene: Scene, layout: FlowLayout, mainPath: Set<string>): Map<string, { points: LayoutPoint[]; cornerRadius: number }> {
   const out = new Map<string, { points: LayoutPoint[]; cornerRadius: number }>();
   const routes = new Map<string, FlowEdgeRoute>(layout.routes.map((route) => [route.edgeId, route]));
   const routedLines: LayoutPoint[][] = [];
   const orthogonalQueue: SceneEdge[] = [];
   for (const edge of scene.edges) {
      const route = routes.get(edge.edge_id);
      if (mainPath.has(edge.edge_id) && route && !route.needsOrthogonal && route.points && route.points.length >= 2) {
         out.set(edge.edge_id, { points: route.points, cornerRadius: 0 });
         routedLines.push(route.points);
      } else {
         orthogonalQueue.push(edge);
      }
   }
   // Orthogonal re-routes in scene order, for determinism; routed lines accumulate for the along-line penalty.
   for (const edge of orthogonalQueue) {
      const sourceBox = layout.boxes.find((box) => box.nodeId === edge.source);
      const targetBox = layout.boxes.find((box) => box.nodeId === edge.target);
      if (!sourceBox || !targetBox) continue;
      const route = routes.get(edge.edge_id);
      const routed = routeOrthogonal(sourceBox, targetBox, layout.boxes, layout.width, layout.height, routedLines, route?.needsOrthogonal ?? false);
      if (routed) {
         out.set(edge.edge_id, routed);
         routedLines.push(routed.points);
      }
   }
   return out;
}

/** One chip request per active edge that carries a short label (spec item 6); identical labels show once. */
function chipRequestsFor(activeEdgeIds: string[], edgeModels: Map<string, FlowEdgeModel>): ChipRequest[] {
   const requests: ChipRequest[] = [];
   const seen = new Set<string>();
   for (const edgeId of activeEdgeIds) {
      const model = edgeModels.get(edgeId);
      if (!model?.shortLabel) continue;
      if (seen.has(model.shortLabel)) continue;
      seen.add(model.shortLabel);
      if (model.twoWay) {
         // A two-way link puts one chip in each half: the direction running with the path in the first half.
         requests.push({ edgeId, label: model.shortLabel, points: model.points, twoWay: true, half: "first", withPath: true });
         requests.push({ edgeId, label: model.shortLabel, points: model.points, twoWay: true, half: "second", withPath: false });
      } else {
         requests.push({ edgeId, label: model.shortLabel, points: model.points, twoWay: false, half: null, withPath: true });
      }
   }
   return requests;
}

/**
 * Build the complete flow-diagram model for one served interaction view. Falls back to `null` only when
 * the scene itself is absent — the caller then keeps the text representation. Any single edge that fails
 * to route simply carries no line; a box never fails.
 */
export async function buildFlowDiagramModel(view: ArchitectureInteractionView): Promise<FlowDiagramModel | null> {
   const scene = view.scene;
   if (!scene || scene.nodes.length === 0) return null;
   // Contract additions pending (D2/D4): main_path on the scene and short_label on each edge. The fallback
   // is documented — forward-direction edges — never a hard-coded list.
   const sceneWithPath = scene as Scene & { main_path?: string[] };
   const layout = await computeFlowLayout(sceneWithPath);
   const mainPath = mainPathEdgeIds(sceneWithPath);
   const routes = resolveRoutes(scene, layout, mainPath);
   const edgeModels = new Map<string, FlowEdgeModel>();
   for (const edge of scene.edges as (SceneEdge & { short_label?: string })[]) {
      const route = routes.get(edge.edge_id);
      if (!route) continue;
      edgeModels.set(edge.edge_id, {
         edgeId: edge.edge_id,
         source: edge.source,
         target: edge.target,
         label: edge.label ?? null,
         shortLabel: edge.short_label ?? null,
         control: edge.semantics === "control",
         twoWay: edge.direction === "bidirectional",
         onMainPath: mainPath.has(edge.edge_id),
         points: route.points,
         cornerRadius: route.cornerRadius,
      });
   }
   const boxes: FlowBoxModel[] = layout.boxes.map((box) => {
      const node = scene.nodes.find((candidate) => candidate.node_id === box.nodeId)!;
      const kind = flowNodeKind(node);
      return { nodeId: box.nodeId, label: node.label, labelLines: wrapLabel(node.label).lines, kind, x: box.x, y: box.y, width: box.width, height: box.height };
   });
   const neighboursOf = new Map<string, Set<string>>();
   for (const edge of scene.edges) {
      if (!neighboursOf.has(edge.source)) neighboursOf.set(edge.source, new Set());
      if (!neighboursOf.has(edge.target)) neighboursOf.set(edge.target, new Set());
      neighboursOf.get(edge.source)!.add(edge.target);
      neighboursOf.get(edge.target)!.add(edge.source);
   }
   // An edge the router could not place carries no line — but it is still part of the design, so it
   // still appears in What moves (item 8): the text answer to "what moves here" never depends on
   // whether a line could be drawn. The count of unrouted edges rides the model for the audit.
   const sceneEdgesById = new Map(scene.edges.map((edge) => [edge.edge_id, edge]));
   const unroutedEdgeIds = scene.edges.filter((edge) => !edgeModels.has(edge.edge_id)).map((edge) => edge.edge_id);
   const scenario = view.scenarios?.find((candidate) => candidate.kind === "normal_flow") ?? view.scenarios?.[0];
   const steps: FlowStepModel[] = (scenario?.steps ?? []).map((step) => {
      const active = step.active_edge_ids.filter((edgeId) => edgeModels.has(edgeId));
      const chips = placeChips(chipRequestsFor(active, edgeModels), layout.boxes);
      // One row per distinct source → target pair, in step order, over every active edge in the scene —
      // including any the router dropped.
      const seenPairs = new Set<string>();
      const whatMoves: FlowStepModel["whatMoves"] = [];
      for (const edgeId of step.active_edge_ids) {
         const sceneEdge = sceneEdgesById.get(edgeId);
         if (!sceneEdge) continue;
         const pair = `${sceneEdge.source}→${sceneEdge.target}`;
         if (seenPairs.has(pair)) continue;
         seenPairs.add(pair);
         whatMoves.push({ source: sceneEdge.source, target: sceneEdge.target, label: sceneEdge.label ?? null });
      }
      return {
         stepId: step.step_id,
         title: step.title,
         explanation: stripFocusedSentence(step.explanation),
         litNodes: step.active_node_ids,
         activeEdges: active,
         chips,
         whatMoves,
      };
   });
   const parts: Record<string, FlowPartModel> = {};
   for (const node of scene.nodes) {
      const touching = scene.edges
         .filter((edge) => edge.source === node.node_id || edge.target === node.node_id)
         .map((edge) => edge.edge_id)
         .filter((edgeId) => edgeModels.has(edgeId));
      const inspector = view.component_inspector?.find((row) => row.node_id === node.node_id);
      parts[node.node_id] = {
         nodeId: node.node_id,
         name: node.label,
         responsibility: inspector?.responsibility ?? null,
         neighbours: [...(neighboursOf.get(node.node_id) ?? [])],
         touchingEdges: touching,
         chips: placeChips(chipRequestsFor(touching, edgeModels), layout.boxes),
      };
   }
   // concept_flow (design answers 8076956664): the same layout and views from its scenarios and inspector,
   // but no decision view and no core view — those controls never render for it.
   const isConcept = view.kind === "concept_flow";
   const decisions: FlowDecisionModel[] = isConcept
      ? []
      : (view.decisions ?? []).map((decision) => {
           const comparison = view.comparisons?.find((candidate) => candidate.decision_id === decision.decision_id);
           return { decisionId: decision.decision_id, title: decision.title, summary: comparison?.chosen ?? null, litNodes: decision.component_ids };
        });
   const focus = isConcept ? undefined : view.section_focus?.problem_statement?.component_ids;
   const core = focus?.length
      ? {
           litNodes: focus,
           activeEdges: scene.edges
              .filter((edge) => mainPath.has(edge.edge_id) && focus.includes(edge.source) && focus.includes(edge.target))
              .map((edge) => edge.edge_id)
              .filter((edgeId) => edgeModels.has(edgeId)),
        }
      : null;
   // The canvas is the extent of everything drawn, never ELK's box extent (integrator P1-1): the
   // orthogonal router runs tens of pixels above, below and beside it, chips sit beside lines at its
   // edge, and a state tag on a top-row box sits 10 px above the box. Measure the boxes, every final
   // line point and every placed chip, shift the whole drawing uniformly so the smallest corner lands
   // at the padding, and size the viewBox to the extent plus the padding on every side. The padding
   // covers the stroke, the arrowheads and the tag any box can carry, so nothing is ever clipped.
   const CANVAS_PAD = 14;
   let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
   const measureRect = (rect: { x: number; y: number; width: number; height: number }) => {
      minX = Math.min(minX, rect.x);
      minY = Math.min(minY, rect.y);
      maxX = Math.max(maxX, rect.x + rect.width);
      maxY = Math.max(maxY, rect.y + rect.height);
   };
   for (const box of boxes) measureRect(box);
   for (const model of edgeModels.values()) {
      for (const point of model.points) {
         minX = Math.min(minX, point.x);
         minY = Math.min(minY, point.y);
         maxX = Math.max(maxX, point.x);
         maxY = Math.max(maxY, point.y);
      }
   }
   for (const step of steps) for (const chip of step.chips) measureRect(chip);
   for (const part of Object.values(parts)) for (const chip of part.chips) measureRect(chip);
   const shiftX = CANVAS_PAD - minX;
   const shiftY = CANVAS_PAD - minY;
   const shiftRect = (rect: { x: number; y: number }) => {
      rect.x += shiftX;
      rect.y += shiftY;
   };
   for (const box of boxes) shiftRect(box);
   for (const model of edgeModels.values()) {
      model.points = model.points.map((point) => ({ x: point.x + shiftX, y: point.y + shiftY }));
   }
   for (const step of steps) for (const chip of step.chips) shiftRect(chip);
   for (const part of Object.values(parts)) for (const chip of part.chips) shiftRect(chip);
   return {
      width: maxX - minX + 2 * CANVAS_PAD,
      height: maxY - minY + 2 * CANVAS_PAD,
      rows: layout.rows,
      boxes,
      edges: [...edgeModels.values()],
      unroutedEdgeIds,
      steps,
      parts,
      decisions,
      core,
      nodeCount: scene.nodes.length,
      stepCount: steps.length,
   };
}
