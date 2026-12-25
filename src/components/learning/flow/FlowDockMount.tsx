"use client";

import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { useInteraction } from "@/components/learning/interactionContext";
import type { FlowDiagramModel } from "@/lib/flow/model";
import { FlowDock } from "./FlowDock";

/**
 * Mounts the keep-in-view dock inside the reader's interaction context. The dock itself carries the flow
 * geometry; what lights it is unchanged — whatever requirement, decision or component the reader last
 * pointed at. The toggle that turns keeping-in-view on lived in the replaced lane-canvas card and §6b's
 * control list does not include it, so until the integrator rules on a home for the trigger nothing sets
 * the state and the dock stays hidden — the geometry is in place for when it does.
 */
export function FlowDockMount({ view, model }: { view: ArchitectureInteractionView; model: FlowDiagramModel }) {
   const interaction = useInteraction();
   if (!interaction?.keepInView || !view.capabilities.keep_in_view) return null;
   return <FlowDock view={view} model={model} pointed={interaction.lastPointed} onHide={() => interaction.setKeepInView(false)} />;
}
