"use client";

import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { GraphSource } from "@/lib/behavioral-v2/flag";
import type { GraphActions } from "./useBehavioralGraph";
import { PANEL } from "./ui";

type Props = { client: BehavioralClient; actions: GraphActions; source: GraphSource; onReset?: (sample: boolean) => void };

/**
 * Export and delete. Export reads the graph (`GET /me/prep/graph`, spec §6). Delete-all and deletion-journal recovery need
 * the backend extensions (L1-T5, OB-9); against the API they stay visibly disabled rather than pretending to work.
 */
export function DataPanel({ client, actions, source, onReset }: Props) {
   const [typed, setTyped] = useState("");
   const gated = source === "api";
   const deleteNote = useId();
   const restoreNote = useId();

   const exportJson = async () => {
      const result = await actions.run(() => client.exportGraph(), "Export ready: behavioral-graph.json.");
      if (result.status !== "ok") return;
      const url = URL.createObjectURL(new Blob([JSON.stringify({ behavioral_v2: result.data }, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "behavioral-graph.json";
      link.click();
      URL.revokeObjectURL(url);
   };

   return (
      <section aria-labelledby="bv2-data" className={`${PANEL} space-y-5`}>
         <h2 id="bv2-data" className="text-h4 font-semibold">
            Your data
         </h2>
         <div className="space-y-2">
            <h3 className="text-sm font-semibold">Export</h3>
            <p className="text-muted-foreground text-sm">Everything on this page as JSON: experiences, facts with their status, stories, links and mappings.</p>
            <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => void exportJson()}>
               Download JSON
            </Button>
         </div>

         <form
            className="space-y-2"
            onSubmit={async (event) => {
               event.preventDefault();
               if (gated || typed !== "delete") return;
               const r = await actions.run(() => client.deleteAll(), "All Behavioral V2 data on this page was deleted.");
               if (r.status === "ok") setTyped("");
            }}
         >
            <h3 className="text-sm font-semibold">Delete everything</h3>
            <Field label='Type "delete" to confirm' className="max-w-xs" description={gated ? undefined : "Removes every experience, fact, story and mapping here."}>
               <Input value={typed} onChange={(e) => setTyped(e.target.value)} disabled={gated} autoComplete="off" />
            </Field>
            <Button type="submit" size="sm" variant="destructive" disabled={gated || actions.busy || typed !== "delete"} aria-describedby={gated ? deleteNote : undefined}>
               Delete all
            </Button>
            {gated ? (
               <p id={deleteNote} className="text-muted-foreground text-sm">
                  Not available yet: the server&apos;s delete-all does not cover this data until its extension ships.
               </p>
            ) : null}
         </form>

         <div className="space-y-2">
            <h3 className="text-sm font-semibold">Deletion and backups</h3>
            <Button size="sm" variant="outline" disabled aria-describedby={restoreNote}>
               Check deletion journal
            </Button>
            <p id={restoreNote} className="text-muted-foreground text-sm">
               Not available yet: making sure deleted data stays deleted after a backup restore is still being decided. Until then, real career data is not stored.
            </p>
         </div>

         {source === "fake" && onReset ? (
            <div className="space-y-2 border-t border-border pt-4">
               <h3 className="text-sm font-semibold">Local sample</h3>
               <p className="text-muted-foreground text-sm">This page runs on a local fake: data stays in this browser and is synthetic unless you type your own.</p>
               <div className="flex flex-wrap gap-2">
                  <Button size="sm" variant="outline" onClick={() => onReset(true)}>
                     Reset sample
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => onReset(false)}>
                     Start empty
                  </Button>
               </div>
            </div>
         ) : null}
      </section>
   );
}
