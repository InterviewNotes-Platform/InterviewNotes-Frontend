"use client";

import { useInteraction } from "./interactionContext";
import { RequirementHighlightButton } from "./RequirementHighlight";
import type { RequirementMapRow } from "./sceneTypes";

/**
 * The client island on a requirement row (FE-3R §3 item 2). It receives only plain data across the server boundary
 * and reads its pressed state from the provider; the rest of the requirement list stays server-rendered.
 */
export function RequirementHighlightTarget({ row }: { row: RequirementMapRow }) {
   const interaction = useInteraction();
   if (!interaction) return null;
   const nodeLabel = (nodeId: string): string => interaction.view.scene?.nodes.find((node) => node.node_id === nodeId)?.label ?? nodeId;
   return (
      <div className="mt-1.5">
         <RequirementHighlightButton row={row} nodeLabel={nodeLabel} pressed={interaction.activeRequirement === row.requirement_id} onToggle={(id) => interaction.toggleRequirement(id)} />
      </div>
   );
}
