import { cache } from "react";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { buildFlowDiagramModel, type FlowDiagramModel } from "@/lib/flow/model";

/**
 * One layout per scene per render pass (RD-1 §6b item 1: compute once, never re-run on step change).
 * The same scene may mount in the chapter body, the dock and the section snapshots of one page — React's
 * per-render cache makes the deterministic computation run once. A failure returns null and every caller
 * falls back to its text version: never a broken diagram.
 */
export const flowModelFor = cache(async (view: ArchitectureInteractionView): Promise<FlowDiagramModel | null> => {
   try {
      return await buildFlowDiagramModel(view);
   } catch (error) {
      console.error("flow diagram: the layout computation failed; the text version renders instead:", error);
      return null;
   }
});
