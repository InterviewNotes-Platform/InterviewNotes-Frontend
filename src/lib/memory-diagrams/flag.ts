/** Frontend memory-diagram gate (draw-from-memory screen contract §2): exact-true only, and meaningless
    unless both expanded-preparation flags are also on. Default off. */
export function memoryDiagramEnabled(): boolean {
   return process.env.NEXT_PUBLIC_PREP_ENABLED === "true" && process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED === "true" && process.env.NEXT_PUBLIC_PREPARATION_MEMORY_DIAGRAM_ENABLED === "true";
}
