"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { GraphSource } from "@/lib/behavioral-v2/flag";
import type { ImportBatch } from "@/lib/behavioral-v2/types";
import { PRIVACY_HREF } from "@/lib/privacy";
import { clearAllAnswerDrafts } from "./practiceDrafts";
import { EntitlementNotice, PremiumBadge } from "./PremiumGate";
import type { GraphActions } from "./useBehavioralGraph";
import { failureText, FOCUS_VISIBLE_RING, PANEL, focusSoon } from "./ui";

type Props = { client: BehavioralClient; actions: GraphActions; source: GraphSource; importEnabled?: boolean; refreshKey?: unknown; onReset?: (sample: boolean) => void };

/**
 * Export and delete-all are the P7 routes (spec §5): the export document gains a `behavioral_v2` section and delete-all
 * removes graph rows with P7 rows. Against the API the existing Prepare data page owns them; on the local fake they run
 * here against the fake. Deletion-journal recovery is an operator runbook (spec §6, OB-9), not a user action.
 */
export function DataPanel({ client, actions, source, importEnabled = false, refreshKey, onReset }: Props) {
   const [typed, setTyped] = useState("");
   const [resetTo, setResetTo] = useState<"sample" | "empty" | null>(null);
   const resetSampleButton = useRef<HTMLButtonElement>(null);
   const startEmptyButton = useRef<HTMLButtonElement>(null);
   const cancelResetButton = useRef<HTMLButtonElement>(null);
   const dataHeading = useRef<HTMLHeadingElement>(null);
   const confirmInput = useRef<HTMLInputElement>(null);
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
         <h2 id="bv2-data" ref={dataHeading} tabIndex={-1} className={`rounded-sm text-h4 font-semibold ${FOCUS_VISIBLE_RING}`}>
            Your data
         </h2>
         <p className="text-sm">
            {source === "api" ? "Check whether AI consent is active or withdraw it in " : "The local preview does not send data to an AI provider. Read more in "}
            <Link href={PRIVACY_HREF} className="underline underline-offset-4">Privacy &amp; AI Use</Link>.
         </p>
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
                     if (r.status === "ok") {
                        clearAllAnswerDrafts();
                        setTyped("");
                        // Submitted with Enter, focus is still inside the confirmation field whose job just
                        // finished; release it explicitly so the completion move is not a steal out of editing.
                        confirmInput.current?.blur();
                        focusSoon(() => dataHeading.current);
                     }
                  }}
               >
                  <h3 className="text-sm font-semibold">Delete everything</h3>
                  <Field label='Type "delete" to confirm' className="max-w-xs" description="Removes every experience, fact, story and mapping in this preview.">
                     <Input ref={confirmInput} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                  </Field>
                  <Button type="submit" size="sm" variant="destructive" disabled={actions.busy || typed !== "delete"}>
                     Delete all
                  </Button>
               </form>
            </>
         )}

         {importEnabled ? <ImportMetadata client={client} actions={actions} refreshKey={refreshKey} /> : null}

         <div className="space-y-2">
            <h3 className="text-sm font-semibold">Deletion and backups</h3>
            <p id={journalNote} className="text-muted-foreground text-sm">
               {source === "api" ? (
                  <>
                     When you delete something, a deletion journal keeps it deleted even if a backup is later restored. Export and full deletion are always available on{" "}
                     <Link href="/prepare/data" className="underline underline-offset-4">
                        the preparation data page
                     </Link>
                     . Restores are handled by our operators; there is nothing for you to do here.
                  </>
               ) : (
                  "When you delete something, a deletion journal keeps it deleted even if a backup is later restored. The design is approved and the service side is built, but it is not running yet, so this preview stores no real career data. Restores are handled by our operators; there is nothing for you to do here."
               )}
            </p>
         </div>

         {source === "fake" && onReset ? (
            <div className="space-y-2 border-t border-border pt-4">
               <h3 className="text-sm font-semibold">Local sample</h3>
               <p className="text-muted-foreground text-sm">This page runs on a local fake: data stays in this browser and is synthetic unless you type your own.</p>
               {resetTo ? (
                  <div className="space-y-2">
                     <p className="text-sm">
                        {resetTo === "sample" ? "Reset to the sample?" : "Start empty?"} This replaces everything saved in this browser, including facts and stories you typed.
                     </p>
                     <div className="flex flex-wrap gap-2">
                        <Button size="sm" variant="outline" onClick={() => onReset(resetTo === "sample")}>
                           {resetTo === "sample" ? "Replace with sample" : "Erase and start empty"}
                        </Button>
                        <Button
                           ref={cancelResetButton}
                           size="sm"
                           variant="ghost"
                           onClick={() => {
                              const target = resetTo === "sample" ? resetSampleButton : startEmptyButton;
                              setResetTo(null);
                              focusSoon(() => target.current);
                           }}
                        >
                           Cancel
                        </Button>
                     </div>
                  </div>
               ) : (
                  <div className="flex flex-wrap gap-2">
                     <Button
                        ref={resetSampleButton}
                        size="sm"
                        variant="outline"
                        onClick={() => {
                           setResetTo("sample");
                           focusSoon(() => cancelResetButton.current);
                        }}
                     >
                        Reset sample
                     </Button>
                     <Button
                        ref={startEmptyButton}
                        size="sm"
                        variant="ghost"
                        onClick={() => {
                           setResetTo("empty");
                           focusSoon(() => cancelResetButton.current);
                        }}
                     >
                        Start empty
                     </Button>
                  </div>
               )}
            </div>
         ) : null}
      </section>
   );
}

function ImportMetadata({ client, actions, refreshKey }: { client: BehavioralClient; actions: GraphActions; refreshKey?: unknown }) {
   const [rows, setRows] = useState<ImportBatch[] | null>(null);
   const [locked, setLocked] = useState(false);
   const [error, setError] = useState<string | null>(null);
   const [confirming, setConfirming] = useState<string | null>(null);
   const deleteButtons = useRef(new Map<string, HTMLButtonElement>());
   const cancelDeleteButton = useRef<HTMLButtonElement>(null);
   const importHeading = useRef<HTMLHeadingElement>(null);

   const load = async () => {
      const result = await client.listImports();
      if (result.status === "ok") {
         setRows(result.data);
         setLocked(false);
         setError(null);
      } else if (result.status === "entitlement") {
         setRows(null);
         setLocked(true);
         setError(null);
      } else {
         setLocked(false);
         setError(failureText(result));
      }
   };

   useEffect(() => {
      let live = true;
      void client.listImports().then((result) => {
         if (!live) return;
         if (result.status === "ok") {
            setRows(result.data);
            setLocked(false);
            setError(null);
         } else if (result.status === "entitlement") {
            setRows(null);
            setLocked(true);
            setError(null);
         } else {
            setLocked(false);
            setError(failureText(result));
         }
      });
      return () => {
         live = false;
      };
   }, [client, refreshKey]);

   const remove = async (row: ImportBatch) => {
      const result = await actions.run(() => client.deleteImport(row.id), "Import batch metadata deleted. The facts it suggested remain in your timeline for you to manage.");
      if (result.status === "ok") {
         setRows((current) => current?.filter((item) => item.id !== row.id) ?? null);
         setConfirming(null);
         focusSoon(() => importHeading.current);
      }
   };

   return (
      <section aria-label="Import batch metadata" className="space-y-2">
         <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
               <h3 ref={importHeading} tabIndex={-1} className={`rounded-sm text-sm font-semibold ${FOCUS_VISIBLE_RING}`}>Import batch metadata</h3>
               <PremiumBadge />
            </div>
            {!locked ? (
               <Button size="sm" variant="ghost" disabled={actions.busy} onClick={() => void load()}>
                  Refresh
               </Button>
            ) : null}
         </div>
         <p className="text-muted-foreground text-sm">
            These rows record only the source kind, time and number of facts suggested. They never contain the pasted text or the target experience. Deleting a row does not delete the facts; those stay in the timeline until you reject, correct or delete them there.
         </p>
         {locked ? (
            <EntitlementNotice message="This feature needs Premium. Résumé and profile import metadata is available on Premium; your timeline, stories, readiness, and export/delete stay available on Free." />
         ) : null}
         {error ? <p role="alert" className="text-destructive text-sm">{error}</p> : null}
         {rows === null && !error && !locked ? <p className="text-muted-foreground text-sm">Reading import metadata…</p> : null}
         {rows?.length ? (
            <ul className="space-y-2">
               {rows.map((row) => (
                  <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border p-2 text-sm">
                     <span>
                        {row.source === "resume_text" ? "Résumé text" : "Profile text"} · <time dateTime={row.created_at}>{new Date(row.created_at).toLocaleString()}</time> · {row.claim_count} {row.claim_count === 1 ? "fact" : "facts"}
                     </span>
                     {confirming === row.id ? (
                        <span className="flex items-center gap-2">
                           <Button size="sm" variant="destructive" disabled={actions.busy} onClick={() => void remove(row)}>
                              Delete metadata
                           </Button>
                           <Button
                              ref={cancelDeleteButton}
                              size="sm"
                              variant="ghost"
                              disabled={actions.busy}
                              onClick={() => {
                                 setConfirming(null);
                                 focusSoon(() => deleteButtons.current.get(row.id) ?? null);
                              }}
                           >
                              Cancel
                           </Button>
                        </span>
                     ) : (
                        <Button
                           ref={(element) => {
                              if (element) deleteButtons.current.set(row.id, element);
                              else deleteButtons.current.delete(row.id);
                           }}
                           size="sm"
                           variant="outline"
                           disabled={actions.busy}
                           onClick={() => {
                              setConfirming(row.id);
                              focusSoon(() => cancelDeleteButton.current);
                           }}
                        >
                           Delete metadata…
                        </Button>
                     )}
                  </li>
               ))}
            </ul>
         ) : rows ? (
            <p className="text-muted-foreground text-sm">No import batches yet.</p>
         ) : null}
      </section>
   );
}
