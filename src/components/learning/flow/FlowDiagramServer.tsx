import type { ReactNode } from "react";
import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { cardHtmlId, sceneTextDescription } from "@/components/learning/sceneTypes";
import { deriveBuildup, type RequirementText } from "@/lib/learning/buildup";
import { BuildupStepsText } from "./BuildupStepsText";
import { BuildupStepsDisclosure } from "./BuildupStepsDisclosure";
import { FlowDiagram } from "./FlowDiagram";
import { flowModelFor } from "./flowModelCache";
import { KeepInViewToggle } from "./KeepInViewToggle";
import { MemoryDiagramEntry } from "@/components/memory-diagrams/MemoryDiagramEntry";
import { memoryInteractionEligible } from "@/lib/memory-diagrams/eligibility";
import { memoryDiagramEnabled } from "@/lib/memory-diagrams/flag";

/**
 * The server side of the flow diagram (RD-1 §6b): the elkjs layout and every derived geometry are
 * computed here, once per scene per render pass, so nothing shifts on load and elkjs never reaches a
 * browser bundle. When the model cannot be built — a missing scene, a layout failure — the reader still
 * gets the complete text version, never a broken diagram (the integrator's condition on PR 2).
 */

/**
 * The broad decision of the owner rule of 26 December, as one server-written breakpoint per diagram (integrator
 * ruling on frontend#253): broad exactly when the drawing's full width + 46 does not fit the space really beside
 * the card — the same cell that gives 100cqi, with the rail reserve counted. Every consumer follows this one
 * result: the frame width and off-centre correction are written here, the first-paint hiding reads the same
 * query, and the observer reads the custom property the query sets. Below 1024 px and in the collapse band no
 * reserve exists, so the query only lives where one does; without JavaScript the reserve frame stays, as before.
 */
function broadStyle(id: string, width: number): string {
   const needed = Math.ceil(width + 46);
   // broad ⟺ 100cqi − 64 − reserve < needed ⟺ 100cqi < needed + 64 + reserve. The reserve is 20.5 rem = 328 px
   // at the root size the rem layout already assumes for its fixed additions (the same accounting as the 64).
   const bp = needed + 64 + 328 - 0.02;
   const rootSel = `#${id} [data-flow-root]`;
   const gridSel = `[data-practice-grid]:has(#${id} [data-flow-root]):not([data-flow-card-visible]) > [data-practice-rail]:not(:focus-within)`;
   const hidden = "opacity:0;visibility:hidden;transition:opacity 150ms ease,visibility 0s linear 150ms;";
   const reduced = "transition:none;";
   return `@media (min-width:1024px) and (scripting:enabled){@container (max-width:${bp}px){${rootSel}{--flow-frame:min(1440px,calc(100cqi - 64px));--flow-broad:1;margin-left:calc(50% + var(--flow-reserve)/2);}}}
@media (min-width:1280px) and (scripting:enabled){@container (max-width:${bp}px){html[data-flow-prehide] ${gridSel}{${hidden}}}}
@media (min-width:1024px) and (max-width:1279.98px) and (scripting:enabled){@container (max-width:${bp}px){html[data-flow-prehide]:not([data-reader-sidebar-override="open"]) [data-reader]:not([data-reader-sidebar-state="open"]) ${gridSel}{${hidden}}}}
@media (min-width:1280px) and (scripting:enabled) and (prefers-reduced-motion:reduce){@container (max-width:${bp}px){html[data-flow-prehide] ${gridSel}{${reduced}}}}
@media (min-width:1024px) and (max-width:1279.98px) and (scripting:enabled) and (prefers-reduced-motion:reduce){@container (max-width:${bp}px){html[data-flow-prehide]:not([data-reader-sidebar-override="open"]) [data-reader]:not([data-reader-sidebar-state="open"]) ${gridSel}{${reduced}}}}`;
}

export async function FlowDiagramServer({ view, initialView, focusOnArrival, requirementTexts }: { view: ArchitectureInteractionView; initialView?: "step" | "core"; focusOnArrival?: boolean; requirementTexts?: ReadonlyMap<string, RequirementText> }) {
   const model = await flowModelFor(view);
   // RD-1 §4: the build-up derivation exists only when the scene carries a requirement_map; its steps-as-text
   // block is server-rendered under the diagram either way, so print and the no-JavaScript read keep it.
   const buildup = view.requirement_map && view.scene ? deriveBuildup(view, requirementTexts ?? new Map()) : null;
   const buildupLabels = new Map((view.scene?.nodes ?? []).map((node) => [node.node_id, node.label]));
   // RD-1 §5: closed by default behind its own button, but always open without JavaScript and in print —
   // the hiding is pure CSS keyed on scripting, so the server HTML carries the whole text either way.
   const stepsText = buildup ? (
      <BuildupStepsDisclosure>
         <BuildupStepsText model={buildup} labels={buildupLabels} />
      </BuildupStepsDisclosure>
   ) : null;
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
         {model ? <style>{broadStyle(id, model.width)}</style> : null}
         {children}
         {stepsText}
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
   return chrome(
      <>
         <FlowDiagram model={model} initialView={initialView} focusOnArrival={focusOnArrival} storageId={view.interaction_id ?? view.title} buildup={buildup} />
         {memoryDiagramEnabled() && memoryInteractionEligible(view) ? <MemoryDiagramEntry contentId={view.owner_id} interactionId={view.interaction_id} title={view.title} /> : null}
      </>
   );
}
