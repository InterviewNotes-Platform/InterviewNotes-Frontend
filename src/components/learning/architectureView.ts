import type { ArchitectureInteractionView, CapabilityFlags, Scene } from "./sceneTypes";

/**
 * Defensive narrowing of a served `architecture_interaction` payload (contract v0 §15). Anything unrecognized is
 * treated as absent: the reader then renders the ordinary static Markdown/Mermaid exactly as before. This is the
 * frontend half of the contract's malformed-data rule — publication validation is the backend's job, but the client
 * never trusts it blindly.
 */

const CAPABILITY_KEYS: (keyof CapabilityFlags)[] = [
   "static_diagram",
   "requirement_highlighting",
   "walkthrough",
   "what_if",
   "decision_pins",
   "component_inspector",
   "comparisons",
   "keep_in_view",
   "depth_notes",
];

function isRecord(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null && !Array.isArray(value);
}

const ARCHITECTURE_NODE_KINDS = new Set(["component", "actor", "data_store", "external_service", "boundary"]);
const CONCEPT_NODE_KINDS = new Set([...ARCHITECTURE_NODE_KINDS, "concept", "stage"]);

function validScene(scene: unknown, kind: "architecture_flow" | "concept_flow"): scene is Scene {
   if (!isRecord(scene)) return false;
   const { lanes, nodes, edges } = scene as Record<string, unknown>;
   if (!Array.isArray(lanes) || !Array.isArray(nodes) || !Array.isArray(edges)) return false;
   if (lanes.length < 1 || nodes.length < 2 || edges.length < 1) return false;
   // `concept` and `stage` node kinds are valid only in concept_flow (contract v0 §6); anything outside
   // the kind's vocabulary — including a concept kind in architecture_flow — is malformed transport.
   const nodeKinds = kind === "concept_flow" ? CONCEPT_NODE_KINDS : ARCHITECTURE_NODE_KINDS;
   const laneIds = new Set<string>();
   for (const lane of lanes) {
      if (!isRecord(lane) || typeof lane.lane_id !== "string" || typeof lane.label !== "string" || typeof lane.order !== "number") return false;
      laneIds.add(lane.lane_id);
   }
   const nodeIds = new Set<string>();
   for (const node of nodes) {
      if (!isRecord(node) || typeof node.node_id !== "string" || typeof node.label !== "string" || typeof node.lane_id !== "string") return false;
      if (!laneIds.has(node.lane_id)) return false;
      if (node.kind !== undefined && (typeof node.kind !== "string" || !nodeKinds.has(node.kind))) return false;
      nodeIds.add(node.node_id);
   }
   for (const edge of edges) {
      if (!isRecord(edge) || typeof edge.edge_id !== "string" || typeof edge.source !== "string" || typeof edge.target !== "string") return false;
      if (!nodeIds.has(edge.source) || !nodeIds.has(edge.target) || edge.source === edge.target) return false;
   }
   return true;
}

/**
 * The narrow R1 view of the payload, or null when the payload is absent or not safely renderable.
 * Capabilities missing from the served object read as false — missing data never opens chrome.
 */
const CONCEPT_LAYOUTS = new Set(["graph", "readout", "lanes", "trace"]);

export function architectureView(payload: unknown): ArchitectureInteractionView | null {
   if (!isRecord(payload)) return null;
   // concept_flow requires scene.layout in the four-value vocabulary (contract v0 §6.1). The lanes, readout and
   // trace renderers do not exist yet: those are valid contract shapes, but a figure the frontend cannot render
   // falls back statically — exactly the contract's unsupported-layout outcome — so narrowing yields nothing.
   if (payload.kind === "concept_flow") {
      const layout = isRecord(payload.scene) ? payload.scene.layout : undefined;
      if (typeof layout !== "string" || !CONCEPT_LAYOUTS.has(layout)) return null;
      if (layout !== "graph") return null;
   }
   if (payload.schema !== "educational-interaction@1") return null;
   if (payload.kind !== "architecture_flow" && payload.kind !== "concept_flow") return null;
   if (payload.kind_version !== 1) return null;
   if (typeof payload.title !== "string" || typeof payload.summary !== "string") return null;
   const caps = isRecord(payload.capabilities) ? payload.capabilities : {};
   const servedCapabilities = Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, caps[key] === true])) as unknown as CapabilityFlags;
   // scene.layout is optional for architecture_flow and defaults to graph — v0 has no other architecture
   // layout, so a non-graph layout on an architecture scene is malformed transport and the scene drops.
   const scene =
      validScene(payload.scene, payload.kind as "architecture_flow" | "concept_flow") &&
      (payload.kind === "concept_flow" || !isRecord(payload.scene) || payload.scene.layout === undefined || payload.scene.layout === "graph")
         ? (payload.scene as Scene)
         : undefined;
   const isConcept = payload.kind === "concept_flow";
   // requirement_map, section_focus, decisions, depth_notes and section_checks are absent from concept_flow
   // (contract v0 §6.1); access/capabilities objects are absent from its source and practice_boundary is never
   // learner-facing. A served concept_flow carrying any of them is malformed transport: force-disable each block
   // so it can never turn on chrome v0 does not authorize (the same class as the keep_in_view blocker). depth_notes
   // and section_checks are never parsed for either kind in v0, so nothing here can surface them.
   const requirement_map = isConcept
      ? undefined
      : Array.isArray(payload.requirement_map)
      ? payload.requirement_map.flatMap((row) => {
           if (!isRecord(row) || typeof row.requirement_id !== "string" || !Array.isArray(row.component_ids) || typeof row.trace_note !== "string") return [];
           return [{ requirement_id: row.requirement_id, component_ids: row.component_ids.filter((id): id is string => typeof id === "string"), trace_note: row.trace_note, ...(typeof row.concept_ref === "string" ? { concept_ref: row.concept_ref } : {}) }];
        })
      : undefined;
   const section_focus = isConcept
      ? undefined
      : isRecord(payload.section_focus)
      ? Object.fromEntries(
           Object.entries(payload.section_focus).flatMap(([key, value]) => {
              if (!isRecord(value) || !Array.isArray(value.component_ids) || typeof value.caption !== "string") return [];
              return [[key, { component_ids: value.component_ids.filter((id): id is string => typeof id === "string"), caption: value.caption }]];
           }),
        )
      : undefined;
   const nodeStateValues = new Set(["normal", "taking_traffic", "overloaded", "unavailable", "recovering"]);
   const nodeIds = new Set(scene?.nodes.map((node) => node.node_id) ?? []);
   const edgeIds = new Set(scene?.edges.map((edge) => edge.edge_id) ?? []);
   // scenario IDs and step IDs are unique across the artifact (contract v0 §8): the narrowing relies on that
   // identity alignment to render faithfully, so a collision is malformed transport and the colliding entry
   // drops (first occurrence wins deterministically in authored array order).
   const seenScenarioIds = new Set<string>();
   const seenStepIds = new Set<string>();
   // A recovery scenario follows the drill it answers (contract v0 §6.1) — a drill the reader can actually
   // render: only drills that themselves survive narrowing count, tracked in authored order as scenarios narrow.
   const survivingDrillIds = new Set<string>();
   const scenarios = Array.isArray(payload.scenarios)
      ? payload.scenarios.flatMap((scenario, scenarioIndex) => {
           if (!isRecord(scenario) || typeof scenario.scenario_id !== "string" || typeof scenario.title !== "string" || typeof scenario.purpose !== "string") return [];
           if (seenScenarioIds.has(scenario.scenario_id)) return [];
           seenScenarioIds.add(scenario.scenario_id);
           if (scenario.kind !== "normal_flow" && scenario.kind !== "failure_drill" && scenario.kind !== "recovery") return [];
           // contract v0 §8 allows the recovery kind only for concept_flow; in architecture_flow it is
           // malformed transport and the scenario drops.
           if (scenario.kind === "recovery" && !isConcept) return [];
           // failure_drill carries exactly one failure_or_recovery plain-text field and normal_flow omits it
           // (contract v0 §8); a violation is malformed transport, so the scenario drops.
           if (scenario.kind === "failure_drill" && !(typeof scenario.failure_or_recovery === "string" && scenario.failure_or_recovery.trim().length > 0)) return [];
           if (scenario.kind === "normal_flow" && scenario.failure_or_recovery !== undefined) return [];
           // A recovery scenario follows the drill it answers and is titled "Recovery: …" (contract v0 §6.1);
           // a violation is malformed transport, so the scenario drops.
           if (scenario.kind === "recovery") {
              if (typeof scenario.title !== "string" || !scenario.title.startsWith("Recovery: ")) return [];
              if (!survivingDrillIds.size) return [];
           }
           if (!Array.isArray(scenario.steps) || scenario.steps.length < 1) return [];
           const steps = scenario.steps.flatMap((step) => {
              if (!isRecord(step) || typeof step.step_id !== "string" || typeof step.title !== "string" || typeof step.explanation !== "string") return [];
              // every step has non-empty title and explanation: they are the canonical ordered text for the
              // step (contract v0 §8), and the narrowing may not present an empty canonical row.
              if (step.title.trim().length < 1 || step.explanation.trim().length < 1) return [];
              if (seenStepIds.has(step.step_id)) return [];
              seenStepIds.add(step.step_id);
              if (!Array.isArray(step.active_node_ids) || !Array.isArray(step.active_edge_ids) || !Array.isArray(step.focus_node_ids)) return [];
              const activeNodes = step.active_node_ids.filter((id): id is string => typeof id === "string" && nodeIds.has(id));
              const activeEdges = step.active_edge_ids.filter((id): id is string => typeof id === "string" && edgeIds.has(id));
              const focusNodes = step.focus_node_ids.filter((id): id is string => typeof id === "string" && nodeIds.has(id));
              // A step that names no active node is not renderable as authored (contract v0 §8), so the whole scenario is dropped.
              if (activeNodes.length < 1 || focusNodes.length < 1) return [];
              // focus_node_ids is the narrower semantic focus set and must be a subset of the active-node list (§8).
              if (!focusNodes.every((id) => activeNodes.includes(id))) return [];
              const node_states = isRecord(step.node_states)
                 ? (Object.fromEntries(Object.entries(step.node_states).filter(([id, value]) => nodeIds.has(id) && nodeStateValues.has(value as string))) as Record<string, import("./sceneTypes").SceneNodeState>)
                 : undefined;
              // concept_flow failure labels are authored text of at most three words per node (contract v0 §6.1);
              // anything longer or naming a non-node is not a label the design reviewed, so it drops out.
              const state_labels = isRecord(step.state_labels)
                 ? (Object.fromEntries(
                      Object.entries(step.state_labels).filter(([id, value]) => nodeIds.has(id) && typeof value === "string" && value.trim().split(/\s+/).length <= 3 && value.trim().length > 0),
                   ) as Record<string, string>)
                 : undefined;
              // FE-3L failure labels are authored text: for a concept_flow step, every node whose state is not
              // normal must carry an authored label of at most three words (contract v0 §6.1). A step missing one
              // is malformed transport — the fixed state vocabulary is the architecture_flow design and must not
              // substitute for authored words — so the step drops and takes its scenario with it.
              if (isConcept && node_states) {
                 const unlabeled = Object.entries(node_states).some(([id, state]) => state !== "normal" && !state_labels?.[id]);
                 if (unlabeled) return [];
              }
              return [{
                 step_id: step.step_id,
                 title: step.title,
                 explanation: step.explanation,
                 active_node_ids: activeNodes,
                 active_edge_ids: activeEdges,
                 ...(node_states ? { node_states } : {}),
                 ...(state_labels && Object.keys(state_labels).length ? { state_labels } : {}),
                 focus_node_ids: focusNodes,
              }];
           });
           if (steps.length !== scenario.steps.length) return [];
           if (scenario.kind === "failure_drill") survivingDrillIds.add(scenario.scenario_id);
           return [{
              scenario_id: scenario.scenario_id,
              kind: scenario.kind as "normal_flow" | "failure_drill" | "recovery",
              title: scenario.title,
              purpose: scenario.purpose,
              ...(scenario.kind === "failure_drill" && typeof scenario.failure_or_recovery === "string" ? { failure_or_recovery: scenario.failure_or_recovery } : {}),
              steps,
           }];
        })
      : undefined;
   const text_equivalent = Array.isArray(payload.text_equivalent)
      ? payload.text_equivalent.flatMap((row) => {
           if (!isRecord(row) || typeof row.scenario_id !== "string" || typeof row.step_id !== "string" || typeof row.title !== "string" || typeof row.body !== "string") return [];
           // the presented text rows must be non-empty canonical text (contract v0 §8); an empty row is
           // malformed transport, and the one-to-one exactness below then falls back statically.
           if (row.title.trim().length < 1 || row.body.trim().length < 1) return [];
           return [{ scenario_id: row.scenario_id, step_id: row.step_id, title: row.title, body: row.body }];
        })
      : undefined;
   // text_equivalent is one-to-one with scenario steps in the same order, each row's title equal to its step's
   // (contract v0 §8): anything missing, extra or mismatched is malformed transport, so the scenarios fall back
   // statically rather than render narrowed. Rows pair against the SURVIVING scenarios: rows that reference a
   // dropped scenario drop with it, so one malformed scenario cannot silence sibling scenarios that render
   // faithfully — the exactness itself is unchanged for everything that survives.
   const survivingKeys = new Set((scenarios ?? []).flatMap((scenario) => scenario.steps.map((step) => `${scenario.scenario_id}/${step.step_id}`)));
   const survivingRows = (text_equivalent ?? []).filter((row) => survivingKeys.has(`${row.scenario_id}/${row.step_id}`));
   // Exactness is an artifact-level invariant (contract v0 §8): a row that names no served scenario/step at
   // all is malformed transport the backend validator rejects, so nothing renders. Rows pairing with
   // served-but-dropped scenarios are valid pairings — they drop with their scenario for rendering only.
   const servedKeys = new Set(
      (Array.isArray(payload.scenarios) ? payload.scenarios : []).flatMap((scenario) =>
         isRecord(scenario) && typeof scenario.scenario_id === "string" && Array.isArray(scenario.steps)
            ? scenario.steps.flatMap((step) => (isRecord(step) && typeof step.step_id === "string" ? [`${scenario.scenario_id}/${step.step_id}`] : []))
            : [],
      ),
   );
   const allRowsServed = (text_equivalent ?? []).every((row) => servedKeys.has(`${row.scenario_id}/${row.step_id}`));
   const stepPairs = (scenarios ?? []).flatMap((scenario) => scenario.steps.map((step) => `${scenario.scenario_id}/${step.step_id}/${step.title}`));
   const textPairs = survivingRows.map((row) => `${row.scenario_id}/${row.step_id}/${row.title}`);
   const textExact = allRowsServed && stepPairs.length > 0 && stepPairs.length === textPairs.length && stepPairs.every((pair, index) => pair === textPairs[index]);
   const scenariosOut = textExact && scenarios?.length ? scenarios : undefined;
   const textEquivalentOut = textExact ? survivingRows : undefined;
   const parameters = narrowParameters(payload.parameters, nodeIds);
   const parameter_outcomes = narrowOutcomes(payload.parameter_outcomes);
   const component_inspector = narrowInspector(payload.component_inspector, nodeIds, payload.kind === "concept_flow");
   const decisions = isConcept ? undefined : narrowDecisions(payload.decisions, nodeIds);
   // §6.1 comparisons carry no decision and use a concept shape this slice does not implement; the
   // architecture-shaped narrowing must never activate comparison chrome for a concept flow.
   const comparisons = isConcept ? undefined : narrowComparisons(payload.comparisons);
   // concept_flow serves no capabilities object (contract v0 §15): missing booleans must not read as denial —
   // feature availability is the presence of the corresponding narrowed data blocks. architecture_flow keeps
   // its explicit server booleans.
   const capabilities: CapabilityFlags =
      payload.kind === "concept_flow"
         ? {
              static_diagram: Boolean(scene),
              requirement_highlighting: Boolean(requirement_map?.length),
              walkthrough: Boolean(scenariosOut?.length),
              what_if: Boolean(parameters?.length && parameter_outcomes?.length),
              decision_pins: Boolean(decisions?.length),
              component_inspector: Boolean(component_inspector?.length),
              comparisons: Boolean(comparisons?.length),
              // keep_in_view has no data block and no concept_flow contract basis in v0 (specs#433): never the dock.
              keep_in_view: false,
              depth_notes: false,
           }
         : servedCapabilities;
   return {
      schema: "educational-interaction@1",
      ...(typeof payload.interaction_id === "string" && payload.interaction_id.length > 0 ? { interaction_id: payload.interaction_id } : {}),
      ...(typeof payload.owner_type === "string" && payload.owner_type.length > 0 ? { owner_type: payload.owner_type } : {}),
      ...(typeof payload.owner_id === "string" && payload.owner_id.length > 0 ? { owner_id: payload.owner_id } : {}),
      kind: payload.kind,
      kind_version: 1,
      title: payload.title,
      summary: payload.summary,
      capabilities,
      scene,
      requirement_map,
      section_focus,
      scenarios: scenariosOut,
      text_equivalent: textEquivalentOut,
      parameters,
      parameter_outcomes,
      component_inspector,
      decisions,
      comparisons,
      ...(narrowFallback(payload) ?? {}),
   };
}

/**
 * The concept_flow ownership/anchor pair, kept only when internally consistent (v0 §6.1): `owning_section_id` is
 * required, `fallback.section_id` must equal it, and exactly one zero-based ordinal is present. Anything else drops
 * the anchor — the payload may still render as an unanchored static card nowhere, which is to say it renders nothing.
 */
function narrowFallback(payload: Record<string, unknown>): { owning_section_id: string; fallback: NonNullable<ArchitectureInteractionView["fallback"]> } | null {
   if (payload.kind !== "concept_flow") return null;
   if (typeof payload.owning_section_id !== "string" || payload.owning_section_id.length < 1) return null;
   const fallback = payload.fallback;
   if (!isRecord(fallback) || fallback.section_id !== payload.owning_section_id) return null;
   const mermaid = typeof fallback.mermaid_index === "number" && Number.isInteger(fallback.mermaid_index) && fallback.mermaid_index >= 0 ? fallback.mermaid_index : undefined;
   const table = typeof fallback.table_index === "number" && Number.isInteger(fallback.table_index) && fallback.table_index >= 0 ? fallback.table_index : undefined;
   if ((mermaid === undefined) === (table === undefined)) return null;
   return { owning_section_id: payload.owning_section_id, fallback: { section_id: payload.owning_section_id, ...(mermaid !== undefined ? { mermaid_index: mermaid } : {}), ...(table !== undefined ? { table_index: table } : {}) } };
}

/**
 * The served transport shape (contract v0 §15): `educational_interactions` is an array — at most one element for
 * a Problem, up to four for a Lesson/Knowledge item, in fallback-anchor document order. Absence, a non-array or
 * an empty array means static Markdown only; malformed elements drop out individually rather than poisoning the
 * well-formed ones, and their figures fall back statically.
 */
export function architectureViews(payload: unknown): ArchitectureInteractionView[] {
   if (!Array.isArray(payload)) return [];
   return payload.flatMap((element) => {
      const view = architectureView(element);
      return view ? [view] : [];
   });
}

function stringArray(value: unknown): string[] {
   return Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string" && entry.length > 0) : [];
}

function narrowParameters(value: unknown, nodeIds: ReadonlySet<string>) {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((parameter) => {
      if (!isRecord(parameter) || typeof parameter.parameter_id !== "string" || typeof parameter.label !== "string" || typeof parameter.description !== "string" || typeof parameter.default_stop_id !== "string") return [];
      if (!Array.isArray(parameter.stops) || parameter.stops.length < 2) return [];
      const stops = parameter.stops.flatMap((stop) => {
         if (!isRecord(stop) || typeof stop.stop_id !== "string" || typeof stop.label !== "string") return [];
         // The authored question rides the stop; a missing or empty one falls back to the label downstream.
         const question = typeof stop.question === "string" && stop.question.trim().length > 0 ? stop.question : undefined;
         return [{ stop_id: stop.stop_id, label: stop.label, ...(question ? { question } : {}) }];
      });
      if (stops.length !== parameter.stops.length || !stops.some((stop) => stop.stop_id === parameter.default_stop_id)) return [];
      return [{
         parameter_id: parameter.parameter_id,
         label: parameter.label,
         description: parameter.description,
         default_stop_id: parameter.default_stop_id,
         badge_node_ids: stringArray(parameter.badge_node_ids).filter((id) => nodeIds.has(id)),
         stops,
      }];
   });
   return rows.length ? rows : undefined;
}

function narrowOutcomes(value: unknown) {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((row) => {
      if (!isRecord(row) || !isRecord(row.combination) || typeof row.outcome !== "string" || !Array.isArray(row.deltas)) return [];
      const combination = Object.fromEntries(Object.entries(row.combination).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
      const deltas = row.deltas.flatMap((delta) => {
         if (!isRecord(delta) || typeof delta.label !== "string") return [];
         if (delta.direction !== "increases" && delta.direction !== "decreases" && delta.direction !== "stays_flat") return [];
         const magnitude = delta.magnitude === "small" || delta.magnitude === "moderate" || delta.magnitude === "large" ? (delta.magnitude as "small" | "moderate" | "large") : undefined;
         return [{ label: delta.label, direction: delta.direction as "increases" | "decreases" | "stays_flat", ...(magnitude ? { magnitude } : {}) }];
      });
      return [{ combination, outcome: row.outcome, deltas }];
   });
   return rows.length ? rows : undefined;
}

function narrowInspector(value: unknown, nodeIds: ReadonlySet<string>, conceptFlow = false) {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((row) => {
      if (!isRecord(row) || typeof row.node_id !== "string" || !nodeIds.has(row.node_id) || typeof row.responsibility !== "string") return [];
      const failure_modes = stringArray(row.failure_modes);
      // concept_flow (contract v0 §6.1): `scales_with` and `failure_modes` only — interfaces and linked
      // decisions are absent from the shape. architecture_flow keeps its non-empty interfaces rule.
      if (conceptFlow) {
         const scales_with = stringArray(row.scales_with);
         if (!scales_with.length || scales_with.length > 3 || !failure_modes.length || failure_modes.length > 3) return [];
         return [{ node_id: row.node_id, responsibility: row.responsibility, interfaces: [], failure_modes, linked_decision_ids: [], scales_with }];
      }
      const interfaces = stringArray(row.interfaces);
      const linked_decision_ids = stringArray(row.linked_decision_ids);
      if (!interfaces.length || !failure_modes.length) return [];
      return [{ node_id: row.node_id, responsibility: row.responsibility, interfaces, failure_modes, linked_decision_ids }];
   });
   // concept_flow: when present, the inspector has exactly one row per graph node (contract v0 §6.1) —
   // a partial or duplicated inspector is malformed transport, not a narrower one.
   if (conceptFlow) {
      const covered = new Set(rows.map((row) => row.node_id));
      if (covered.size !== rows.length || rows.length !== nodeIds.size || ![...nodeIds].every((id) => covered.has(id))) return undefined;
   }
   return rows.length ? rows : undefined;
}

function narrowDecisions(value: unknown, nodeIds: ReadonlySet<string>) {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((row) => {
      if (!isRecord(row) || typeof row.decision_id !== "string" || typeof row.title !== "string" || typeof row.section_key !== "string") return [];
      const component_ids = stringArray(row.component_ids).filter((id) => nodeIds.has(id));
      if (!component_ids.length) return [];
      return [{ decision_id: row.decision_id, title: row.title, component_ids, section_key: row.section_key }];
   });
   return rows.length ? rows : undefined;
}

function narrowComparisons(value: unknown) {
   if (!Array.isArray(value)) return undefined;
   const rows = value.flatMap((row) => {
      if (!isRecord(row) || typeof row.comparison_id !== "string" || typeof row.decision_id !== "string") return [];
      for (const key of ["chosen", "alternative", "serves", "costs", "better_when"] as const) if (typeof row[key] !== "string") return [];
      return [{ comparison_id: row.comparison_id, decision_id: row.decision_id, chosen: row.chosen as string, alternative: row.alternative as string, serves: row.serves as string, costs: row.costs as string, better_when: row.better_when as string }];
   });
   return rows.length ? rows : undefined;
}
