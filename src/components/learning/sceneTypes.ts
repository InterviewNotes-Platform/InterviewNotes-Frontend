/**
 * The served shape of the shared learning architecture interaction contract v0 (specs
 * `content-library/diagrams/worked-design-architecture-interaction-v0.md`, revision cc9f74d2).
 * This is the shape after the server-side transform: the author-facing `access` object is replaced
 * by effective `capabilities` booleans, disallowed capability data is already omitted, and section-check
 * correctness/feedback is stripped. The renderer trusts nothing else: unknown or malformed data falls
 * back to the static Mermaid/text representation.
 */

export type SceneNodeKind = "component" | "actor" | "data_store" | "external_service" | "boundary" | "concept" | "stage";
export type SceneNodeState = "normal" | "taking_traffic" | "overloaded" | "unavailable" | "recovering";
export type SceneEdgeDirection = "forward" | "bidirectional";
export type SceneEdgeSemantics = "data" | "control" | "event" | "feedback" | "dependency";

export interface SceneLane {
   lane_id: string;
   label: string;
   order: number;
}

export interface SceneNode {
   node_id: string;
   label: string;
   lane_id: string;
   kind: SceneNodeKind;
   initial_state: SceneNodeState;
}

export interface SceneEdge {
   edge_id: string;
   source: string;
   target: string;
   direction: SceneEdgeDirection;
   semantics: SceneEdgeSemantics;
   label?: string;
}

export interface Scene {
   lanes: SceneLane[];
   nodes: SceneNode[];
   edges: SceneEdge[];
}

export interface RequirementMapRow {
   requirement_id: string;
   component_ids: string[];
   concept_ref?: string;
   trace_note: string;
}

export interface SectionFocusEntry {
   component_ids: string[];
   caption: string;
}

export type SectionFocus = Record<string, SectionFocusEntry>;

export interface ScenarioStep {
   step_id: string;
   title: string;
   explanation: string;
   active_node_ids: string[];
   active_edge_ids: string[];
   node_states?: Record<string, SceneNodeState>;
   /** concept_flow authored failure labels (contract v0 §6.1): per-node text of at most three words, replacing the fixed vocabulary. */
   state_labels?: Record<string, string>;
   focus_node_ids: string[];
}

export interface Scenario {
   scenario_id: string;
   kind: "normal_flow" | "failure_drill" | "recovery";
   title: string;
   purpose: string;
   failure_or_recovery?: string;
   steps: ScenarioStep[];
}

export interface CapabilityFlags {
   static_diagram: boolean;
   requirement_highlighting: boolean;
   walkthrough: boolean;
   what_if: boolean;
   decision_pins: boolean;
   component_inspector: boolean;
   comparisons: boolean;
   keep_in_view: boolean;
   depth_notes: boolean;
}

/** The slices of a served interaction payload the R1 canvas/snapshot/highlighting renderer reads. */

/** The complete ordered text of one step, one-to-one with the authored steps (contract v0 §8). */
export interface TextEquivalentRow {
   scenario_id: string;
   step_id: string;
   title: string;
   body: string;
}


export interface ParameterStop {
   stop_id: string;
   label: string;
   /** The authored learner-facing question for this stop (RD-1 §6c); absent stops fall back to the label. */
   question?: string;
}

export interface Parameter {
   parameter_id: string;
   label: string;
   description: string;
   default_stop_id: string;
   badge_node_ids: string[];
   stops: ParameterStop[];
}

export interface OutcomeDelta {
   label: string;
   direction: "increases" | "decreases" | "stays_flat";
   magnitude?: "small" | "moderate" | "large";
}

export interface ParameterOutcome {
   combination: Record<string, string>;
   outcome: string;
   deltas: OutcomeDelta[];
}

export interface InspectorRow {
   node_id: string;
   responsibility: string;
   interfaces: string[];
   failure_modes: string[];
   linked_decision_ids: string[];
   /** concept_flow shape (contract v0 §6.1): what the concept or stage scales with, 1-3 authored strings. */
   scales_with?: string[];
}

export interface Decision {
   decision_id: string;
   title: string;
   component_ids: string[];
   section_key: string;
}

export interface Comparison {
   comparison_id: string;
   decision_id: string;
   chosen: string;
   alternative: string;
   serves: string;
   costs: string;
   better_when: string;
}

export interface ArchitectureInteractionView {
   schema: string;
   /** The contract's unique interaction identifier, when the payload carries a well-formed one. */
   interaction_id?: string;
   /** The served owner identity, kept when present so draw-from-memory can create its exact pin. */
   owner_type?: string;
   owner_id?: string;
   kind: "architecture_flow" | "concept_flow";
   kind_version: number;
   title: string;
   summary: string;
   capabilities: CapabilityFlags;
   scene?: Scene;
   requirement_map?: RequirementMapRow[];
   section_focus?: SectionFocus;
   scenarios?: Scenario[];
   text_equivalent?: TextEquivalentRow[];
   parameters?: Parameter[];
   parameter_outcomes?: ParameterOutcome[];
   component_inspector?: InspectorRow[];
   decisions?: Decision[];
   comparisons?: Comparison[];
   /** concept_flow identity/anchor fields (v0 §6.1): which authored section owns the figure and which static fence or table it enhances. */
   owning_section_id?: string;
   fallback?: { section_id: string; mermaid_index?: number; table_index?: number };
}

/** Scene node-state labels are text, never color alone (approved FE-3R §5). */
export const NODE_STATE_LABEL: Record<SceneNodeState, string | null> = {
   normal: null,
   taking_traffic: "Taking traffic",
   overloaded: "Overloaded",
   unavailable: "Unavailable",
   recovering: "Recovering",
};

export function sceneTextDescription(scene: Scene): string {
   const lanes = [...scene.lanes].sort((a, b) => a.order - b.order);
   const nodeLane = new Map(scene.nodes.map((n) => [n.node_id, n]));
   const parts: string[] = [];
   for (const lane of lanes) {
      const nodes = scene.nodes.filter((n) => n.lane_id === lane.lane_id);
      if (nodes.length) parts.push(`${lane.label}: ${nodes.map((n) => n.label).join(", ")}.`);
   }
   const flows = scene.edges.map((e) => {
      const source = nodeLane.get(e.source)?.label ?? e.source;
      const target = nodeLane.get(e.target)?.label ?? e.target;
      return `${source} to ${target}${e.label ? ` (${e.label})` : ""}`;
   });
   if (flows.length) parts.push(`Flows: ${flows.join("; ")}.`);
   return parts.join(" ");
}

/** The anchor id of the architecture card in High-level design; snapshots and the highlight scroll target point here. */
export const ARCHITECTURE_CARD_ID = "architecture-card";

/**
 * The card's document id: unique per interaction so a Lesson's up-to-four figures never duplicate one (v0 §15).
 * Falls back to the historical constant for payloads without an interaction id (the Problem fixture era).
 */
export function cardHtmlId(view: ArchitectureInteractionView): string {
   if (!view.interaction_id) return ARCHITECTURE_CARD_ID;
   const slug = view.interaction_id.replace(/[^A-Za-z0-9_-]+/g, "-");
   return `${ARCHITECTURE_CARD_ID}-${slug}`;
}
