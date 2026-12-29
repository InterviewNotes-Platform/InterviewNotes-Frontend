"use client";

import { createContext, useContext, type ReactNode } from "react";
import { percentOf } from "@/components/track/ProgressBar";
import { useTrackCounts, type TrackCounts } from "@/components/track/useTrackCounts";

const Counts = createContext<TrackCounts>(new Map());

/** One read for the whole grid of cards. */
export function TrackCountsProvider({ children }: { children: ReactNode }) {
   return <Counts value={useTrackCounts()}>{children}</Counts>;
}

/** A homepage Track card's progress for the signed-in learner (FE-3 §5.3); nothing at all until it is known. */
export function TrackCardProgress({ href }: { href: string }) {
   const count = useContext(Counts).get(href.slice(href.lastIndexOf("/") + 1));
   if (!count) return null;
   return (
      <span data-slot="card-progress" className="mr-auto flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-muted-foreground tabular-nums">
         <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
            <span className="block h-full bg-[var(--track-mark)]" style={{ width: `${percentOf(count.done, count.total)}%` }} />
         </span>
         <span className="whitespace-nowrap">
            {count.done} of {count.total} done
         </span>
      </span>
   );
}
