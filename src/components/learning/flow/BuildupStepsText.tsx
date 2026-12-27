import type { BuildupModel } from "@/lib/learning/buildup";

/**
 * The build-up view's steps as text (RD-1 §4, owner revision 2026-12-27): server-rendered under the diagram,
 * always there without JavaScript and in print — the interactive stepping is an enhancement, never the only
 * carrier of the derivation. One row per step, exactly '{id}, {title}. Adds {labels}. Why: {trace_note}';
 * the targets that never add a part close the list in the author's words.
 */
export function BuildupStepsText({ model, labels }: { model: BuildupModel; labels: ReadonlyMap<string, string> }) {
   return (
      <div data-buildup-text="" className="mt-6">
         <p className="m-0 mb-2 text-supporting font-semibold uppercase tracking-wide text-muted-foreground">Steps as text</p>
         <ol className="m-0 list-none space-y-3 p-0">
            {model.steps.map((step) => {
               const adds = step.newNodeIds.map((id) => labels.get(id) ?? id).join(", ");
               return (
                  <li key={step.index} className="text-body-sm">
                     <span className="font-semibold">
                        {step.requirementId && step.title !== step.requirementId ? `${step.requirementId}, ` : ""}
                        {step.title}.
                     </span>{" "}
                     Adds {adds}.
                     {step.traceNote ? <span className="text-muted-foreground"> Why: {step.traceNote}</span> : null}
                     {step.alsoCovers.length > 0 ? <span className="text-muted-foreground"> Also covers {step.alsoCovers.join(", ")}.</span> : null}
                  </li>
               );
            })}
         </ol>
         {model.coveredElsewhere > 0 ? <p className="m-0 mt-3 text-body-sm text-muted-foreground">{model.coveredElsewhere} more {model.coveredElsewhere === 1 ? "target uses" : "targets use"} parts already shown.</p> : null}
      </div>
   );
}
