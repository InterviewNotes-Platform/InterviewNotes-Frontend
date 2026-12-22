"use client";

import { useCallback, useState, type ReactNode } from "react";
import { InteractionContext } from "./interactionContext";
import type { ArchitectureInteractionView } from "./sceneTypes";
import { ARCHITECTURE_CARD_ID } from "./sceneTypes";

/**
 * The client island holding the reader's interaction state (contract v0 §1.9: tab-local, never sent to the server,
 * never persisted). It wraps server-rendered children: only the interactive islands below it hydrate against this
 * state, and the static reader markup stays server-rendered with the server-only syntax highlighter.
 */
export function InteractionProvider({ view, children }: { view: ArchitectureInteractionView; children: ReactNode }) {
   const [activeRequirement, setActiveRequirement] = useState<string | null>(null);
   const [lastPointed, setLastPointed] = useState<{ ids: readonly string[]; label: string } | null>(null);
   const [keepInView, setKeepInView] = useState(false);
   const pointAt = useCallback((pointed: { ids: readonly string[]; label: string }) => setLastPointed(pointed), []);
   const toggleRequirement = useCallback((requirementId: string | null) => {
      setActiveRequirement((current) => {
         const next = current === requirementId ? null : requirementId;
         if (next) {
            const row = view.requirement_map?.find((candidate) => candidate.requirement_id === next);
            if (row) setLastPointed({ ids: row.component_ids, label: next });
            // The approved behavior: highlighting scrolls to the architecture card unless it is already visible —
            // or unless the diagram is kept in view, in which case the docked copy lights up without scrolling.
            const card = document.getElementById(ARCHITECTURE_CARD_ID);
            if (card && !keepInView) {
               const box = card.getBoundingClientRect();
               if (box.top < 0 || box.bottom > window.innerHeight) card.scrollIntoView({ block: "start", behavior: "auto" });
            }
         }
         return next;
      });
   }, [view, keepInView]);
   return <InteractionContext.Provider value={{ view, activeRequirement, toggleRequirement, lastPointed, pointAt, keepInView, setKeepInView }}>{children}</InteractionContext.Provider>;
}
