"use client";

import { useEffect, useRef } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import type { TrackFamily } from "@/lib/catalog/trackFamily";
import { percentOf } from "./ProgressBar";
import { useTrackCounts } from "./useTrackCounts";

export interface TrackTab {
   href: string;
   title: string;
   /** The short label of a Track that has one; otherwise the full title is shown. */
   shortLabel: string | null;
   family: TrackFamily;
}

/** How the current Track relates to the page: the Track's own page, or a page inside it. */
export type TrackTabsLevel = "page" | "true";

interface TrackTabsBarProps {
   tabs: TrackTab[];
   current?: string;
   level?: TrackTabsLevel;
}

/**
 * The Track navigation (FE-3 §6.1): a chips row below 768 px and a tab bar from there, both plain links in the API's
 * order. The row scrolls natively; on load the current Track is brought into view sideways, never by moving the page.
 */
export function TrackTabsBar({ tabs, current, level = "true" }: TrackTabsBarProps) {
   const scroller = useRef<HTMLUListElement>(null);
   const counts = useTrackCounts();

   useEffect(() => {
      const list = scroller.current;
      const link = list?.querySelector<HTMLElement>("[aria-current]");
      if (!list || !link) return;
      const box = list.getBoundingClientRect();
      const own = link.getBoundingClientRect();
      if (own.right > box.right) list.scrollLeft += own.right - box.right + 8;
      else if (own.left < box.left) list.scrollLeft -= box.left - own.left + 8;
   }, [current]);

   if (tabs.length === 0) return null;
   return (
      <nav aria-label="Tracks" data-track-tabs className="flex min-h-14 items-stretch border-b border-border bg-background md:min-h-13 md:px-4 lg:px-5">
         <p aria-hidden="true" className="m-0 mr-3 hidden items-center text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase md:flex">
            Tracks
         </p>
         <ul ref={scroller} role="list" className="m-0 flex min-w-0 flex-1 list-none items-center gap-2 overflow-x-auto px-4 py-1.5 md:items-stretch md:gap-0.5 md:px-0 md:py-0">
            {tabs.map(({ href, title, shortLabel, family }) => {
               const here = href === current;
               const count = counts.get(href.slice(href.lastIndexOf("/") + 1));
               const percent = count && percentOf(count.done, count.total);
               return (
                  <li key={href} data-track={family} className="flex shrink-0">
                     <PendingLink
                        href={href}
                        aria-label={percent === undefined ? title : `${title}, ${percent}% complete`}
                        aria-current={here ? level : undefined}
                        className="relative inline-flex min-h-11 items-center gap-2 rounded-full border border-border px-4 text-sm font-medium whitespace-nowrap text-muted-foreground -outline-offset-2 transition-micro hover:bg-surface hover:text-foreground aria-[current]:border-[var(--track-ink)] aria-[current]:bg-[var(--track-tint)] aria-[current]:font-semibold aria-[current]:text-[var(--track-ink)] md:min-h-13 md:rounded-none md:border-0 md:border-b-[3px] md:border-transparent md:px-3 md:aria-[current]:border-[var(--track-mark)] md:aria-[current]:bg-transparent md:aria-[current]:text-foreground"
                     >
                        <span aria-hidden="true" className="size-2.5 shrink-0 rounded-full bg-[var(--track-mark)]" />
                        {shortLabel ?? title}
                        {percent === undefined ? null : (
                           <span aria-hidden="true" className="rounded-full bg-secondary px-1.5 text-xs font-semibold text-muted-foreground tabular-nums">
                              {percent}%
                           </span>
                        )}
                     </PendingLink>
                  </li>
               );
            })}
         </ul>
      </nav>
   );
}
