"use client";

import { useInteraction } from "@/components/learning/interactionContext";

/**
 * The "Keep diagram in view" trigger in the home it always had — above the figure. §6b's control list
 * covers the walkthrough and does not mention this reader-level toggle, and the design answers keep the
 * dock itself alive on flow geometry, so the trigger stays where the reader already knows it; flagged in
 * the PR for the design lane. Without an interaction context (or a payload without the capability) it
 * renders nothing, exactly as before.
 */
export function KeepInViewToggle() {
   const interaction = useInteraction();
   if (!interaction || !interaction.view.capabilities.keep_in_view) return null;
   return (
      <button
         type="button"
         aria-pressed={interaction.keepInView}
         onClick={() => interaction.setKeepInView(!interaction.keepInView)}
         className="mb-3 inline-flex min-h-11 items-center rounded-md border border-border px-2.5 text-supporting font-medium text-foreground transition-micro hover:border-foreground/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
         {interaction.keepInView ? "Stop keeping the diagram in view" : "Keep diagram in view"}
      </button>
   );
}
