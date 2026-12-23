"use client";

import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { cardHtmlId, type ArchitectureInteractionView } from "./sceneTypes";

/**
 * The "Keep diagram in view" dock (approved FE-3R §7.4): a small, non-interactive copy of the diagram
 * bottom-right on desktop, a bottom strip on phones. It lights up whatever requirement, decision or component
 * the reader last pointed at and names those components in text — the copy is never interactive, and the state
 * is tab-local only.
 */
export function DiagramDock({
   view,
   pointed,
   decisionPins,
   parameterBadges,
   onHide,
}: {
   view: ArchitectureInteractionView;
   pointed: { ids: readonly string[]; label: string } | null;
   decisionPins?: Readonly<Record<string, readonly number[]>> | null;
   parameterBadges?: Readonly<Record<string, readonly string[]>> | null;
   onHide: () => void;
}) {
   if (!view.scene) return null;
   const nodeLabel = (nodeId: string): string => view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   return (
      <div data-diagram-dock="" className="fixed bottom-2 left-2 right-2 z-40 flex max-h-[max(25vh,10rem)] flex-col rounded-lg border border-border bg-card p-2 shadow-lg sm:bottom-4 sm:left-auto sm:right-4 sm:max-h-none sm:w-80">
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
            <ArchitectureCanvas idPrefix={`${cardHtmlId(view)}-dock`} scene={view.scene} highlight={{ nodeIds: pointed ? pointed.ids : null }} decisionPins={decisionPins} parameterBadges={parameterBadges} ariaLabel={`${view.title} — docked copy`} />
         </div>
         <p className="m-0 mt-1 text-supporting text-muted-foreground" role="status">
            {pointed ? `${pointed.label}: ${pointed.ids.map(nodeLabel).join(", ")}` : "Point at a requirement, decision or component to light it here."}
         </p>
      </div>
   );
}
