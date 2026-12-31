"use client";

import { useMemo, useState, useSyncExternalStore } from "react";
import { ArchitectureCanvas } from "@/components/learning/ArchitectureCanvas";
import { architectureView } from "@/components/learning/architectureView";
import { sceneTextDescription, type ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { automaticNameMatches, comparisonName, learnerGraphText } from "@/lib/memory-diagrams/compare";
import type { MemoryDiagramComparison } from "@/lib/memory-diagrams/types";
import { draftFromServer, type DiagramDraft } from "@/lib/practice-graph/model";
import { nodeName } from "@/lib/practice-graph/vocabulary";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { StaticLearnerGraph } from "./StaticLearnerGraph";

type Mode = "flip" | "both" | "parts";

const PHONE = "(max-width: 767px)";
function usePhone(): boolean {
   return useSyncExternalStore(
      (notify) => {
         const query = window.matchMedia(PHONE);
         query.addEventListener("change", notify);
         return () => query.removeEventListener("change", notify);
      },
      () => window.matchMedia(PHONE).matches,
      () => false,
   );
}

function orderedReferenceNodes(view: ArchitectureInteractionView) {
   const scene = view.scene!;
   const lanes = [...scene.lanes].sort((a, b) => a.order - b.order);
   const laneX = new Map(lanes.map((lane, index) => [lane.lane_id, index]));
   const within = new Map<string, number>();
   return scene.nodes
      .map((node) => {
         const y = within.get(node.lane_id) ?? 0;
         within.set(node.lane_id, y + 1);
         return { node, x: laneX.get(node.lane_id) ?? 0, y };
      })
      .sort((a, b) => a.x - b.x || a.y - b.y || (a.node.node_id < b.node.node_id ? -1 : 1))
      .map((row) => row.node);
}

function ReferenceGraph({ view, selectedNodeId, onSelect, className }: { view: ArchitectureInteractionView; selectedNodeId?: string | null; onSelect?: (id: string) => void; className?: string }) {
   if (!view.scene) return null;
   return <ArchitectureCanvas scene={view.scene} onSelectNode={onSelect} selectedNodeId={selectedNodeId} ariaLabel={`The diagram you studied: ${sceneTextDescription(view.scene)}`} idPrefix="memory-compare-reference" className={className} />;
}

function choiceButton(mode: Mode, current: Mode, setMode: (mode: Mode) => void, label: string, hidden = false) {
   if (hidden) return null;
   return (
      <button type="button" aria-pressed={current === mode} onClick={() => setMode(mode)} className={cn("min-h-11 rounded-lg px-3 text-sm transition-micro", current === mode ? "bg-surface font-semibold text-foreground" : "text-muted-foreground hover:text-foreground")}>
         {label}
      </button>
   );
}

/** Terminal-only comparison. The reference is one way to draw it, never the answer; there is deliberately no
    score, count, correctness verdict, grade or topology comparison. */
export function MemoryComparison({ comparison, title }: { comparison: MemoryDiagramComparison; title: string }) {
   const phone = usePhone();
   const view = useMemo(() => architectureView(comparison.reference_interaction), [comparison.reference_interaction]);
   const draft: DiagramDraft = useMemo(() => draftFromServer(comparison.graph, comparison.layout), [comparison]);
   const [mode, setModeState] = useState<Mode>("flip");
   const [flip, setFlip] = useState<"yours" | "studied">("yours");
   const [manualMatches, setManualMatches] = useState<Readonly<Record<string, string>>>({});
   const [selectedReference, setSelectedReference] = useState<string | null>(view?.scene?.nodes[0]?.node_id ?? null);
   const matches = useMemo(() => (view?.scene ? automaticNameMatches(view.scene, draft) : { learnerToReference: new Map<string, string>(), referenceToLearner: new Map<string, string>() }), [view, draft]);
   if (!view?.scene) {
      return (
         <div role="alert" className="rounded-lg border border-border bg-surface p-4 text-body text-muted-foreground">
            We could not load the diagram you studied. Your drawing is safe.
         </div>
      );
   }
   const setMode = (next: Mode) => {
      setModeState(next);
      if (!selectedReference) setSelectedReference(view.scene?.nodes[0]?.node_id ?? null);
   };
   const automaticLearner = selectedReference ? (matches.referenceToLearner.get(selectedReference) ?? null) : null;
   const learnerOptions = draft.graph.nodes;
   const updateManual = (referenceId: string, learnerId: string) => {
      setManualMatches((current) => {
         const next = { ...current };
         if (learnerId) next[referenceId] = learnerId;
         else delete next[referenceId];
         return next;
      });
   };
   const referenceNodes = orderedReferenceNodes(view);
   const learnerText = learnerGraphText(draft);
   const effectiveMode: Mode = phone && mode === "both" ? "flip" : mode;
   return (
      <section aria-label="Compare your drawing with the one you studied" className="grid gap-4" data-memory-comparison="">
         <div className="rounded-lg border border-border bg-background p-4">
            <p className="m-0 text-body leading-relaxed text-muted-foreground">The one you studied is one way to draw it, not the answer. Shapes and words can differ.</p>
            <p className="mt-1 text-sm text-muted-foreground">Automatic matching uses visible names only.</p>
            {comparison.newer_content_available ? <p className="mt-2 rounded-lg bg-surface px-3 py-2 text-sm text-foreground">There is a newer version of this page. Here you see the one you studied.</p> : null}
         </div>
         <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Flip · Both at once · Part by part">
            {choiceButton("flip", effectiveMode, setMode, "Flip")}
            <span aria-hidden="true" className="text-muted-foreground">·</span>
            {choiceButton("both", effectiveMode, setMode, "Both at once", phone)}
            {!phone ? <span aria-hidden="true" className="text-muted-foreground">·</span> : null}
            {choiceButton("parts", effectiveMode, setMode, "Part by part")}
         </div>
         {effectiveMode === "flip" ? (
            <div className="grid gap-3">
               <div className="flex flex-wrap items-center justify-between gap-2">
                  <h3 className="m-0 text-base font-semibold">{flip === "yours" ? "Yours" : "The one you studied"}</h3>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => setFlip((value) => (value === "yours" ? "studied" : "yours"))}>
                     Flip to {flip === "yours" ? "the one you studied" : "yours"}
                  </Button>
               </div>
               {flip === "yours" ? (
                  <StaticLearnerGraph draft={draft} ariaLabel={`Your drawing of ${title}`} selectedId={automaticLearner} highlightedIds={new Set(matches.learnerToReference.keys())} onSelect={(id) => setSelectedReference(matches.learnerToReference.get(id) ?? selectedReference)} />
               ) : (
                  <ReferenceGraph view={view} selectedNodeId={selectedReference} onSelect={setSelectedReference} />
               )}
            </div>
         ) : null}
         {effectiveMode === "both" ? (
            <div className="grid gap-4 lg:grid-cols-2">
               <section aria-label="Your drawing" className="grid gap-2">
                  <h3 className="m-0 text-base font-semibold">Yours</h3>
                  <StaticLearnerGraph draft={draft} ariaLabel={`Your drawing of ${title}`} selectedId={automaticLearner} highlightedIds={new Set(matches.learnerToReference.keys())} onSelect={(id) => setSelectedReference(matches.learnerToReference.get(id) ?? selectedReference)} />
               </section>
               <section aria-label="The diagram you studied" className="grid gap-2">
                  <h3 className="m-0 text-base font-semibold">The one you studied</h3>
                  <ReferenceGraph view={view} selectedNodeId={selectedReference} onSelect={setSelectedReference} />
               </section>
            </div>
         ) : null}
         {effectiveMode === "parts" ? (
            <div className="grid gap-3">
               <p className="m-0 text-sm text-muted-foreground">A match you make here only shows here. It is not saved, exported, sent to the server or used as assessment evidence.</p>
               <div className="grid gap-2 md:grid-cols-[minmax(0,18rem)_1fr]">
                  <div className="rounded-lg border border-border p-2" role="listbox" aria-label="Parts in the diagram you studied">
                     {referenceNodes.map((node) => (
                        <button key={node.node_id} type="button" role="option" aria-selected={selectedReference === node.node_id} onClick={() => setSelectedReference(node.node_id)} className={cn("flex min-h-11 w-full items-center rounded-lg px-3 text-left text-sm transition-micro hover:bg-surface", selectedReference === node.node_id && "bg-surface font-semibold")}>
                           {node.label}
                        </button>
                     ))}
                  </div>
                  {selectedReference ? (
                     <section aria-label="One part in both drawings" className="grid gap-3 rounded-lg border border-border p-3">
                        {(() => {
                           const reference = view.scene.nodes.find((node) => node.node_id === selectedReference)!;
                           const automatic = matches.referenceToLearner.get(selectedReference) ?? null;
                           const manual = manualMatches[selectedReference] ?? null;
                           const learnerId = manual ?? automatic;
                           const learner = learnerId ? draft.graph.nodes.find((node) => node.id === learnerId) ?? null : null;
                           return (
                              <>
                                 <div>
                                    <h3 className="m-0 text-base font-semibold">{reference.label}</h3>
                                    <p className="mt-1 text-sm text-muted-foreground">
                                       {automatic ? "Matched automatically because the visible names are the same." : "No visible name in your drawing automatically matches this part. It may have another name."}
                                    </p>
                                 </div>
                                 <label className="grid gap-1 text-sm font-medium">
                                    Match it in your drawing
                                    <select className="h-11 rounded-md border border-input bg-background px-3 text-sm" value={manual ?? ""} onChange={(event) => updateManual(selectedReference, event.target.value)}>
                                       <option value="">Use the automatic name match</option>
                                       {learnerOptions.map((node) => (
                                          <option key={node.id} value={node.id}>
                                             {nodeName(node.label, node.type)}
                                          </option>
                                       ))}
                                    </select>
                                 </label>
                                 {manual ? <p className="m-0 text-sm text-muted-foreground">This match only shows here.</p> : null}
                                 <div className="grid gap-4 lg:grid-cols-2">
                                    <div>
                                       <h4 className="m-0 mb-2 text-sm font-semibold">The one you studied</h4>
                                       <ReferenceGraph view={view} selectedNodeId={selectedReference} onSelect={setSelectedReference} />
                                    </div>
                                    <div>
                                       <h4 className="m-0 mb-2 text-sm font-semibold">Yours</h4>
                                       <StaticLearnerGraph draft={draft} ariaLabel={`Your drawing of ${title}`} selectedId={learner?.id ?? null} onSelect={(id) => updateManual(selectedReference, id)} />
                                       {!learner ? <p className="mt-2 text-sm text-muted-foreground">No part is shown as its match here. That is only a possibility statement, not a verdict.</p> : null}
                                    </div>
                                 </div>
                                 {learner && comparisonName(learner.label) !== comparisonName(reference.label) ? <p className="m-0 text-sm text-muted-foreground">It may have another name.</p> : null}
                              </>
                           );
                        })()}
                     </section>
                  ) : null}
               </div>
            </div>
         ) : null}
         <details className="rounded-lg border border-border p-4">
            <summary className="min-h-11 cursor-pointer text-sm font-medium">Read both as text</summary>
            <div className="mt-3 grid gap-4 lg:grid-cols-2">
               <div>
                  <h3 className="m-0 text-sm font-semibold">Yours</h3>
                  <ol className="mt-2 grid list-decimal gap-1 pl-5 text-sm leading-relaxed text-muted-foreground">
                     {learnerText.map((line, index) => (
                        <li key={`${index}:${line}`}>{line}</li>
                     ))}
                  </ol>
               </div>
               <div>
                  <h3 className="m-0 text-sm font-semibold">The one you studied</h3>
                  <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{sceneTextDescription(view.scene)}</p>
               </div>
            </div>
         </details>
      </section>
   );
}
