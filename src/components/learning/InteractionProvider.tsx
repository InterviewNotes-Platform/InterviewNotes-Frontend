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
   const toggleRequirement = useCallback((requirementId: string | null) => {
      setActiveRequirement((current) => {
         const next = current === requirementId ? null : requirementId;
         if (next) {
            // The approved behavior: highlighting scrolls to the architecture card unless it is already visible.
            const card = document.getElementById(ARCHITECTURE_CARD_ID);
            if (card) {
               const box = card.getBoundingClientRect();
               if (box.top < 0 || box.bottom > window.innerHeight) card.scrollIntoView({ block: "start", behavior: "auto" });
            }
         }
         return next;
      });
   }, []);
   return <InteractionContext.Provider value={{ view, activeRequirement, toggleRequirement }}>{children}</InteractionContext.Provider>;
}
