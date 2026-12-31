/** The save state in plain words, next to the actions: quiet when settled, honest when not. */

import type { SaveState } from "./autosave";

export function SaveLine({ state, onRetry }: { state: SaveState; onRetry: () => void }) {
   if (state === "saving") return <span className="text-[13px] text-muted-foreground">Saving…</span>;
   if (state === "saved") return <span className="text-[13px] text-muted-foreground">Saved</span>;
   if (state === "dirty") return <span className="text-[13px] text-muted-foreground">Saving…</span>;
   if (state === "failed")
      return (
         <span className="inline-flex items-center gap-2 text-[13px] text-muted-foreground">
            Could not save.
            <button type="button" onClick={onRetry} className="inline-flex min-h-11 cursor-pointer items-center px-1 text-[13px] font-semibold text-link underline-offset-2 hover:underline">
               Try again
            </button>
         </span>
      );
   if (state === "conflict") return <span className="text-[13px] text-muted-foreground">This was changed elsewhere. Your words here are kept.</span>;
   return null;
}
