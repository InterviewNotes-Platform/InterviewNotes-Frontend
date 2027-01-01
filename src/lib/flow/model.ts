import "server-only";
import type { ArchitectureInteractionView, Scene, SceneEdge } from "@/components/learning/sceneTypes";
import { placeChips, type ChipPlacement, type ChipRequest } from "./chips";
import { computeFlowLayout, mainPathEdgeIds, type FlowEdgeRoute, type FlowLayout, type LayoutPoint } from "./layout";
import { estimateBoldLineWidth, flowNodeKind, lineRooms, wrapLabel } from "./labels";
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
   /**
    * Per line, the width the renderer must hold the line to, or null when the line fits on its own. A lit
    * node's label renders at weight 600 without re-wrapping, and the bolder glyphs advance wider than the
    * weight-500 box geometry — so a line whose bold width would cross the outline carries its room here and
    * the renderer holds the line to it. Lines that fit either way stay null and render untouched.
    */
   labelLineCaps: (number | null)[];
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
   /** Drill states (RD-1 §6c item 2): nodes whose state in this step is not normal, with the authored
       or fixed-vocabulary tag text for each. Absent in ordinary how-it-works steps. */
   stateTags: { nodeId: string; state: string; text: string }[];
}

/** One selectable scenario behind a switch choice (RD-1 §6c item 1). */
export interface FlowScenarioModel {
   scenarioId: string;
   title: string;
   kind: "normal_flow" | "failure_drill" | "recovery";
   steps: FlowStepModel[];
   /** The complete authored plain-text row for each step, keyed by step ID (contract v0 §8). Optional only
       for hand-built test models; served scenarios narrow with their exact text rows or fall back statically. */
   textByStepId?: Record<string, string>;
}

/** One what-if question: a non-default stop, with its authored exact-combination outcome row (§6c item 3). */
export interface FlowWhatIfQuestion {
   parameterId: string;
   /** The parameter label with a trailing "posture" removed. */
   parameterLabel: string;
   stopId: string;
   question: string;
   /** The parameter's own description (§6c, the 8079472619 ruling): plain text under the question,
       always visible, nothing when absent. */
   description: string | null;
   badgeNodeIds: string[];
   worse: { label: string; magnitude: string | null }[];
   better: { label: string; magnitude: string | null }[];
   flatLabels: string[];
   outcome: string;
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
   /** The comparison row behind "Compare with the other option" (§6c item 4), when the payload carries one. */
   comparison: { chosen: string; alternative: string; serves: string; costs: string; betterWhen: string } | null;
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
   /** Nodes on the main path in flow order, walked along the chain — the order the fullscreen scroll
       uses for "the first lit part on the main path" (design pin of 8095571141). */
   mainPathNodes: string[];
   /** §6c: the scenarios behind "How it works", in authored order. The first is the default, and its
       steps are also the model's `steps` for the initial render. */
   howItWorks: FlowScenarioModel[];
   /** §6c: the scenarios behind "When something breaks" — failure drills and recoveries in authored order. */
   breaks: FlowScenarioModel[];
   /** §6c: the what-if questions, one per non-default stop whose exact outcome row exists. Null when the
       capability is withheld or nothing is behind the choice — the choice then never renders, in page
       data either. */
   whatIf: { questions: FlowWhatIfQuestion[] } | null;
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
   // A reciprocal pair — the two directions of one logical link, authored as two edges — shares ONE track
   // exactly (the lane rule of 8095571141: lines either share a track at most 1 px apart or stay 8 px apart;
   // elk draws the pair 4-7 px apart, inside the forbidden band). The reverse edge takes the forward edge's
   // points backwards, so its travel direction, ports and return chevron stay truthful and each edge keeps
   // its own identity, label, chips and step lighting on the shared line.
   const forwardKey = (edge: SceneEdge) => `${edge.source}${edge.target}`;
   const byKey = new Map(out.entries().map(([id, value]) => [id, value]));
   for (const edge of scene.edges) {
      if (!byKey.has(edge.edge_id)) continue;
      const reciprocal = scene.edges.find((candidate) => candidate.edge_id !== edge.edge_id && candidate.source === edge.target && candidate.target === edge.source);
      if (!reciprocal || !byKey.has(reciprocal.edge_id)) continue;
      // Exactly one direction of the pair re-maps: the lexicographically smaller forward key keeps its
      // own route, the other takes that route reversed. The comparison order is arbitrary but
      // deterministic — the scene order decides nothing here, so re-runs never flip.
      if (forwardKey(edge) < forwardKey(reciprocal)) continue;
      const base = byKey.get(reciprocal.edge_id)!;
      byKey.set(edge.edge_id, { points: [...base.points].reverse(), cornerRadius: base.cornerRadius });
   }
   return new Map(byKey);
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

/** The fixed tag vocabulary for drill states (§6c item 2); the step's authored state_labels win. */
const STATE_TAG_TEXT: Record<string, string> = {
   unavailable: "down",
   overloaded: "overloaded",
   recovering: "recovering",
   taking_traffic: "taking traffic",
};

function stepModelsFor(scenario: { steps: { step_id: string; title: string; explanation: string; active_node_ids: string[]; active_edge_ids: string[]; node_states?: Record<string, string>; state_labels?: Record<string, string>; focus_node_ids: string[] }[] }, edgeModels: Map<string, FlowEdgeModel>, boxes: { nodeId: string; x: number; y: number; width: number; height: number }[], sceneEdgesById?: Map<string, SceneEdge>): FlowStepModel[] {
   return scenario.steps.map((step) => {
      const active = step.active_edge_ids.filter((edgeId) => edgeModels.has(edgeId));
      const chips = placeChips(chipRequestsFor(active, edgeModels), boxes as never);
      // One row per distinct source → target pair, in step order, over every active edge in the scene —
      // including any the router dropped.
      const seenPairs = new Set<string>();
      const whatMoves: FlowStepModel["whatMoves"] = [];
      for (const edgeId of step.active_edge_ids) {
         const sceneEdge = sceneEdgesById?.get(edgeId);
         if (!sceneEdge) continue;
         const pair = `${sceneEdge.source}→${sceneEdge.target}`;
         if (seenPairs.has(pair)) continue;
         seenPairs.add(pair);
         whatMoves.push({ source: sceneEdge.source, target: sceneEdge.target, label: sceneEdge.label ?? null });
      }
      const stateTags: FlowStepModel["stateTags"] = [];
      for (const [nodeId, state] of Object.entries(step.node_states ?? {})) {
         if (state === "normal") continue;
         stateTags.push({ nodeId, state, text: step.state_labels?.[nodeId] ?? STATE_TAG_TEXT[state] ?? state });
      }
      return {
         stepId: step.step_id,
         title: step.title,
         explanation: stripFocusedSentence(step.explanation),
         litNodes: step.active_node_ids,
         activeEdges: active,
         chips,
         whatMoves,
         stateTags,
      };
   });
}

/**
 * The what-if questions (§6c item 3): one per non-default stop across every parameter, the question text
 * the stop's optional `question` (contract addition pending — read when present) falling back to the stop
 * label, the answer the authored row for exactly that stop with every other parameter at its default. A
 * stop without an exact row is not offered: there is nothing behind it, and nothing is ever computed.
 */
function whatIfQuestionsFor(view: ArchitectureInteractionView): FlowWhatIfQuestion[] {
   const parameters = view.parameters ?? [];
   const outcomes = view.parameter_outcomes ?? [];
   const questions: FlowWhatIfQuestion[] = [];
   for (const parameter of parameters) {
      for (const stop of parameter.stops ?? []) {
         if (stop.stop_id === parameter.default_stop_id) continue;
         const row = outcomes.find((candidate) => {
            const combination = candidate.combination ?? {};
            if (combination[parameter.parameter_id] !== stop.stop_id) return false;
            return parameters.every((other) => other.parameter_id === parameter.parameter_id || combination[other.parameter_id] === other.default_stop_id);
         });
         if (!row) continue;
         const authored = (stop as { question?: string }).question;
         questions.push({
            parameterId: parameter.parameter_id,
            parameterLabel: parameter.label.replace(/\s*posture\s*$/i, ""),
            stopId: stop.stop_id,
            question: authored ?? stop.label,
            description: parameter.description?.trim() ? parameter.description.trim() : null,
            badgeNodeIds: parameter.badge_node_ids ?? [],
            // The groups follow `direction` only — never the words of the label (integrator, 8078435537).
            worse: (row.deltas ?? []).filter((delta) => delta.direction === "increases").map((delta) => ({ label: delta.label, magnitude: delta.magnitude ?? null })),
            better: (row.deltas ?? []).filter((delta) => delta.direction === "decreases").map((delta) => ({ label: delta.label, magnitude: delta.magnitude ?? null })),
            flatLabels: (row.deltas ?? []).filter((delta) => delta.direction === "stays_flat").map((delta) => delta.label),
            outcome: row.outcome,
         });
      }
   }
   return questions;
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
      const labelLines = wrapLabel(node.label).lines;
      const geometry = { kind, x: box.x, y: box.y, width: box.width, height: box.height };
      const rooms = lineRooms(geometry, labelLines.length);
      const labelLineCaps = labelLines.map((line, index) => (estimateBoldLineWidth(line) > rooms[index] ? Math.floor(rooms[index]) : null));
      return { nodeId: box.nodeId, label: node.label, labelLines, labelLineCaps, kind, x: box.x, y: box.y, width: box.width, height: box.height };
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
   // Main-path node order: walk the chain from a head — a node no main-path edge enters — following each
   // main edge to its target. Branching or a cycle falls back to the scene order for what the walk never
   // reached, so every main-path node is present exactly once.
   const mainPathNodes = (() => {
      const mainEdges = scene.edges.filter((edge) => mainPath.has(edge.edge_id));
      if (mainEdges.length === 0) return [];
      const entered = new Set(mainEdges.map((edge) => edge.target));
      const outgoing = new Map<string, string[]>();
      for (const edge of mainEdges) outgoing.set(edge.source, [...(outgoing.get(edge.source) ?? []), edge.target]);
      const heads = mainEdges.map((edge) => edge.source).filter((source) => !entered.has(source));
      const order: string[] = [];
      const seen = new Set<string>();
      const walk = (node: string) => {
         if (seen.has(node)) return;
         seen.add(node);
         order.push(node);
         for (const next of outgoing.get(node) ?? []) walk(next);
      };
      for (const head of heads.length > 0 ? heads : [mainEdges[0].source]) walk(head);
      for (const edge of mainEdges) {
         if (!seen.has(edge.source)) walk(edge.source);
         if (!seen.has(edge.target)) walk(edge.target);
      }
      return order;
   })();
   // §6c: every normal-flow scenario becomes a How-it-works item, every drill and recovery a breaks item,
   // in authored order; the default render rides the first normal-flow scenario exactly as before.
   const textByStepIdFor = (scenarioId: string) =>
      Object.fromEntries((view.text_equivalent ?? []).filter((row) => row.scenario_id === scenarioId).map((row) => [row.step_id, row.body]));
   const howItWorks: FlowScenarioModel[] = (view.scenarios ?? [])
      .filter((candidate) => candidate.kind === "normal_flow")
      .map((candidate) => ({ scenarioId: candidate.scenario_id, title: candidate.title, kind: candidate.kind, steps: stepModelsFor(candidate, edgeModels, layout.boxes, sceneEdgesById), textByStepId: textByStepIdFor(candidate.scenario_id) }));
   const breaks: FlowScenarioModel[] = (view.scenarios ?? [])
      .filter((candidate) => candidate.kind === "failure_drill" || candidate.kind === "recovery")
      .map((candidate) => ({ scenarioId: candidate.scenario_id, title: candidate.title, kind: candidate.kind, steps: stepModelsFor(candidate, edgeModels, layout.boxes, sceneEdgesById), textByStepId: textByStepIdFor(candidate.scenario_id) }));
   // The default render reuses the scenario arrays themselves — never a fresh stepModelsFor copy — so
   // every chip object in the model is exactly one object: the canvas normalization below measures and
   // shifts each chip once, and a second scenario's or a drill's chips cannot drift out of the canvas
   // or move twice (integrator, 8084135351).
   const steps: FlowStepModel[] = howItWorks[0]?.steps ?? breaks[0]?.steps ?? [];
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
           return {
              decisionId: decision.decision_id,
              title: decision.title,
              summary: comparison?.chosen ?? null,
              litNodes: decision.component_ids,
              comparison: comparison
                 ? { chosen: comparison.chosen, alternative: comparison.alternative, serves: comparison.serves, costs: comparison.costs, betterWhen: comparison.better_when }
                 : null,
           };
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
   // A withheld what-if capability hides the choice completely — including from the page data — so the
   // questions are not even computed then (integrator, 8078435537); the same when nothing is behind it.
   const whatIf = !isConcept && view.capabilities.what_if ? { questions: whatIfQuestionsFor(view) } : null;
   // The canvas is the extent of everything drawn, never ELK's box extent (integrator P1-1): the
   // orthogonal router runs tens of pixels above, below and beside it, chips sit beside lines at its
   // edge, and a state tag on a top-row box sits 10 px above the box. Measure the boxes, every final
   // line point and every placed chip in every scenario, shift the whole drawing uniformly so the
   // smallest corner lands at the padding, and size the viewBox to the extent plus the padding on every
   // side. The padding covers the stroke, the arrowheads and the tag any box can carry, so nothing is
   // ever clipped.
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
   for (const scenario of [...howItWorks, ...breaks]) for (const step of scenario.steps) for (const chip of step.chips) measureRect(chip);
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
   for (const scenario of [...howItWorks, ...breaks]) for (const step of scenario.steps) for (const chip of step.chips) shiftRect(chip);
   for (const part of Object.values(parts)) for (const chip of part.chips) shiftRect(chip);
   return {
      width: maxX - minX + 2 * CANVAS_PAD,
      height: maxY - minY + 2 * CANVAS_PAD,
      rows: layout.rows,
      boxes,
      edges: [...edgeModels.values()],
      unroutedEdgeIds,
      mainPathNodes,
      steps,
      parts,
      decisions,
      core,
      howItWorks,
      breaks,
      whatIf: whatIf && whatIf.questions.length > 0 ? whatIf : null,
      nodeCount: scene.nodes.length,
      stepCount: steps.length,
   };
}
