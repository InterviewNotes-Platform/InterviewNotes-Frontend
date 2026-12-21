"use client";

import { useState } from "react";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { FlowTransport, useWalkthrough } from "./FlowTransport";
import { ComponentInspector, ParameterExplorer, TradeoffComparison } from "./WhatIfExplorer";
import { useInteraction } from "./interactionContext";
import { ARCHITECTURE_CARD_ID, NODE_STATE_LABEL, sceneTextDescription, type ArchitectureInteractionView, type Scenario } from "./sceneTypes";

type CardTab = "walkthrough" | "what_if" | "decisions";

/**
 * The architecture card home in High-level design (approved FE-3R §3 item 4/§5): Walkthrough, What-if and
 * Decisions tabs, each present only when its capability and data are served — never empty chrome. R1 static
 * diagram and requirement highlighting are the base state; the inspector opens from component selection.
 * Receives only plain serializable data across the server boundary.
 */
export function ArchitectureCard({ view }: { view: ArchitectureInteractionView }) {
   const interaction = useInteraction();
   const scenarios = view.capabilities.walkthrough ? view.scenarios ?? [] : [];
   const [scenarioId, setScenarioId] = useState<string | null>(null);
   const scenario = scenarios.find((candidate) => candidate.scenario_id === scenarioId) ?? scenarios.find((candidate) => candidate.kind === "normal_flow") ?? scenarios[0];
   const walkthrough = useWalkthrough(scenario);
   const [inspectorNodeId, setInspectorNodeId] = useState<string | null>(null);
   const hasWhatIf = view.capabilities.what_if && (view.parameters?.length ?? 0) > 0;
   const hasDecisions = view.capabilities.decision_pins && (view.decisions?.length ?? 0) > 0;
   const tabs: CardTab[] = [...(scenario ? (["walkthrough"] as const) : []), ...(hasWhatIf ? (["what_if"] as const) : []), ...(hasDecisions ? (["decisions"] as const) : [])];
   const [tab, setTab] = useState<CardTab>("walkthrough");
   const activeTab = tabs.includes(tab) ? tab : tabs[0];
   // Changing scenario resets playback to that scenario's start, never carrying state across (contract playback semantics).
   const selectScenario = (next: Scenario) => {
      setScenarioId(next.scenario_id);
      walkthrough.restart();
      setInspectorNodeId(null);
   };
   if (!view.scene) return null;
   const trace = interaction?.activeRequirement ? view.requirement_map?.find((row) => row.requirement_id === interaction.activeRequirement) : undefined;
   const highlightedNodeIds = trace ? trace.component_ids : null;
   const step = activeTab === "walkthrough" && scenario && walkthrough.stepIndex >= 0 ? scenario.steps[walkthrough.stepIndex] : null;
   const nodeStates = step
      ? scenario!.steps.slice(0, walkthrough.stepIndex + 1).reduce<Record<string, import("./sceneTypes").SceneNodeState>>((accumulated, current) => ({ ...accumulated, ...(current.node_states ?? {}) }), {})
      : null;
   const textRows = scenario ? (view.text_equivalent ?? []).filter((row) => row.scenario_id === scenario.scenario_id) : [];
   const stateLabels = nodeStates
      ? Object.entries(nodeStates).flatMap(([nodeId, state]) => {
           const label = NODE_STATE_LABEL[state];
           const node = view.scene?.nodes.find((candidate) => candidate.node_id === nodeId);
           return label && node ? [`${node.label}: ${label}`] : [];
        })
      : [];
   const inspectorRow = view.capabilities.component_inspector && inspectorNodeId ? view.component_inspector?.find((row) => row.node_id === inspectorNodeId) ?? null : null;
   const nodeLabel = (nodeId: string): string => view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   const selectable = Boolean(view.capabilities.component_inspector && view.component_inspector?.length);
   return (
      <section id={ARCHITECTURE_CARD_ID} aria-labelledby="architecture-card-heading" className="my-8 scroll-mt-48 rounded-xl border border-border bg-card p-4 md:p-5">
         <p className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Architecture</p>
         <h3 id="architecture-card-heading" className="m-0 text-subsection text-balance">
            {view.title}
         </h3>
         <p className="mt-1 mb-4 text-supporting text-muted-foreground">{view.summary}</p>
         {tabs.length > 1 ? (
            <div role="tablist" aria-label="Architecture views" className="mb-3 flex flex-wrap gap-1 border-b border-border">
               {tabs.map((candidate) => (
                  <button
                     key={candidate}
                     role="tab"
                     aria-selected={activeTab === candidate}
                     onClick={() => setTab(candidate)}
                     className={`min-h-11 rounded-t-md px-3 text-supporting font-medium transition-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${activeTab === candidate ? "text-foreground underline underline-offset-8" : "text-muted-foreground hover:text-foreground"}`}
                  >
                     {candidate === "walkthrough" ? "Walkthrough" : candidate === "what_if" ? "What-if" : "Decisions"}
                  </button>
               ))}
            </div>
         ) : null}
         {scenarios.length > 1 && activeTab === "walkthrough" ? (
            <div className="mb-3 flex flex-wrap gap-1" role="group" aria-label="Scenarios">
               {scenarios.map((candidate) => (
                  <button
                     key={candidate.scenario_id}
                     type="button"
                     aria-pressed={scenario?.scenario_id === candidate.scenario_id}
                     onClick={() => selectScenario(candidate)}
                     className={`inline-flex min-h-11 items-center rounded-md border px-3 text-supporting font-medium transition-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${scenario?.scenario_id === candidate.scenario_id ? "border-foreground/60 bg-foreground/10 text-foreground" : "border-border text-muted-foreground hover:border-foreground/40"}`}
                  >
                     {candidate.kind === "failure_drill" ? `What if: ${candidate.title}` : candidate.title}
                  </button>
               ))}
            </div>
         ) : null}
         {scenario && activeTab === "walkthrough" && scenario.kind === "failure_drill" && scenario.failure_or_recovery ? <p className="m-0 mb-2 text-supporting text-muted-foreground">{scenario.failure_or_recovery}</p> : null}
         <ArchitectureCanvas
            scene={view.scene}
            highlight={{ nodeIds: highlightedNodeIds }}
            activeEdgeIds={step?.active_edge_ids ?? null}
            activeNodeIds={step?.active_node_ids ?? null}
            nodeStates={nodeStates}
            onSelectNode={selectable ? (nodeId) => setInspectorNodeId((current) => (current === nodeId ? null : nodeId)) : undefined}
            selectedNodeId={inspectorNodeId}
            ariaLabel={sceneTextDescription(view.scene)}
            className="mt-2"
         />
         {inspectorRow ? <ComponentInspector row={inspectorRow} decisions={view.decisions ?? []} nodeLabel={nodeLabel} onClose={() => setInspectorNodeId(null)} /> : null}
         {activeTab === "walkthrough" && scenario ? <FlowTransport scenario={scenario} textRows={textRows} walkthrough={walkthrough} stateLabels={stateLabels} /> : null}
         {activeTab === "what_if" && hasWhatIf ? <ParameterExplorer parameters={view.parameters!} outcomes={view.parameter_outcomes ?? []} /> : null}
         {activeTab === "decisions" && hasDecisions ? (
            <div className="mt-3 space-y-3">
               {(view.decisions ?? []).map((decision) => {
                  const comparison = view.comparisons?.find((candidate) => candidate.decision_id === decision.decision_id);
                  return comparison ? <TradeoffComparison key={decision.decision_id} comparison={comparison} decision={decision} /> : null;
               })}
            </div>
         ) : null}
      </section>
   );
}
