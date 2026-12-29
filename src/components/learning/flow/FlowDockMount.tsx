"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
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
   // The dock is position:fixed, and the reading cell is a container-type root for the diagram frame's
   // measurement — in older browsers fixed children of a container resolve against that cell instead of
   // the window (P3, integrator review of 265df460). The dock therefore mounts in a portal to <body>,
   // exactly like the full-screen dialog.
   const [portalHost] = useState(() => {
      if (typeof document === "undefined") return null;
      const host = document.createElement("div");
      host.setAttribute("data-flow-dock-portal", "");
      return host;
   });
   useEffect(() => {
      if (!portalHost) return;
      document.body.appendChild(portalHost);
      return () => {
         portalHost.remove();
      };
   }, [portalHost]);
   if (!interaction?.keepInView || !view.capabilities.keep_in_view || !portalHost) return null;
   return createPortal(<FlowDock view={view} model={model} pointed={interaction.lastPointed} onHide={() => interaction.setKeepInView(false)} />, portalHost);
}
