/** Server/client shared gate for whether a served interaction can carry the memory-drawing entry. */
export function memoryInteractionEligible(view: { owner_type?: string; owner_id?: string; interaction_id?: string; capabilities: { static_diagram: boolean }; scene?: unknown }): view is { owner_type: string; owner_id: string; interaction_id: string; capabilities: { static_diagram: boolean }; scene: unknown; title: string } {
   return typeof view.owner_type === "string" && ["problem", "lesson", "knowledge"].includes(view.owner_type) && typeof view.owner_id === "string" && view.owner_id.startsWith(`${view.owner_type}.`) && typeof view.interaction_id === "string" && view.interaction_id.length > 0 && view.capabilities.static_diagram === true && Boolean(view.scene);
}
