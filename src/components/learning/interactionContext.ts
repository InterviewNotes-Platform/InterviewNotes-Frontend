import { createContext, useContext } from "react";
import type { ArchitectureInteractionView } from "./sceneTypes";

/**
 * Reader-local interaction state for the architecture enhancement (contract v0 §1.9: tab-local UI state only,
 * never sent to the server). Null when no valid payload was served — every consumer must then render exactly
 * as if the feature did not exist.
 */
export interface InteractionState {
   view: ArchitectureInteractionView;
   /** The requirement id currently highlighted, or null. */
   activeRequirement: string | null;
   toggleRequirement: (requirementId: string | null) => void;
   /** Whatever requirement, decision or component the reader last pointed at (approved FE-3R §7.4): the docked
       diagram lights these nodes and names them in text. Null until the reader points at anything. */
   lastPointed: { ids: readonly string[]; label: string } | null;
   pointAt: (pointed: { ids: readonly string[]; label: string }) => void;
   /** The "Keep diagram in view" toggle state; off by default, tab-local only, never sent to a server. */
   keepInView: boolean;
   setKeepInView: (next: boolean) => void;
}

export const InteractionContext = createContext<InteractionState | null>(null);

export function useInteraction(): InteractionState | null {
   return useContext(InteractionContext);
}
