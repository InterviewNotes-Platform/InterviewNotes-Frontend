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

function validScene(scene: unknown): scene is Scene {
   if (!isRecord(scene)) return false;
   const { lanes, nodes, edges } = scene as Record<string, unknown>;
   if (!Array.isArray(lanes) || !Array.isArray(nodes) || !Array.isArray(edges)) return false;
   if (lanes.length < 1 || nodes.length < 2 || edges.length < 1) return false;
   const laneIds = new Set<string>();
   for (const lane of lanes) {
      if (!isRecord(lane) || typeof lane.lane_id !== "string" || typeof lane.label !== "string" || typeof lane.order !== "number") return false;
      laneIds.add(lane.lane_id);
   }
   const nodeIds = new Set<string>();
   for (const node of nodes) {
      if (!isRecord(node) || typeof node.node_id !== "string" || typeof node.label !== "string" || typeof node.lane_id !== "string") return false;
      if (!laneIds.has(node.lane_id)) return false;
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
export function architectureView(payload: unknown): ArchitectureInteractionView | null {
   if (!isRecord(payload)) return null;
   if (payload.schema !== "educational-interaction@1") return null;
   if (payload.kind !== "architecture_flow" && payload.kind !== "concept_flow") return null;
   if (payload.kind_version !== 1) return null;
   if (typeof payload.title !== "string" || typeof payload.summary !== "string") return null;
   const caps = isRecord(payload.capabilities) ? payload.capabilities : {};
   const capabilities = Object.fromEntries(CAPABILITY_KEYS.map((key) => [key, caps[key] === true])) as unknown as CapabilityFlags;
   const scene = validScene(payload.scene) ? payload.scene : undefined;
   const requirement_map = Array.isArray(payload.requirement_map)
      ? payload.requirement_map.flatMap((row) => {
           if (!isRecord(row) || typeof row.requirement_id !== "string" || !Array.isArray(row.component_ids) || typeof row.trace_note !== "string") return [];
           return [{ requirement_id: row.requirement_id, component_ids: row.component_ids.filter((id): id is string => typeof id === "string"), trace_note: row.trace_note, ...(typeof row.concept_ref === "string" ? { concept_ref: row.concept_ref } : {}) }];
        })
      : undefined;
   const section_focus = isRecord(payload.section_focus)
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
   const scenarios = Array.isArray(payload.scenarios)
      ? payload.scenarios.flatMap((scenario) => {
           if (!isRecord(scenario) || typeof scenario.scenario_id !== "string" || typeof scenario.title !== "string" || typeof scenario.purpose !== "string") return [];
           if (scenario.kind !== "normal_flow" && scenario.kind !== "failure_drill") return [];
           if (!Array.isArray(scenario.steps) || scenario.steps.length < 1) return [];
           const steps = scenario.steps.flatMap((step) => {
              if (!isRecord(step) || typeof step.step_id !== "string" || typeof step.title !== "string" || typeof step.explanation !== "string") return [];
              if (!Array.isArray(step.active_node_ids) || !Array.isArray(step.active_edge_ids) || !Array.isArray(step.focus_node_ids)) return [];
              const activeNodes = step.active_node_ids.filter((id): id is string => typeof id === "string" && nodeIds.has(id));
              const activeEdges = step.active_edge_ids.filter((id): id is string => typeof id === "string" && edgeIds.has(id));
              const focusNodes = step.focus_node_ids.filter((id): id is string => typeof id === "string" && nodeIds.has(id));
              // A step that names no active node is not renderable as authored (contract v0 §8), so the whole scenario is dropped.
              if (activeNodes.length < 1 || focusNodes.length < 1) return [];
              const node_states = isRecord(step.node_states)
                 ? (Object.fromEntries(Object.entries(step.node_states).filter(([id, value]) => nodeIds.has(id) && nodeStateValues.has(value as string))) as Record<string, import("./sceneTypes").SceneNodeState>)
                 : undefined;
              return [{ step_id: step.step_id, title: step.title, explanation: step.explanation, active_node_ids: activeNodes, active_edge_ids: activeEdges, ...(node_states ? { node_states } : {}), focus_node_ids: focusNodes }];
           });
           if (steps.length !== scenario.steps.length) return [];
           return [{
              scenario_id: scenario.scenario_id,
              kind: scenario.kind as "normal_flow" | "failure_drill",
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
           return [{ scenario_id: row.scenario_id, step_id: row.step_id, title: row.title, body: row.body }];
        })
      : undefined;
   return {
      schema: "educational-interaction@1",
      kind: payload.kind,
      kind_version: 1,
      title: payload.title,
      summary: payload.summary,
      capabilities,
      scene,
      requirement_map,
      section_focus,
      scenarios: scenarios?.length ? scenarios : undefined,
      text_equivalent,
   };
}
