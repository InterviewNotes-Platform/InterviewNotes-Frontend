"use client";

import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { FlowTransport, useWalkthrough } from "./FlowTransport";
import { useInteraction } from "./interactionContext";
import { ARCHITECTURE_CARD_ID, sceneTextDescription, type ArchitectureInteractionView , NODE_STATE_LABEL } from "./sceneTypes";

/**
 * The architecture card home in High-level design (approved FE-3R §3 item 4). R1 renders the static enhanced
 * diagram with requirement highlighting; R2 adds the walkthrough transport when the payload carries scenarios
 * and the capability is served. The What-if/Decisions tabs arrive with R3 as their capabilities land, and a
 * design only ever shows the capabilities its data has — never empty chrome. Receives only plain serializable
 * data across the server boundary; the highlight state is read from the provider island.
 */
export function ArchitectureCard({ view }: { view: ArchitectureInteractionView }) {
   const interaction = useInteraction();
   const scenario = view.capabilities.walkthrough ? view.scenarios?.find((candidate) => candidate.kind === "normal_flow") ?? view.scenarios?.[0] : undefined;
   const walkthrough = useWalkthrough(scenario);
   if (!view.scene) return null;
   const trace = interaction?.activeRequirement ? view.requirement_map?.find((row) => row.requirement_id === interaction.activeRequirement) : undefined;
   const highlightedNodeIds = trace ? trace.component_ids : null;
   const step = scenario && walkthrough.stepIndex >= 0 ? scenario.steps[walkthrough.stepIndex] : null;
   // Playback semantics (contract v0, ca925f7): node states are cumulative within one scenario — a step overrides
   // only the nodes it names, omitted nodes keep their prior state, and restart returns to the scene's base state.
   const nodeStates = scenario && walkthrough.stepIndex >= 0
      ? scenario.steps.slice(0, walkthrough.stepIndex + 1).reduce<Record<string, import("./sceneTypes").SceneNodeState>>((accumulated, current) => ({ ...accumulated, ...(current.node_states ?? {}) }), {})
      : null;
   const textRows = scenario ? (view.text_equivalent ?? []).filter((row) => row.scenario_id === scenario.scenario_id) : [];
   const stateLabels = nodeStates
      ? Object.entries(nodeStates).flatMap(([nodeId, state]) => {
           const label = NODE_STATE_LABEL[state];
           const node = view.scene?.nodes.find((candidate) => candidate.node_id === nodeId);
           return label && node ? [`${node.label}: ${label}`] : [];
        })
      : [];
   return (
      <section id={ARCHITECTURE_CARD_ID} aria-labelledby="architecture-card-heading" className="my-8 scroll-mt-48 rounded-xl border border-border bg-card p-4 md:p-5">
         <p className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Architecture</p>
         <h3 id="architecture-card-heading" className="m-0 text-subsection text-balance">
            {view.title}
         </h3>
         <p className="mt-1 mb-4 text-supporting text-muted-foreground">{view.summary}</p>
         <ArchitectureCanvas scene={view.scene} highlight={{ nodeIds: highlightedNodeIds }} activeEdgeIds={step?.active_edge_ids ?? null} activeNodeIds={step?.active_node_ids ?? null} nodeStates={nodeStates ?? null} ariaLabel={sceneTextDescription(view.scene)} className="mt-2" />
         {scenario ? <FlowTransport scenario={scenario} textRows={textRows} walkthrough={walkthrough} stateLabels={stateLabels} /> : null}
      </section>
   );
}
