"use client";

import { useEffect, useRef } from "react";
import { Bot, Code2, FlaskConical, Gauge, Layers, MessagesSquare, ServerCog, Sparkles, type LucideIcon } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";
import type { TrackFamily, TrackIcon, TrackIdentity } from "@/lib/catalog/trackFamily";
import { percentOf } from "./ProgressBar";
import { useTrackCounts } from "./useTrackCounts";

const TRACK_ICONS: Record<TrackIcon, LucideIcon> = {
   sparkles: Sparkles,
   gauge: Gauge,
   bot: Bot,
   "server-cog": ServerCog,
   flask: FlaskConical,
   code: Code2,
   messages: MessagesSquare,
   layers: Layers,
};

export interface TrackTab {
   href: string;
   title: string;
   /** The short label of a Track that has one; otherwise the full title is shown. */
   shortLabel: string | null;
   family: TrackFamily;
   /** Decorative family mark; the link text remains the accessible name. */
   icon: TrackIdentity["icon"];
}

/** How the current Track relates to the page: the Track's own page, or a page inside it. */
export type TrackTabsLevel = "page" | "true";

interface TrackTabsBarProps {
   tabs: TrackTab[];
   current?: string;
   level?: TrackTabsLevel;
}

/**
 * The Track navigation (FE-3R §6.1): tinted pill links at every width, in the API's order. The current pill also
 * changes weight and gains a ring, never colour alone. The row scrolls natively; on load the current Track is brought
 * into view sideways, never by moving the page.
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
         <ul ref={scroller} role="list" className="m-0 flex min-w-0 flex-1 list-none items-center gap-2 overflow-x-auto px-4 py-1.5 md:items-center md:gap-2 md:px-0 md:py-1">
            {tabs.map(({ href, title, shortLabel, family, icon }) => {
               const here = href === current;
               const Icon = TRACK_ICONS[icon];
               const count = counts.get(href.slice(href.lastIndexOf("/") + 1));
               const percent = count && percentOf(count.done, count.total);
               return (
                  <li key={href} data-track={family} className="flex shrink-0">
                     <PendingLink
                        href={href}
                        aria-label={percent === undefined ? title : `${title}, ${percent}% complete`}
                        aria-current={here ? level : undefined}
                        className="relative inline-flex min-h-11 items-center gap-2 rounded-full border border-[var(--track-mark)] bg-[var(--track-tint)] px-3 text-sm font-medium whitespace-nowrap text-[var(--track-ink)] -outline-offset-2 transition-micro hover:border-[var(--track-ink)] aria-[current]:border-transparent aria-[current]:bg-[var(--track-mark)] aria-[current]:font-semibold aria-[current]:text-[var(--track-on)] aria-[current]:ring-2 aria-[current]:ring-[var(--track-ink)] aria-[current]:ring-offset-2 aria-[current]:ring-offset-background md:min-h-11"
                     >
                        <span aria-hidden="true" data-slot="track-icon" className="flex size-7 shrink-0 items-center justify-center rounded-full bg-background/75 text-[var(--track-ink)]">
                           <Icon className="size-4" strokeWidth={2} />
                        </span>
                        {shortLabel ?? title}
                        {percent === undefined ? null : (
                           <span aria-hidden="true" className="rounded-full bg-background/75 px-1.5 text-xs font-semibold text-foreground tabular-nums">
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
