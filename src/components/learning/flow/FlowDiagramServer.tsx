import type { ArchitectureInteractionView } from "@/components/learning/sceneTypes";
import { sceneTextDescription } from "@/components/learning/sceneTypes";
import { FlowDiagram } from "./FlowDiagram";
import { flowModelFor } from "./flowModelCache";

/**
 * The server side of the flow diagram (RD-1 §6b): the elkjs layout and every derived geometry are
 * computed here, once per scene per render pass, so nothing shifts on load and elkjs never reaches a
 * browser bundle. When the model cannot be built — a missing scene, a layout failure — the reader still
 * gets the complete text version, never a broken diagram (the integrator's condition on PR 2).
 */

export async function FlowDiagramServer({ view, initialView, focusOnArrival }: { view: ArchitectureInteractionView; initialView?: "step" | "core"; focusOnArrival?: boolean }) {
   const model = await flowModelFor(view);
   if (!model) {
      // The complete text version, never a broken diagram: the authored step rows one-to-one when the payload
      // carries them, the static scene description otherwise.
      const rows = view.text_equivalent ?? [];
      return (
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
   }
   return <FlowDiagram model={model} initialView={initialView} focusOnArrival={focusOnArrival} />;
}
