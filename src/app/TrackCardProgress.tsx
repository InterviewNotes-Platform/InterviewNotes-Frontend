"use client";

import { createContext, useContext, type ReactNode } from "react";
import { useTrackPercents } from "@/components/track/useTrackPercents";

const Percents = createContext<ReadonlyMap<string, number>>(new Map());

/** One read for the whole grid of cards. */
export function TrackPercentsProvider({ children }: { children: ReactNode }) {
   return <Percents value={useTrackPercents()}>{children}</Percents>;
}

/** A homepage Track card's progress for the signed-in learner (FE-3 §5.3); nothing at all until it is known. */
export function TrackCardProgress({ href }: { href: string }) {
   const percent = useContext(Percents).get(href.slice(href.lastIndexOf("/") + 1));
   if (percent === undefined) return null;
   return (
      <span data-slot="card-progress" className="mr-auto flex min-w-0 flex-1 items-center gap-2 text-xs font-semibold text-muted-foreground tabular-nums">
         <span aria-hidden="true" className="h-1.5 flex-1 overflow-hidden rounded-full bg-border">
            <span className="block h-full bg-[var(--track-mark)]" style={{ width: `${percent}%` }} />
         </span>
         {percent}% complete
      </span>
   );
}
