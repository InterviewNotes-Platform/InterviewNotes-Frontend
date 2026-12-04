"use client";

import Link from "next/link";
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
 * Export and delete-all are the P7 routes (spec §5): the export document gains a `behavioral_v2` section and delete-all
 * removes graph rows with P7 rows. Against the API the existing Prepare data page owns them; on the local fake they run
 * here against the fake. Deletion-journal recovery is an operator runbook (spec §6, OB-9), not a user action.
 */
export function DataPanel({ client, actions, source, onReset }: Props) {
   const [typed, setTyped] = useState("");
   const journalNote = useId();

   const exportJson = async () => {
      const result = await actions.run(() => client.exportJson(), "Export ready: interviewnotes-prep-export.json.");
      if (result.status !== "ok") return;
      const url = URL.createObjectURL(new Blob([JSON.stringify(result.data, null, 2)], { type: "application/json" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = "interviewnotes-prep-export.json";
      link.click();
      URL.revokeObjectURL(url);
   };

   return (
      <section aria-labelledby="bv2-data" className={`${PANEL} space-y-5`}>
         <h2 id="bv2-data" className="text-h4 font-semibold">
            Your data
         </h2>
         {source === "api" ? (
            <p className="text-sm">
               Export and delete everything, including this page, from{" "}
               <Link href="/prepare/data" className="underline underline-offset-4">
                  your preparation data
               </Link>
               .
            </p>
         ) : (
            <>
               <div className="space-y-2">
                  <h3 className="text-sm font-semibold">Export</h3>
                  <p className="text-muted-foreground text-sm">The preparation export as JSON, with experiences, facts and their history, links and mappings in its Behavioral section.</p>
                  <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => void exportJson()}>
                     Download JSON
                  </Button>
               </div>
               <form
                  className="space-y-2"
                  onSubmit={async (event) => {
                     event.preventDefault();
                     if (typed !== "delete") return;
                     const r = await actions.run(() => client.deleteAll(), "Everything in this local preview was deleted.");
                     if (r.status === "ok") setTyped("");
                  }}
               >
                  <h3 className="text-sm font-semibold">Delete everything</h3>
                  <Field label='Type "delete" to confirm' className="max-w-xs" description="Removes every experience, fact, story and mapping in this preview.">
                     <Input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                  </Field>
                  <Button type="submit" size="sm" variant="destructive" disabled={actions.busy || typed !== "delete"}>
                     Delete all
                  </Button>
               </form>
            </>
         )}

         <div className="space-y-2">
            <h3 className="text-sm font-semibold">Deletion and backups</h3>
            <Button size="sm" variant="outline" disabled aria-describedby={journalNote}>
               Deletion journal
            </Button>
            <p id={journalNote} className="text-muted-foreground text-sm">
               Not available yet: the journal that keeps deleted data deleted after a backup restore waits on an owner decision. Until then, no real career data is stored.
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
