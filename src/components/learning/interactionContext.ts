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
}

export const InteractionContext = createContext<InteractionState | null>(null);

export function useInteraction(): InteractionState | null {
   return useContext(InteractionContext);
}
