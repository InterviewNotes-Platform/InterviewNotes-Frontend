"use client";

import { useEffect, useMemo } from "react";
import type { Comparison, Decision, InspectorRow, Parameter, ParameterOutcome } from "./sceneTypes";

/**
 * The What-if explorer (approved FE-3R §5): bounded authored parameter stops as segmented controls. Outcomes and
 * deltas are looked up from the reviewed table verbatim — never computed, never generated. The all-default
 * combination is the baseline every delta is relative to.
 */
export type ParameterSelection = Record<string, string>;

export const defaultParameterSelection = (parameters: readonly Parameter[]): ParameterSelection => Object.fromEntries(parameters.map((parameter) => [parameter.parameter_id, parameter.default_stop_id]));

/** Controlled: the card owns the selection so the same current stops can be drawn as badges on the canvas. */
export function ParameterExplorer({ parameters, outcomes, selection, setSelection }: { parameters: readonly Parameter[]; outcomes: readonly ParameterOutcome[]; selection: ParameterSelection; setSelection: React.Dispatch<React.SetStateAction<ParameterSelection>> }) {
   const row = useMemo(
      () => outcomes.find((outcome) => parameters.every((parameter) => outcome.combination[parameter.parameter_id] === selection[parameter.parameter_id])) ?? null,
      [outcomes, parameters, selection],
   );
   const isDefault = parameters.every((parameter) => selection[parameter.parameter_id] === parameter.default_stop_id);
   return (
      <div className="mt-3 space-y-4" data-parameter-explorer="">
         {parameters.map((parameter) => (
            <fieldset key={parameter.parameter_id} className="m-0 border-0 p-0">
               <legend className="text-supporting font-medium text-foreground">{parameter.label}</legend>
               <p className="m-0 mb-1 text-supporting text-muted-foreground">{parameter.description}</p>
               <div className="flex flex-wrap gap-1" role="group" aria-label={`${parameter.label} stops`}>
                  {parameter.stops.map((stop) => {
                     const active = selection[parameter.parameter_id] === stop.stop_id;
                     return (
                        <button
                           key={stop.stop_id}
                           type="button"
                           aria-pressed={active}
                           onClick={() => setSelection((current) => ({ ...current, [parameter.parameter_id]: stop.stop_id }))}
                           className={`inline-flex min-h-11 items-center rounded-md border px-3 text-supporting font-medium transition-micro focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${active ? "border-foreground/60 bg-foreground/10 text-foreground" : "border-border text-muted-foreground hover:border-foreground/40"}`}
                        >
                           {stop.label}
                        </button>
                     );
                  })}
               </div>
            </fieldset>
         ))}
         {row ? (
            <div className="rounded-lg border border-border bg-card/70 p-3" aria-live="polite">
               <p className="m-0 text-body font-medium">{isDefault ? "Baseline: every control at its default stop." : "Outcome for the selected stops"}</p>
               <p className="m-0 mt-1 text-supporting text-muted-foreground">{row.outcome}</p>
               {row.deltas.length ? (
                  <ul className="m-0 mt-2 space-y-1 pl-5 text-supporting">
                     {row.deltas.map((delta) => (
                        <li key={delta.label}>
                           <span className="text-foreground">{delta.label}</span>{" "}
                           <span className="text-muted-foreground">
                              {delta.direction === "stays_flat" ? "stays flat" : `${delta.direction}${delta.magnitude ? ` (${delta.magnitude})` : ""}`}
                           </span>
                        </li>
                     ))}
                  </ul>
               ) : null}
            </div>
         ) : (
            // A defensive empty state for malformed data only: the contract requires exactly one row per combination.
            <p className="text-supporting text-muted-foreground">No reviewed outcome exists for this combination.</p>
         )}
      </div>
   );
}

/** The component inspector (§5): selecting a component shows exactly its authored row — never inferred facts. */
export function ComponentInspector({ row, decisions, nodeLabel, onClose }: { row: InspectorRow; decisions: readonly Decision[]; nodeLabel: (nodeId: string) => string; onClose: () => void }) {
   const linked = row.linked_decision_ids.flatMap((id) => {
      const decision = decisions.find((candidate) => candidate.decision_id === id);
      return decision ? [decision] : [];
   });
   useEffect(() => {
      // The inspector is a non-modal panel, but every other FE-3R disclosure closes on Escape; onClose returns
      // focus to the component that opened it, the same as the Close button.
      const escape = (event: KeyboardEvent) => {
         // Respect a handler closer to the target that already claimed this Escape.
         if (event.key === "Escape" && !event.defaultPrevented) onClose();
      };
      document.addEventListener("keydown", escape);
      return () => document.removeEventListener("keydown", escape);
   }, [onClose]);
   return (
      <div className="mt-3 rounded-lg border border-border bg-card/70 p-3" data-component-inspector="" aria-live="polite">
         <div className="flex items-start justify-between gap-2">
            <p className="m-0 text-body font-medium">{nodeLabel(row.node_id)}</p>
            <button type="button" onClick={onClose} className="inline-flex min-h-11 items-center rounded-md px-2 text-supporting font-medium text-muted-foreground transition-micro hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
               Close
            </button>
         </div>
         <p className="m-0 mt-1 text-supporting text-muted-foreground">{row.responsibility}</p>
         {row.scales_with?.length ? (
            <>
               <p className="m-0 mt-2 text-supporting font-medium text-foreground">Scales with</p>
               <ul className="m-0 mt-1 space-y-1 pl-5 text-supporting text-muted-foreground">
                  {row.scales_with.map((entry) => (
                     <li key={entry}>{entry}</li>
                  ))}
               </ul>
            </>
         ) : null}
         {row.interfaces.length ? (
            <>
               <p className="m-0 mt-2 text-supporting font-medium text-foreground">Interfaces</p>
               <ul className="m-0 mt-1 space-y-1 pl-5 text-supporting text-muted-foreground">
                  {row.interfaces.map((entry) => (
                     <li key={entry}>{entry}</li>
                  ))}
               </ul>
            </>
         ) : null}
         <p className="m-0 mt-2 text-supporting font-medium text-foreground">Failure modes</p>
         <ul className="m-0 mt-1 space-y-1 pl-5 text-supporting text-muted-foreground">
            {row.failure_modes.map((entry) => (
               <li key={entry}>{entry}</li>
            ))}
         </ul>
         {linked.length ? (
            <>
               <p className="m-0 mt-2 text-supporting font-medium text-foreground">Linked decisions</p>
               <ul className="m-0 mt-1 space-y-1 pl-5 text-supporting text-muted-foreground">
                  {linked.map((decision) => (
                     <li key={decision.decision_id}>{decision.title}</li>
                  ))}
               </ul>
            </>
         ) : null}
      </div>
   );
}

/** One decision comparison (§5 "Compare: the design without X"): chosen and alternative side by side, plain text. */
export function TradeoffComparison({ comparison, decision, number }: { comparison: Comparison; decision: Decision; number?: number }) {
   return (
      <div className="rounded-lg border border-border bg-card/70 p-3" data-tradeoff-comparison="">
         <p className="m-0 text-body font-medium">
            {number !== undefined ? (
               // The cross-reference number matches the pin drawn on the governed components in the diagram.
               <span aria-hidden="true" className="mr-1.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-foreground/50 align-middle text-[0.65rem] font-semibold leading-none">
                  {number}
               </span>
            ) : null}
            {decision.title}
            {number !== undefined ? <span className="sr-only">{` (decision ${number})`}</span> : null}
         </p>
         <div className="mt-2 grid gap-3 sm:grid-cols-2">
            <div>
               <p className="m-0 text-supporting font-medium text-foreground">Chosen</p>
               <p className="m-0 mt-0.5 text-supporting text-muted-foreground">{comparison.chosen}</p>
            </div>
            <div>
               <p className="m-0 text-supporting font-medium text-foreground">The design without it</p>
               <p className="m-0 mt-0.5 text-supporting text-muted-foreground">{comparison.alternative}</p>
            </div>
         </div>
         <ul className="m-0 mt-2 space-y-1 pl-5 text-supporting text-muted-foreground">
            <li>
               <span className="text-foreground">Serves:</span> {comparison.serves}
            </li>
            <li>
               <span className="text-foreground">Costs:</span> {comparison.costs}
            </li>
            <li>
               <span className="text-foreground">Better when:</span> {comparison.better_when}
            </li>
         </ul>
      </div>
   );
}
