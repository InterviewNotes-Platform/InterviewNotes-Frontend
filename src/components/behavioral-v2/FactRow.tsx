"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { Claim } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import type { GraphActions } from "./useBehavioralGraph";
import { CLAIM_KIND_LABEL, focusSoon } from "./ui";

const STATUS_LABEL: Record<Claim["status"], string> = { suggested: "Unconfirmed", confirmed: "Confirmed", rejected: "Not accurate" };

function provenanceLabel(provenance: Claim["provenance"], suggested: boolean): string {
   switch (provenance) {
      case "manual":
         return suggested ? "From your notes" : "Typed by you";
      case "ai_capture":
         return suggested ? "AI suggestion, not yet yours" : "AI suggestion you confirmed";
      case "resume_import":
         return suggested ? "Imported, not yet yours" : "Imported from your text, confirmed";
      case "check_in":
         return suggested ? "From check-in, not yet yours" : "From check-in, confirmed";
      case "debrief":
         return suggested ? "From debrief, not yet yours" : "From debrief, confirmed";
   }
}

export function ConfidentialBadge() {
   return (
      <Badge variant="outline" className="border-dashed">
         Confidential · hidden from prep
      </Badge>
   );
}

/**
 * One fact with its controls. A suggestion offers Confirm, Edit and confirm, and Not accurate (`/decision`); a confirmed
 * fact offers Correct and one-step Undo (`/correct`, `/undo`: a new version, so linked stories are flagged for review).
 */
export function FactRow({ claim, client, actions, pinnedVersion, storyActions }: { claim: Claim; client: BehavioralClient; actions: GraphActions; pinnedVersion?: number; storyActions?: ReactNode }) {
   const [editing, setEditing] = useState(false);
   const [text, setText] = useState(claim.text);
   const editButton = useRef<HTMLButtonElement>(null);
   const textInput = useRef<HTMLTextAreaElement>(null);
   const suggested = claim.status === "suggested";
   const rejected = claim.status === "rejected";

   useEffect(() => {
      if (editing) focusSoon(() => textInput.current);
   }, [editing]);

   const done = () => {
      setEditing(false);
      requestAnimationFrame(() => {
         const row = document.getElementById(`fact-${claim.id}`);
         (row?.getClientRects().length ? row : document.getElementById(`exp-${claim.experience_id}-card`))?.focus();
      });
   };
   const decide = async (decision: "confirm" | "reject", edit?: { text: string }) => {
      const result = await actions.run(
         () => client.decideClaim(claim.id, { decision, expected_version: claim.version, ...(edit ?? {}) }),
         decision === "reject" ? "Marked not accurate. It will not be used." : "Fact confirmed.",
      );
      if (result.status === "ok") done();
   };
   const correct = async (edit: { text: string }) => {
      const result = await actions.run(() => client.correctClaim(claim.id, { expected_version: claim.version, ...edit }), "Fact corrected. Stories using it are flagged for review.");
      if (result.status === "ok") done();
   };
   const undo = async () => {
      const result = await actions.run(() => client.undoClaim(claim.id, claim.version), "Last change undone. Stories using it are flagged for review.");
      if (result.status === "invalid")
         actions.announce(
            "error",
            result.fields.some((f) => (f.reason as string) === "linked")
               ? "Can't undo: a story uses this fact, and undoing would make it unconfirmed again. Unlink it from the story first."
               : "Nothing to undo: this fact has not been corrected.",
         );
      if (result.status === "ok") done();
   };

   return (
      <li id={`fact-${claim.id}`} tabIndex={-1} className={cn("rounded-lg border p-3 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50", suggested ? "border-dashed border-[var(--primary-text)]/50" : "border-border", rejected && "opacity-75")}>
         {editing ? (
            <form
               className="space-y-3"
               onSubmit={(event) => {
                  event.preventDefault();
                  void (suggested ? decide("confirm", { text: text.trim() }) : correct({ text: text.trim() }));
               }}
            >
               <Field label="Fact, in your words" required description={pinnedVersion === undefined ? undefined : "Saving creates a new version. All stories that use this fact will need review."}>
                  <Textarea ref={textInput} value={text} maxLength={1000} onChange={(e) => setText(e.target.value)} className="min-h-20" />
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
                        setText(claim.text);
                        setEditing(false);
                        focusSoon(() => editButton.current);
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
                  <span className="text-muted-foreground text-xs">{provenanceLabel(claim.provenance, suggested)}</span>
               </div>
               {pinnedVersion !== undefined ? (
                  <p className="mt-2 text-xs text-muted-foreground">
                     Pinned v{pinnedVersion} · current v{claim.version}{claim.version > pinnedVersion ? " · Changed since this story used it" : ""}
                  </p>
               ) : null}
               {claim.source_excerpt ? (
                  <blockquote className="text-muted-foreground mt-2 border-l-2 border-border pl-3 text-sm">
                     <span className="sr-only">From your notes: </span>“{claim.source_excerpt}”
                  </blockquote>
               ) : null}
               {rejected ? (
                  <p className="text-muted-foreground mt-2 text-xs">Not used anywhere. Removed for good after 30 days.</p>
               ) : !suggested || pinnedVersion === undefined ? (
                  <div className="mt-3 flex flex-wrap gap-2">
                     {suggested && pinnedVersion === undefined ? (
                        <Button size="sm" disabled={actions.busy} onClick={() => void decide("confirm")} aria-label={`Confirm: ${claim.text}`}>
                           Confirm
                        </Button>
                     ) : null}
                     {!suggested || pinnedVersion === undefined ? <Button ref={editButton} size="sm" variant="outline" disabled={actions.busy} onClick={() => setEditing(true)} aria-label={`${suggested ? "Edit" : "Correct"}: ${claim.text}`}>
                        {suggested ? "Edit and confirm" : "Correct"}
                     </Button> : null}
                     {pinnedVersion !== undefined ? null : suggested ? (
                        <Button size="sm" variant="ghost" disabled={actions.busy} onClick={() => void decide("reject")} aria-label={`Not accurate: ${claim.text}`}>
                           Not accurate
                        </Button>
                     ) : (
                        <Button size="sm" variant="ghost" disabled={actions.busy} onClick={() => void undo()} aria-label={`Undo last change: ${claim.text}`}>
                           Undo last change
                        </Button>
                     )}
                  </div>
               ) : null}
               {storyActions}
            </>
         )}
      </li>
   );
}
