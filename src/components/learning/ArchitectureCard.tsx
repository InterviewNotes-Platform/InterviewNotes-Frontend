"use client";

import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { ARCHITECTURE_CARD_ID, sceneTextDescription } from "./sceneTypes";
import { useInteraction } from "./interactionContext";
import type { ArchitectureInteractionView } from "./sceneTypes";

/**
 * The architecture card home in High-level design (approved FE-3R §3 item 4). R1 renders the static enhanced
 * diagram with requirement highlighting; the Walkthrough/What-if/Decisions tabs arrive with R2/R3 as their
 * capabilities land, and a design only ever shows the capabilities its data has — never empty chrome. Receives only
 * plain serializable data across the server boundary; the highlight state is read from the provider island.
 */
export function ArchitectureCard({ view }: { view: ArchitectureInteractionView }) {
   const interaction = useInteraction();
   if (!view.scene) return null;
   const trace = interaction?.activeRequirement ? view.requirement_map?.find((row) => row.requirement_id === interaction.activeRequirement) : undefined;
   const highlightedNodeIds = trace ? trace.component_ids : null;
   return (
      <section id={ARCHITECTURE_CARD_ID} aria-labelledby="architecture-card-heading" className="my-8 scroll-mt-48 rounded-xl border border-border bg-card p-4 md:p-5">
         <p className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Architecture</p>
         <h3 id="architecture-card-heading" className="m-0 text-subsection text-balance">
            {view.title}
         </h3>
         <p className="mt-1 mb-4 text-supporting text-muted-foreground">{view.summary}</p>
         <ArchitectureCanvas scene={view.scene} highlight={{ nodeIds: highlightedNodeIds }} ariaLabel={sceneTextDescription(view.scene)} className="mt-2" />
      </section>
   );
}
