"use client";

import { useState } from "react";
import type { RequirementMapRow } from "./sceneTypes";

/**
 * Requirement-to-component highlighting (approved FE-3R §3 item 2/§5): a target button per requirement highlights
 * the components that implement it in the diagram. It is a toggle with `aria-pressed` and a text result line naming
 * the highlighted components, so the effect never depends on the visual alone. Others dim while it is on.
 */

interface Props {
   row: RequirementMapRow;
   nodeLabel: (nodeId: string) => string;
   /** Controlled by the parent, which applies the highlight to the canvas and scrolls to it when needed. */
   pressed: boolean;
   onToggle: (requirementId: string | null) => void;
}

export function RequirementHighlightButton({ row, nodeLabel, pressed, onToggle }: Props) {
   return (
      <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
         <button
            type="button"
            aria-pressed={pressed}
            onClick={() => onToggle(pressed ? null : row.requirement_id)}
            className="inline-flex min-h-11 items-center rounded-md border border-border px-2.5 text-supporting font-medium text-foreground transition-micro hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
         >
            {pressed ? "Clear highlight" : "Highlight in the diagram"}
         </button>
         {pressed ? (
            <span role="status" className="text-supporting text-muted-foreground">
               {row.requirement_id} highlights {row.component_ids.map(nodeLabel).join(", ")}.
            </span>
         ) : null}
      </span>
   );
}

/** Owns which requirement (if any) is currently highlighted; tab-local UI state, never sent to a server. */
export function useRequirementHighlight(): [string | null, (id: string | null) => void] {
   const [active, setActive] = useState<string | null>(null);
   return [active, setActive];
}
