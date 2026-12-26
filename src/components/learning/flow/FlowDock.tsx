"use client";

import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import type { FlowDiagramModel } from "@/lib/flow/model";
import { FlowStatic } from "./FlowStatic";

/**
 * The "Keep diagram in view" dock on flow geometry (8076956664 item 3): the same computed layout with the
 * pointed-at parts lit, no reader chrome. The dock window is small but scrollable, so the figure draws at a
 * readable scale — never below the 0.6 label threshold — and the window scrolls over it; when nothing is
 * pointed at, the centred whole fits instead. Decision pins and parameter badges belong to the lane canvas
 * and the pending owner decision, so they are not carried here.
 */
export function FlowDock({
   view,
   model,
   pointed,
   onHide,
}: {
   view: ArchitectureInteractionView;
   model: FlowDiagramModel;
   pointed: { ids: readonly string[]; label: string } | null;
   onHide: () => void;
}) {
   if (!view.scene) return null;
   const nodeLabel = (nodeId: string): string => view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   // The dock window is about 304 px wide inside its padding; below the readable scale the figure would be
   // shrunken past legibility, so it draws at 0.6 at least and the window scrolls.
   const fitScale = 304 / (model.width + 24);
   const scaleWidth = fitScale >= 0.6 ? 304 : (model.width + 24) * 0.6;
   return (
      <div data-diagram-dock="" className="fixed bottom-2 left-2 right-2 z-40 flex max-h-[max(25vh,11rem)] flex-col rounded-lg border border-border bg-card p-2 shadow-lg sm:bottom-4 sm:left-auto sm:right-4 sm:max-h-none sm:w-80">
         <div className="flex items-center justify-between gap-2">
            <p className="m-0 text-supporting font-medium text-foreground">{view.title}</p>
            <button
               type="button"
               onClick={onHide}
               className="inline-flex min-h-11 items-center rounded-md px-2 text-supporting font-medium text-muted-foreground transition-micro hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
               Hide
            </button>
         </div>
         <div className="min-h-16 flex-1 overflow-auto max-h-[22vh] sm:max-h-64">
            <FlowStatic model={model} lit={pointed ? pointed.ids : []} width={scaleWidth} />
         </div>
         <p className="m-0 mt-1 text-supporting text-muted-foreground" role="status">
            {pointed ? `${pointed.label}: ${pointed.ids.map(nodeLabel).join(", ")}` : "Point at a requirement, decision or component to light it here."}
         </p>
      </div>
   );
}
