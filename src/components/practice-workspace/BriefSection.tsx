"use client";

import { useId, useState } from "react";
import { ChevronDown, FileText } from "lucide-react";
import type { ChallengeOut } from "@/lib/practice-workspace/types";
import { cn } from "@/lib/utils";
import { PromptBlocks } from "./PromptBlocks";

/**
 * The Problem brief as a section of the page that folds (the approved screen-6 arrangement), reachable from every stage
 * (P9-R-PRC-17). Folded it shows the givens' first line; open it holds the prompt the server released for this attempt.
 */
export function BriefSection({ challenge }: { challenge: ChallengeOut | null }) {
   const ids = useId();
   const [open, setOpen] = useState(false);
   const firstLine = (() => {
      for (const block of challenge?.prompt ?? []) {
         const text = "text" in block ? String(block.text) : "";
         const line = (text.trim().split("\n")[0] ?? "")
            .replace(/\*\*([^*]+)\*\*/g, "$1")
            .replace(/`([^`]+)`/g, "$1");
         if (line) return line;
      }
      return "";
   })();
   return (
      <section aria-label="The brief" className="rounded-lg border border-border bg-background">
         <button type="button" aria-expanded={open} aria-controls={`${ids}-body`} onClick={() => setOpen((value) => !value)} className="flex min-h-11 w-full items-center gap-2 px-4 py-2 text-left transition-micro hover:bg-surface">
            <FileText aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
            <span className="min-w-0 flex-1 truncate">
               <b className="text-body font-semibold text-foreground">The brief</b>
               {!open && firstLine ? <span className="ml-2 text-body text-muted-foreground">{firstLine}</span> : null}
            </span>
            <ChevronDown aria-hidden="true" className={cn("size-4 shrink-0 text-muted-foreground transition-transform", open && "rotate-180")} />
         </button>
         <div id={`${ids}-body`} hidden={!open} className="border-t border-border px-4 py-4">
            <h2 className="m-0 mb-3 font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-subsection text-foreground">{challenge?.title ?? "The Problem"}</h2>
            {challenge ? (
               <PromptBlocks blocks={challenge.prompt} />
            ) : (
               <p className="m-0 text-body text-muted-foreground">The Problem text is not available right now. Everything you wrote is still saved.</p>
            )}
         </div>
      </section>
   );
}
