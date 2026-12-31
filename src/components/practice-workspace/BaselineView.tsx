"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import dynamic from "next/dynamic";
import { createDiagramEngine, type DiagramEngine } from "@/lib/practice-graph/diagramSave";
import { useGraphEditorMaybe } from "@/components/practice-graph/useGraphEditor";
import type { Position } from "@/lib/practice-workspace/types";
import { STAGE_COPY, stageFields } from "@/lib/practice-workspace/stages";
import type { ChangedConstraintState } from "./useChangedConstraint";
import { usePracticeSession } from "./practiceSession";

const LazyBaselineCanvas = dynamic(() => import("./BaselineCanvas").then((module) => module.BaselineCanvas), {
   ssr: false,
   loading: () => (
      <p role="status" className="py-12 text-center text-body text-muted-foreground">
         Loading the design canvas…
      </p>
   ),
});

/**
 * The frozen pre-release baseline, read-only end to end: "From before the change. You can look, not edit." The drawing
 * renders through a halted engine — nothing it shows can accept a write — and because a snapshot carries no layout, the
 * parts fall into the canvas's own deterministic slots rather than the exact spots the learner placed them; the words
 * and the connections are exactly as they were. The learner's live work is untouched behind this view.
 */
export function BaselineView({ change, onBack }: { change: ChangedConstraintState; onBack: () => void }) {
   const { client } = usePracticeSession();
   const [engine, setEngine] = useState<DiagramEngine | null>(null);
   // Asked once per opening of the view: the load is the learner-facing read, and a failure waits for the Try again
   // press rather than refiring on every render — the state object is a fresh identity each time.
   const asked = useRef(false);
   useEffect(() => {
      if (asked.current) return;
      asked.current = true;
      change.loadBaseline();
   }, [change]);
   const baseline = change.baseline;
   const editor = useGraphEditorMaybe(engine, true);
   useEffect(() => {
      if (!baseline || baseline === "loading" || baseline === "failed") return;
      // The engine is built off the render path, exactly as the review page's read-only diagram builds its own.
      let built: DiagramEngine | null = null;
      let current = true;
      void Promise.resolve().then(() => {
         if (!current) return;
         built = createDiagramEngine(
            client,
            "baseline",
            { version: 1, graph: baseline.graph, layout: null, graph_hash: baseline.graph_hash, topology_hash: baseline.topology_hash, structure_findings: [], tombstones: [] },
            () => undefined
         );
         built.halt();
         setEngine(built);
      });
      return () => {
         current = false;
         built?.dispose();
      };
   }, [baseline, client]);

   return (
      <section aria-label="Before the change" className="grid min-w-0 gap-3">
         <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-4 gap-y-2">
            <p className="m-0 text-body text-muted-foreground">From before the change. You can look, not edit.</p>
            <Button type="button" variant="outline" className="min-h-11" onClick={onBack}>
               Back to now
            </Button>
         </div>
         {baseline === "loading" || baseline === null ? (
            <p role="status" className="m-0 text-body text-muted-foreground">
               Loading the before view…
            </p>
         ) : baseline === "failed" ? (
            <div role="alert" className="grid gap-2">
               <p className="m-0 text-body text-muted-foreground">The before view could not be loaded. Your work now is unaffected.</p>
               <div>
                  <Button
                     type="button"
                     variant="outline"
                     className="min-h-11"
                     onClick={() => {
                        change.loadBaseline();
                     }}
                  >
                     Try again
                  </Button>
               </div>
            </div>
         ) : (
            <>
               <div className="min-h-[24rem] rounded-lg border border-border">{editor ? <LazyBaselineCanvas editor={editor} /> : null}</div>
               <div className="grid gap-4">
                  {(Object.keys(baseline.stage_fields) as Position[]).map((position) => {
                     const fields = baseline.stage_fields[position] ?? {};
                     const entries = Object.entries(fields).filter(([, text]) => text.trim() !== "");
                     if (entries.length === 0) return null;
                     const labels = new Map(stageFields(position).map((field) => [field.key, field.label] as const));
                     return (
                        <section key={position} aria-label={`${STAGE_COPY[position].label} before the change`}>
                           <h2 className="m-0 text-supporting font-semibold text-muted-foreground">{STAGE_COPY[position].label}</h2>
                           <dl className="m-0 mt-2 grid gap-3">
                              {entries.map(([key, text]) => (
                                 <div key={key}>
                                    <dt className="text-supporting font-semibold text-muted-foreground">{labels.get(key) ?? key}</dt>
                                    <dd className="m-0 text-body whitespace-pre-wrap">{text}</dd>
                                 </div>
                              ))}
                           </dl>
                        </section>
                     );
                  })}
               </div>
            </>
         )}
      </section>
   );
}
