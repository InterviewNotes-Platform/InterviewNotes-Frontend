"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Expand, Eye, EyeOff, Minimize } from "lucide-react";
import { ArchitectureCanvas } from "@/components/learning/ArchitectureCanvas";
import { sceneTextDescription, type ArchitectureInteractionView, type Scene } from "@/components/learning/sceneTypes";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

function escapeRegExp(value: string): string {
   return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function concealedText(value: string, scene: Scene, revealed: ReadonlySet<string>): string {
   let out = value;
   for (const node of [...scene.nodes].sort((a, b) => b.label.length - a.label.length)) {
      if (!node.label.trim() || revealed.has(node.node_id)) continue;
      out = out.replace(new RegExp(escapeRegExp(node.label), "gi"), "name covered");
   }
   return out;
}

function coveredScene(scene: Scene, covered: boolean, revealed: ReadonlySet<string>): Scene {
   if (!covered) return scene;
   return {
      ...scene,
      lanes: scene.lanes.map((lane) => ({ ...lane, label: concealedText(lane.label, scene, revealed) })),
      nodes: scene.nodes.map((node) => (revealed.has(node.node_id) ? node : { ...node, label: "Name covered" })),
      edges: scene.edges.map((edge) => ({ ...edge, ...(edge.label ? { label: concealedText(edge.label, scene, revealed) } : {}) })),
   };
}

/** The pinned reference study surface. Names start shown each study; covering them is ephemeral sitting state,
    and while covered the step explanation is hidden because it could give a name away. */
export function MemoryStudy({ view, onHide }: { view: ArchitectureInteractionView; onHide: () => void }) {
   const rootRef = useRef<HTMLDivElement>(null);
   const scenario = useMemo(() => view.scenarios?.find((row) => row.kind === "normal_flow") ?? view.scenarios?.[0] ?? null, [view]);
   const [stepIndex, setStepIndex] = useState(0);
   const [covered, setCovered] = useState(false);
   const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set());
   const [fullscreen, setFullscreen] = useState(false);
   useEffect(() => {
      const sync = () => setFullscreen(Boolean(document.fullscreenElement));
      document.addEventListener("fullscreenchange", sync);
      return () => document.removeEventListener("fullscreenchange", sync);
   }, []);
   if (!view.scene) return null;
   const step = scenario?.steps[Math.min(stepIndex, scenario.steps.length - 1)] ?? null;
   const scene = coveredScene(view.scene, covered, revealed);
   const stateLabels = covered && step?.state_labels ? Object.fromEntries(Object.entries(step.state_labels).map(([id, label]) => [id, concealedText(label, view.scene!, revealed)])) : (step?.state_labels ?? null);
   const reveal = (id: string) => {
      if (!covered) return;
      setRevealed((current) => new Set([...current, id]));
   };
   const toggleFullscreen = async () => {
      try {
         if (!document.fullscreenElement) {
            await rootRef.current?.requestFullscreen();
            setFullscreen(true);
         } else {
            await document.exitFullscreen();
            setFullscreen(false);
         }
      } catch {
         // Fullscreen is a convenience; the ordinary drawing remains fully usable if the browser refuses it.
      }
   };
   return (
      <div ref={rootRef} className={cn("rounded-lg border border-border bg-background p-3 md:p-4", fullscreen && "overflow-y-auto")} data-memory-study="">
         <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border pb-3">
            <div>
               <p className="m-0 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Study</p>
               <h2 className="m-0 text-subsection">{view.title}</h2>
            </div>
            <div className="flex flex-wrap items-center gap-2">
               <Button type="button" variant="outline" className="min-h-11 gap-2" aria-pressed={covered} onClick={() => {
                     if (covered) setRevealed(new Set());
                     setCovered((value) => !value);
                  }}>
                  {covered ? <Eye aria-hidden="true" className="size-4" /> : <EyeOff aria-hidden="true" className="size-4" />}
                  {covered ? "Show names" : "Cover names"}
               </Button>
               <Button type="button" variant="outline" className="min-h-11 gap-2" onClick={() => void toggleFullscreen()}>
                  {fullscreen ? <Minimize aria-hidden="true" className="size-4" /> : <Expand aria-hidden="true" className="size-4" />}
                  {fullscreen ? "Leave full screen" : "Full screen"}
               </Button>
               <Button type="button" className="min-h-11" onClick={onHide}>
                  Hide it and draw
               </Button>
            </div>
         </div>
         {scenario && step ? (
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
               <div className="min-w-0">
                  <p className="m-0 text-sm font-semibold">
                     Step {stepIndex + 1} of {scenario.steps.length}: {covered ? concealedText(step.title, view.scene, revealed) : step.title}
                  </p>
                  <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{covered ? "The step description is hidden while names are covered." : step.explanation}</p>
               </div>
               <div className="flex items-center gap-2" role="group" aria-label="Study steps">
                  <Button type="button" variant="outline" className="min-h-11" disabled={stepIndex === 0} onClick={() => setStepIndex((value) => Math.max(0, value - 1))}>
                     <ChevronLeft aria-hidden="true" className="size-4" />
                     Back
                  </Button>
                  <Button type="button" variant="outline" className="min-h-11" disabled={stepIndex >= scenario.steps.length - 1} onClick={() => setStepIndex((value) => Math.min(scenario.steps.length - 1, value + 1))}>
                     Next
                     <ChevronRight aria-hidden="true" className="size-4" />
                  </Button>
               </div>
            </div>
         ) : null}
         {covered ? <p className="mt-2 text-sm text-muted-foreground">Tap a part to see its name. The names come back covered if you hide them again.</p> : null}
         <div className="mt-4">
            <ArchitectureCanvas
               scene={scene}
               activeNodeIds={step?.active_node_ids ?? null}
               activeEdgeIds={step?.active_edge_ids ?? null}
               nodeStates={step?.node_states ?? null}
               authoredStateLabels={stateLabels}
               onSelectNode={covered ? reveal : undefined}
               ariaLabel={`${view.title}: ${sceneTextDescription(scene)}`}
               idPrefix="memory-study"
            />
         </div>
         <details className="mt-4">
            <summary className="min-h-11 cursor-pointer text-sm font-medium">Read the diagram as text</summary>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">{covered ? "The text alternative is hidden while names are covered." : sceneTextDescription(view.scene)}</p>
            {!covered && view.text_equivalent?.length ? (
               <ol className="mt-2 grid list-decimal gap-2 pl-5 text-sm leading-relaxed text-muted-foreground">
                  {view.text_equivalent.map((row) => (
                     <li key={`${row.scenario_id}/${row.step_id}`}>
                        <b className="text-foreground">{row.title}.</b> {row.body}
                     </li>
                  ))}
               </ol>
            ) : null}
         </details>
      </div>
   );
}
