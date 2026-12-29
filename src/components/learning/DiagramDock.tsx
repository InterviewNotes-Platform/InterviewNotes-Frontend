"use client";

import { useEffect, useRef } from "react";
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
   const scrollRef = useRef<HTMLDivElement>(null);
   // When the pointed target changes, bring the first lit component to the top of the dock window —
   // an instant scrollTop assignment on the dock's own container, never scrollIntoView (which would move the page).
   useEffect(() => {
      const container = scrollRef.current;
      if (!container || !pointed || pointed.ids.length === 0) return;
      const first = document.getElementById(`${cardHtmlId(view)}-dock-node-${pointed.ids[0]}`);
      if (!first) return;
      container.scrollTop = Math.max(0, first.getBoundingClientRect().top - container.getBoundingClientRect().top + container.scrollTop - 8);
   }, [pointed, view]);
   if (!view.scene) return null;
   const nodeLabel = (nodeId: string): string => view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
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
         <div ref={scrollRef} className="min-h-16 flex-1 overflow-auto max-h-[22vh] sm:max-h-64">
            <ArchitectureCanvas idPrefix={`${cardHtmlId(view)}-dock`} scene={view.scene} highlight={{ nodeIds: pointed ? pointed.ids : null }} decisionPins={decisionPins} parameterBadges={parameterBadges} ariaLabel={`${view.title} — docked copy`} />
         </div>
         <p className="m-0 mt-1 text-supporting text-muted-foreground" role="status">
            {pointed ? `${pointed.label}: ${pointed.ids.map(nodeLabel).join(", ")}` : "Point at a requirement, decision or component to light it here."}
         </p>
      </div>
   );
}
