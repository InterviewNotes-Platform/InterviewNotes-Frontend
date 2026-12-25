import "server-only";
import type { ArchitectureInteractionView, SceneEdge } from "@/components/learning/sceneTypes";
import { placeChips, type ChipPlacement, type ChipRequest } from "./chips";
import { computeFlowLayout, mainPathEdgeIds, type FlowLayout, type LayoutPoint } from "./layout";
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
   nodeCount: number;
   stepCount: number;
}

/** Strip D4's trailing "The focused scene elements are …" sentence until the content loses it (spec item 4). */
export function stripFocusedSentence(text: string): string {
   return text.replace(/\s*The focused scene elements are[^.]*\.\s*$/, "").trim();
}

function edgePoints(points: LayoutPoint[] | null): LayoutPoint[] | null {
   return points && points.length >= 2 ? points : null;
}

/** Assemble every display route: ELK splines for the main path, orthogonal re-routes where flagged. */
function resolveRoutes(scene: ArchitectureInteractionView["scene"], layout: FlowLayout, mainPath: Set<string>): Map<string, { points: LayoutPoint[]; cornerRadius: number }> {
   const out = new Map<string, { points: LayoutPoint[]; cornerRadius: number }>();
   if (!scene) return out;
   const boxes = layout.boxes.map((box) => ({ id: box.id, x: box.x, y: box.y, width: box.width, height: box.height }));
   // Routed lines accumulate for the router's along-line penalty: splines first, then orthogonals in edge order.
   const routedLines: LayoutPoint[][] = [];
   // Pass 1: main-path edges whose ELK splines need no re-route.
   const orthogonalQueue: SceneEdge[] = [];
   for (const edge of scene.edges) {
      const route = layout.edges.get(edge.edge_id);
      if (!mainPath.has(edge.edge_id)) {
         orthogonalQueue.push(edge);
         continue;
      }
      if (route && !route.needsOrthogonal && edgePoints(route.points)) {
         out.set(edge.edge_id, { points: route.points!, cornerRadius: 0 });
         routedLines.push(route.points!);
      } else {
         orthogonalQueue.push(edge);
      }
   }
   // Pass 2: orthogonal routes, in scene order for determinism.
   for (const edge of orthogonalQueue) {
      const route = layout.edges.get(edge.edge_id);
      const sourceBox = layout.boxes.find((box) => box.id === edge.source);
      const targetBox = layout.boxes.find((box) => box.id === edge.target);
      if (!sourceBox || !targetBox) continue;
      const rowChanging = route?.crossesRow ?? false;
      const routed = routeOrthogonal(
         { x: sourceBox.x, y: sourceBox.y, width: sourceBox.width, height: sourceBox.height },
         { x: targetBox.x, y: targetBox.y, width: targetBox.width, height: targetBox.height },
         boxes,
         layout.width,
         layout.height,
         routedLines,
         rowChanging,
      );
      if (routed) {
         out.set(edge.edge_id, routed);
         routedLines.push(routed.points);
      }
   }
   return out;
}

/** One chip request per active edge that carries a short label (spec item 6). */
function chipRequestsFor(activeEdgeIds: string[], scene: ArchitectureInteractionView["scene"], edgeModels: Map<string, FlowEdgeModel>): ChipRequest[] {
   const requests: ChipRequest[] = [];
   if (!scene) return requests;
   const seen = new Set<string>();
   for (const edgeId of activeEdgeIds) {
      const model = edgeModels.get(edgeId);
      const edge = scene.edges.find((candidate) => candidate.edge_id === edgeId);
      if (!model || !edge || !model.shortLabel) continue;
      // Identical labels on one line are shown once.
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
 * the scene itself is absent — the caller then keeps today's text representation. Any single edge that
 * fails to route simply carries no line; a box never fails.
 */
export function buildFlowDiagramModel(view: ArchitectureInteractionView): FlowDiagramModel | null {
   const scene = view.scene;
   if (!scene || scene.nodes.length === 0) return null;
   // Contract additions pending (D2/D4): main_path and short_label ride as optional extras on the scene
   // shape. The fallback is documented — forward-direction edges — never a hard-coded list.
   const sceneExtras = scene as unknown as { main_path?: string[] };
   const edgesWithExtras = scene.edges as (SceneEdge & { short_label?: string })[];
   const layout = computeFlowLayout({
      nodes: scene.nodes.map((node) => ({ id: node.node_id, label: node.label })),
      edges: scene.edges.map((edge) => ({ id: edge.edge_id, source: edge.source, target: edge.target })),
      mainPath: sceneExtras.main_path ?? null,
   });
   const mainPath = mainPathEdgeIds({
      nodes: scene.nodes.map((node) => ({ id: node.node_id, label: node.label })),
      edges: scene.edges.map((edge) => ({ id: edge.edge_id, source: edge.source, target: edge.target })),
      mainPath: sceneExtras.main_path ?? null,
   });
   const routes = resolveRoutes(scene, layout, mainPath);
   const edgeModels = new Map<string, FlowEdgeModel>();
   for (const edge of edgesWithExtras) {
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
      const node = scene.nodes.find((candidate) => candidate.node_id === box.id)!;
      const kind: FlowBoxModel["kind"] =
         node.kind === "data_store" ? "data_store" : node.kind === "actor" ? "actor" : node.kind === "external_service" ? "outside" : "component";
      return { nodeId: box.id, label: node.label, labelLines: box.labelLines, kind, x: box.x, y: box.y, width: box.width, height: box.height };
   });
   // Neighbour map for the part view: parts sharing any edge.
   const neighboursOf = new Map<string, Set<string>>();
   for (const edge of scene.edges) {
      if (!neighboursOf.has(edge.source)) neighboursOf.set(edge.source, new Set());
      if (!neighboursOf.has(edge.target)) neighboursOf.set(edge.target, new Set());
      neighboursOf.get(edge.source)!.add(edge.target);
      neighboursOf.get(edge.target)!.add(edge.source);
   }
   const scenario = view.scenarios?.find((candidate) => candidate.kind === "normal_flow") ?? view.scenarios?.[0];
   const steps: FlowStepModel[] = (scenario?.steps ?? []).map((step) => {
      const active = step.active_edge_ids.filter((edgeId) => edgeModels.has(edgeId));
      const requests = chipRequestsFor(active, scene, edgeModels);
      const chips = placeChips(requests, layout.boxes);
      // One row per distinct source → target pair, in step order (spec item 8).
      const seenPairs = new Set<string>();
      const whatMoves: FlowStepModel["whatMoves"] = [];
      for (const edgeId of active) {
         const model = edgeModels.get(edgeId)!;
         const pair = `${model.source}→${model.target}`;
         if (seenPairs.has(pair)) continue;
         seenPairs.add(pair);
         whatMoves.push({ source: model.source, target: model.target, label: model.label });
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
      const touching = scene.edges.filter((edge) => edge.source === node.node_id || edge.target === node.node_id).map((edge) => edge.edge_id).filter((edgeId) => edgeModels.has(edgeId));
      const inspector = view.inspector?.find((row) => row.node_id === node.node_id);
      const requests = chipRequestsFor(touching, scene, edgeModels);
      parts[node.node_id] = {
         nodeId: node.node_id,
         name: node.label,
         responsibility: inspector?.responsibility ?? null,
         neighbours: [...(neighboursOf.get(node.node_id) ?? [])],
         touchingEdges: touching,
         chips: placeChips(requests, layout.boxes),
      };
   }
   const decisions: FlowDecisionModel[] = (view.decisions ?? []).map((decision) => {
      const comparison = view.comparisons?.find((candidate) => candidate.decision_id === decision.decision_id);
      return { decisionId: decision.decision_id, title: decision.title, summary: comparison?.chosen ?? null, litNodes: decision.component_ids };
   });
   const focus = view.section_focus?.problem_statement?.component_ids;
   const core = focus?.length
      ? {
           litNodes: focus,
           activeEdges: scene.edges
              .filter((edge) => mainPath.has(edge.edge_id) && focus.includes(edge.source) && focus.includes(edge.target))
              .map((edge) => edge.edge_id)
              .filter((edgeId) => edgeModels.has(edgeId)),
        }
      : null;
   return {
      width: layout.width,
      height: layout.height,
      rows: layout.rows,
      boxes,
      edges: [...edgeModels.values()],
      steps,
      parts,
      decisions,
      core,
      nodeCount: scene.nodes.length,
      stepCount: steps.length,
   };
}
