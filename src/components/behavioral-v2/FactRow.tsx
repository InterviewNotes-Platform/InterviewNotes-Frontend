"use client";

import { useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import { CLAIM_KINDS, type Claim, type ClaimKind } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import type { GraphActions } from "./useBehavioralGraph";
import { CLAIM_KIND_LABEL, SELECT } from "./ui";

const STATUS_LABEL: Record<Claim["status"], string> = { suggested: "Unconfirmed", confirmed: "Confirmed", rejected: "Not accurate" };

export function ConfidentialBadge() {
   return (
      <Badge variant="outline" className="border-dashed">
         Confidential · hidden from prep
      </Badge>
   );
}

/**
 * One fact with its decision controls. A suggestion offers Confirm, Edit and confirm, and Not accurate; a confirmed fact
 * offers Correct (a new version: linked stories are flagged for review) and Not accurate. Nothing changes without a click.
 */
export function FactRow({ claim, client, actions }: { claim: Claim; client: BehavioralClient; actions: GraphActions }) {
   const [editing, setEditing] = useState(false);
   const [text, setText] = useState(claim.text);
   const [kind, setKind] = useState<ClaimKind>(claim.kind);
   const suggested = claim.status === "suggested";
   const rejected = claim.status === "rejected";

   const decide = async (decision: "confirm" | "reject", edit?: { text: string; kind: ClaimKind }) => {
      const result = await actions.run(
         () => client.decideClaim(claim.id, { decision, version: claim.version, ...(edit ?? {}) }),
         decision === "reject" ? "Marked not accurate. It will not be used." : edit && claim.status === "confirmed" ? "Fact corrected. Stories using it are flagged for review." : "Fact confirmed.",
      );
      if (result.status === "ok") setEditing(false);
   };

   return (
      <li className={cn("rounded-lg border p-3", suggested ? "border-dashed border-[var(--primary-text)]/50" : "border-border", rejected && "opacity-75")}>
         {editing ? (
            <form
               className="space-y-3"
               onSubmit={(event) => {
                  event.preventDefault();
                  void decide("confirm", { text: text.trim(), kind });
               }}
            >
               <Field label="Fact, in your words" required>
                  <Textarea value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} className="min-h-20" />
               </Field>
               <Field label="Kind" className="max-w-56">
                  <select className={SELECT} value={kind} onChange={(e) => setKind(e.target.value as ClaimKind)}>
                     {CLAIM_KINDS.map((k) => (
                        <option key={k} value={k}>
                           {CLAIM_KIND_LABEL[k]}
                        </option>
                     ))}
                  </select>
               </Field>
               <div className="flex flex-wrap gap-2">
                  <Button type="submit" size="sm" disabled={actions.busy || !text.trim()}>
                     {suggested ? "Save and confirm" : "Save correction"}
                  </Button>
                  <Button
                     type="button"
                     size="sm"
                     variant="ghost"
                     onClick={() => {
                        setEditing(false);
                        setText(claim.text);
                        setKind(claim.kind);
                     }}
                  >
                     Cancel
                  </Button>
               </div>
            </form>
         ) : (
            <>
               <p className={cn("text-body", rejected && "line-through decoration-1")}>{claim.text}</p>
               <div className="mt-2 flex flex-wrap items-center gap-1.5">
                  <Badge variant="secondary">{CLAIM_KIND_LABEL[claim.kind]}</Badge>
                  <Badge variant={claim.status === "confirmed" ? "default" : "outline"}>{STATUS_LABEL[claim.status]}</Badge>
                  {claim.sensitivity === "confidential" ? <ConfidentialBadge /> : null}
                  <span className="text-muted-foreground text-xs">{claim.provenance === "manual" ? "Typed by you" : "Suggested from your notes"}</span>
               </div>
               <div className="mt-3 flex flex-wrap gap-2">
                  {suggested ? (
                     <Button size="sm" disabled={actions.busy} onClick={() => void decide("confirm")} aria-label={`Confirm: ${claim.text}`}>
                        Confirm
                     </Button>
                  ) : null}
                  {rejected ? (
                     <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => void decide("confirm")} aria-label={`Confirm instead: ${claim.text}`}>
                        Confirm instead
                     </Button>
                  ) : (
                     <Button size="sm" variant="outline" disabled={actions.busy} onClick={() => setEditing(true)} aria-label={`${suggested ? "Edit" : "Correct"}: ${claim.text}`}>
                        {suggested ? "Edit and confirm" : "Correct"}
                     </Button>
                  )}
                  {!rejected ? (
                     <Button size="sm" variant="ghost" disabled={actions.busy} onClick={() => void decide("reject")} aria-label={`Not accurate: ${claim.text}`}>
                        Not accurate
                     </Button>
                  ) : null}
               </div>
            </>
         )}
      </li>
   );
}
