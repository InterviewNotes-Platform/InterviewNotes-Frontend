import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { Recovery } from "./useStoryDraftRecovery";

interface Props {
   recovery: Recovery;
   discard: () => void;
   keepMine: () => void;
   loadSaved: () => void;
   keepWriting: () => void;
   loadServerDraft: () => void;
}

/**
 * The draft-recovery notices of the story forms, in the shape the editors already use: a restore notice with its
 * discard action, and the keep-mine / load-saved choice when the story moved on or two tabs write the same draft.
 * Nothing here is ever discarded silently; every control is a real button, so the keyboard path is the same as the
 * editor's other choices.
 */
export function DraftRecoveryNotice({ recovery, discard, keepMine, loadSaved, keepWriting, loadServerDraft }: Props) {
   if (recovery.phase === "restored") {
      return (
         <div role="status" className="flex flex-wrap items-center gap-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <p className="m-0 flex-1 text-supporting text-foreground">An unsaved draft was restored.</p>
            <Button type="button" variant="outline" aria-disabled={recovery.busy} className={cn(recovery.busy && "opacity-50")} onClick={() => !recovery.busy && discard()}>
               {recovery.busy ? "Discarding…" : "Discard draft"}
            </Button>
         </div>
      );
   }
   if (recovery.phase === "moved") {
      return (
         <div role="group" aria-label="Choose which version to keep" className="space-y-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <p className="m-0 text-supporting text-foreground">
               An unsaved draft exists, but this story was saved elsewhere after the draft was written. Nothing has been discarded; choose which text to keep.
            </p>
            <div className="flex flex-wrap gap-3">
               <Button type="button" aria-disabled={recovery.busy} className={cn(recovery.busy && "opacity-50")} onClick={() => !recovery.busy && keepMine()}>
                  Keep the draft
               </Button>
               <Button type="button" variant="outline" aria-disabled={recovery.busy} className={cn(recovery.busy && "opacity-50")} onClick={() => !recovery.busy && loadSaved()}>
                  {recovery.busy ? "Loading…" : "Load the saved story"}
               </Button>
            </div>
            <p className="m-0 text-supporting text-muted-foreground">
               Keep the draft restores the draft text into the form. Load the saved story drops the draft and keeps what is saved.
            </p>
         </div>
      );
   }
   if (recovery.phase === "conflict") {
      return (
         <div role="group" aria-label="Choose which version to keep" className="space-y-3 rounded-lg border border-border bg-muted/40 px-4 py-3">
            <p className="m-0 text-supporting text-foreground">
               This draft is being written somewhere else, perhaps in another tab. Nothing has been replaced yet; choose which text to keep.
            </p>
            <div className="flex flex-wrap gap-3">
               <Button type="button" aria-disabled={recovery.busy} className={cn(recovery.busy && "opacity-50")} onClick={() => !recovery.busy && keepWriting()}>
                  Keep mine
               </Button>
               <Button type="button" variant="outline" aria-disabled={recovery.busy} className={cn(recovery.busy && "opacity-50")} onClick={() => !recovery.busy && loadServerDraft()}>
                  {recovery.busy ? "Loading…" : "Load the other draft"}
               </Button>
            </div>
            <p className="m-0 text-supporting text-muted-foreground">
               Keep mine saves this form&apos;s text over the other draft. Load the other draft replaces what is here with it.
            </p>
         </div>
      );
   }
   return null;
}
