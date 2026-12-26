import type { ReactNode } from "react";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { cardHtmlId, sceneTextDescription } from "@/components/learning/sceneTypes";
import { FlowDiagram } from "./FlowDiagram";
import { flowModelFor } from "./flowModelCache";
import { KeepInViewToggle } from "./KeepInViewToggle";

/**
 * The server side of the flow diagram (RD-1 §6b): the elkjs layout and every derived geometry are
 * computed here, once per scene per render pass, so nothing shifts on load and elkjs never reaches a
 * browser bundle. When the model cannot be built — a missing scene, a layout failure — the reader still
 * gets the complete text version, never a broken diagram (the integrator's condition on PR 2).
 */

export async function FlowDiagramServer({ view, initialView, focusOnArrival }: { view: ArchitectureInteractionView; initialView?: "step" | "core"; focusOnArrival?: boolean }) {
   const model = await flowModelFor(view);
   const id = cardHtmlId(view);
   const chrome = (children: ReactNode) => (
      <section id={id} aria-labelledby={`${id}-heading`} className="my-8 scroll-mt-48" {...(view.kind === "concept_flow" ? { "data-interactive-figure": "" } : {})}>
         {view.kind === "concept_flow" ? (
            <p data-figure-eyebrow="" className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">
               Figure
            </p>
         ) : (
            <p className="m-0 mb-1 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Architecture</p>
         )}
         <h3 id={`${id}-heading`} className="m-0 text-subsection text-balance">
            {view.title}
         </h3>
         <p className="mt-1 mb-4 text-supporting text-muted-foreground">{view.summary}</p>
         <KeepInViewToggle />
         {children}
      </section>
   );
   if (!model) {
      // The complete text version, never a broken diagram: the authored step rows one-to-one when the payload
      // carries them, the static scene description otherwise.
      const rows = view.text_equivalent ?? [];
      const fallback = (
         <div data-flow-text-fallback="">
            {rows.length ? (
               rows.map((row) => (
                  <div key={`${row.scenario_id}-${row.step_id}`} className="mt-4">
                     <p className="text-body-sm font-semibold">{row.title}</p>
                     <p className="mt-1 text-body-sm text-muted-foreground">{row.body}</p>
                  </div>
               ))
            ) : view.scene ? (
               <p className="text-body-sm text-muted-foreground">{sceneTextDescription(view.scene)}</p>
            ) : null}
         </div>
      );
      return chrome(fallback);
   }
   return chrome(<FlowDiagram model={model} initialView={initialView} focusOnArrival={focusOnArrival} storageId={view.interaction_id ?? view.title} />);
}
