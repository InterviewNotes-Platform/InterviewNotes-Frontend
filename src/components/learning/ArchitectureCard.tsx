"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { DiagramDock } from "./DiagramDock";
import { FlowTransport, useWalkthrough } from "./FlowTransport";
import { ComponentInspector, ParameterExplorer, TradeoffComparison, defaultParameterSelection, type ParameterSelection } from "./WhatIfExplorer";
import { useInteraction } from "./interactionContext";
import { NODE_STATE_LABEL, sceneTextDescription, type ArchitectureInteractionView, type Scenario , cardHtmlId} from "./sceneTypes";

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
   const tabRefs = useRef(new Map<CardTab, HTMLButtonElement>());
   const activeTab = tabs.includes(tab) ? tab : tabs[0];
   // A single view has no tablist, so its content is plain content — never a dangling tabpanel reference.
   const tabbed = tabs.length > 1;
   // Changing scenario resets playback to that scenario's start, never carrying state across (contract playback semantics).
   const selectScenario = (next: Scenario) => {
      // Reselecting the running scenario is a no-op: it must not reset playback or close the inspector.
      if (next.scenario_id === scenario?.scenario_id) return;
      setScenarioId(next.scenario_id);
      walkthrough.restart();
      setInspectorNodeId(null);
   };
   // Playback never advances while the walkthrough is hidden behind another tab: the steps are the
   // teaching, so they only play where they can be seen.
   const pausePlayback = walkthrough.pause;
   useEffect(() => {
      if (activeTab !== "walkthrough") pausePlayback();
   }, [activeTab, pausePlayback]);
   const [selection, setSelection] = useState<ParameterSelection>(() => defaultParameterSelection(view.capabilities.what_if ? (view.parameters ?? []) : []));
   // Decision pins are derived from decisions[].component_ids in array order — never separate pin data.
   // Only decisions that render in the Decisions tab are pinned: a decision without its comparison renders
   // no card (malformed data is omitted, never half-shown), so a pin for it would dangle without a title.
   const renderedDecisions = useMemo(
      () => (view.decisions ?? []).filter((decision) => view.comparisons?.some((candidate) => candidate.decision_id === decision.decision_id)),
      [view.decisions, view.comparisons],
   );
   const decisionPins = useMemo(() => {
      if (!view.capabilities.decision_pins) return null;
      const pins: Record<string, number[]> = {};
      renderedDecisions.forEach((decision, index) => {
         for (const nodeId of decision.component_ids) (pins[nodeId] ??= []).push(index + 1);
      });
      return Object.keys(pins).length ? pins : null;
   }, [view.capabilities.decision_pins, renderedDecisions]);
   // Parameter badges name the affected component's current stop in authored words, so the canvas shows
   // exactly what the explorer controls — nothing computed.
   const parameterBadges = useMemo(() => {
      if (!view.capabilities.what_if) return null;
      const badges: Record<string, string[]> = {};
      for (const parameter of view.parameters ?? []) {
         const stop = parameter.stops.find((candidate) => candidate.stop_id === selection[parameter.parameter_id]);
         if (!stop) continue;
         for (const nodeId of parameter.badge_node_ids) (badges[nodeId] ??= []).push(`${parameter.label}: ${stop.label}`);
      }
      return Object.keys(badges).length ? badges : null;
   }, [view.capabilities.what_if, view.parameters, selection]);
   if (!view.scene) return null;
   const trace = interaction?.activeRequirement ? view.requirement_map?.find((row) => row.requirement_id === interaction.activeRequirement) : undefined;
   const highlightedNodeIds = trace ? trace.component_ids : null;
   const step = activeTab === "walkthrough" && scenario && walkthrough.stepIndex >= 0 ? scenario.steps[walkthrough.stepIndex] : null;
   const nodeStates = step
      ? scenario!.steps.slice(0, walkthrough.stepIndex + 1).reduce<Record<string, import("./sceneTypes").SceneNodeState>>((accumulated, current) => ({ ...accumulated, ...(current.node_states ?? {}) }), {})
      : null;
   const textRows = scenario ? (view.text_equivalent ?? []).filter((row) => row.scenario_id === scenario.scenario_id) : [];
   // concept_flow authored state_labels are the visible state text (contract v0 §6.1, FE-3L C3): the latest
   // step up to the position that labels the node wins. The map feeds both the on-node state word and the
   // text equivalent; unlabeled states keep the shared vocabulary. architecture_flow never carries labels.
   const authoredStateLabels = nodeStates
      ? Object.fromEntries(
           Object.entries(nodeStates).flatMap(([nodeId, state]) => {
              if (state === "normal") return [];
              const authored = scenario
                 ?.steps.slice(0, walkthrough.stepIndex + 1)
                 .reverse()
                 .find((candidate) => candidate.state_labels?.[nodeId])?.state_labels?.[nodeId];
              return authored ? [[nodeId, authored]] : [];
           }),
        )
      : null;
   const stateLabels = nodeStates
      ? Object.entries(nodeStates).flatMap(([nodeId, state]) => {
           if (state === "normal") return [];
           const label = authoredStateLabels?.[nodeId] ?? NODE_STATE_LABEL[state];
           const node = view.scene?.nodes.find((candidate) => candidate.node_id === nodeId);
           return label && node ? [`${node.label}: ${label}`] : [];
        })
      : [];
   const inspectorRow = view.capabilities.component_inspector && inspectorNodeId ? view.component_inspector?.find((row) => row.node_id === inspectorNodeId) ?? null : null;
   const nodeLabel = (nodeId: string): string => view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   const selectable = Boolean(view.capabilities.component_inspector && view.component_inspector?.length);
   return (
      <>
      <section id={cardHtmlId(view)} {...(view.kind === "concept_flow" ? { "data-interactive-figure": "" } : {})} aria-labelledby={`${cardHtmlId(view)}-heading`} className="my-8 scroll-mt-48 rounded-xl border border-border bg-card p-4 md:p-5">
         {view.kind === "concept_flow" ? (
            <p data-figure-eyebrow="" className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">
               Figure
            </p>
         ) : (
            <p className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Architecture</p>
         )}
         <h3 id={`${cardHtmlId(view)}-heading`} className="m-0 text-subsection text-balance">
            {view.title}
         </h3>
         <p className="mt-1 mb-4 text-supporting text-muted-foreground">{view.summary}</p>
         {view.capabilities.keep_in_view && interaction ? (
            <button
               type="button"
               aria-pressed={interaction.keepInView}
               onClick={() => interaction.setKeepInView(!interaction.keepInView)}
               className="mb-3 inline-flex min-h-11 items-center rounded-md border border-border px-2.5 text-supporting font-medium text-foreground transition-micro hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
               {interaction.keepInView ? "Stop keeping the diagram in view" : "Keep diagram in view"}
            </button>
         ) : null}
         {tabbed ? (
            <div
               role="tablist"
               aria-label={view.kind === "concept_flow" ? "Figure views" : "Architecture views"}
               className="mb-3 flex flex-wrap gap-1 border-b border-border"
               onKeyDown={(event) => {
                  // ARIA tablist keyboard pattern: arrows move between tabs, Home/End jump to the edges.
                  if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
                  event.preventDefault();
                  const index = tabs.indexOf(activeTab);
                  const next =
                     event.key === "Home" ? 0
                     : event.key === "End" ? tabs.length - 1
                     : event.key === "ArrowRight" ? (index + 1) % tabs.length
                     : (index - 1 + tabs.length) % tabs.length;
                  setTab(tabs[next]);
                  tabRefs.current.get(tabs[next])?.focus();
               }}
            >
               {tabs.map((candidate) => (
                  <button
                     key={candidate}
                     role="tab"
                     id={`${cardHtmlId(view)}-tab-${candidate}`}
                     aria-controls={`${cardHtmlId(view)}-tabpanel-${candidate}`}
                     ref={(el) => { if (el) tabRefs.current.set(candidate, el); }}
                     aria-selected={activeTab === candidate}
                     tabIndex={activeTab === candidate ? 0 : -1}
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
            onSelectNode={selectable ? (nodeId) => {
               setInspectorNodeId((current) => {
                  const next = current === nodeId ? null : nodeId;
                  if (next) interaction?.pointAt({ ids: [next], label: nodeLabel(next) });
                  return next;
               });
            } : undefined}
            selectedNodeId={inspectorNodeId}
            decisionPins={decisionPins}
            parameterBadges={parameterBadges}
            authoredStateLabels={authoredStateLabels}
            idPrefix={cardHtmlId(view)}
            ariaLabel={sceneTextDescription(view.scene)}
            className="mt-2"
         />
         {inspectorRow ? (
               <ComponentInspector
                  row={inspectorRow}
                  decisions={view.decisions ?? []}
                  nodeLabel={nodeLabel}
                  onClose={() => {
                     setInspectorNodeId(null);
                     // Closing the inspector removes its Close button: focus returns to the component that opened it.
                     document.getElementById(`${cardHtmlId(view)}-node-${inspectorNodeId}`)?.focus();
                  }}
               />
            ) : null}
         {scenario ? (
            <div
               {...(tabbed ? { role: "tabpanel", id: `${cardHtmlId(view)}-tabpanel-walkthrough`, "aria-labelledby": `${cardHtmlId(view)}-tab-walkthrough` } : {})}
               hidden={tabbed && activeTab !== "walkthrough"}
            >
               <FlowTransport scenario={scenario} textRows={textRows} walkthrough={walkthrough} stateLabels={stateLabels} />
            </div>
         ) : null}
         {hasWhatIf ? (
            <div
               {...(tabbed ? { role: "tabpanel", id: `${cardHtmlId(view)}-tabpanel-what_if`, "aria-labelledby": `${cardHtmlId(view)}-tab-what_if` } : {})}
               hidden={tabbed && activeTab !== "what_if"}
            >
               <ParameterExplorer parameters={view.parameters!} outcomes={view.parameter_outcomes ?? []} selection={selection} setSelection={setSelection} />
            </div>
         ) : null}
         {hasDecisions ? (
            <div
               {...(tabbed ? { role: "tabpanel", id: `${cardHtmlId(view)}-tabpanel-decisions`, "aria-labelledby": `${cardHtmlId(view)}-tab-decisions` } : {})}
               hidden={tabbed && activeTab !== "decisions"}
               className="mt-3 space-y-3"
            >
               {renderedDecisions.map((decision, index) => {
                  const comparison = view.comparisons?.find((candidate) => candidate.decision_id === decision.decision_id);
                  return comparison ? (
                     <div
                        key={decision.decision_id}
                        // Focusable so keyboard users can point at the decision exactly as pointer users do:
                        // reaching the card lights its components in the kept-in-view dock. React's onFocus
                        // bubbles, so focus landing anywhere inside also points.
                        tabIndex={0}
                        onPointerEnter={() => interaction?.pointAt({ ids: decision.component_ids, label: `Decision ${index + 1}: ${decision.title}` })}
                        onFocus={() => interaction?.pointAt({ ids: decision.component_ids, label: `Decision ${index + 1}: ${decision.title}` })}
                        className="rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                     >
                        <TradeoffComparison comparison={comparison} decision={decision} number={index + 1} />
                     </div>
                  ) : null;
               })}
            </div>
         ) : null}
      </section>
      {interaction?.keepInView && view.capabilities.keep_in_view ? (
         <DiagramDock view={view} pointed={interaction.lastPointed} decisionPins={decisionPins} parameterBadges={parameterBadges} onHide={() => interaction.setKeepInView(false)} />
      ) : null}
      </>
   );
}
