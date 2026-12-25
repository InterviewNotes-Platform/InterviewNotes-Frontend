"use client";

import { useId, useMemo, useState, useSyncExternalStore } from "react";
import { ArrowRight, Check, ChevronDown, Circle, CircleDot, PencilRuler } from "lucide-react";
import { filterOutline, type OutlineEntry, type OutlineGroup, type TrackSidebarOutline } from "@/lib/catalog/outline";
import { trackIdentityOfHref } from "@/lib/catalog/trackFamily";
import { cn } from "@/lib/utils";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { PendingLink } from "@/components/navigation/PendingLink";
import { useCompletionMark, useStepProgress } from "@/components/track/CompletionMarks";
import { ProgressBar, percentOf } from "@/components/track/ProgressBar";
import { ModuleOpenContext } from "@/components/track/ModuleSection";
import { SidebarPracticeAction } from "@/components/practice/SidebarPracticeAction";
import { usePracticeCardsState } from "@/components/practice/CardPracticeEntry";

const subscribe = () => () => {};
/** False in the server HTML and while hydrating, so the filter, which needs JavaScript, is absent until it can work. */
const useHydrated = () => useSyncExternalStore(subscribe, () => true, () => false);

const NO_MATCH = "No entries match";

/**
 * A Track's contents beside the page that reads one of its items (S6-RDR-3, -5): the whole list is in the server's HTML and
 * each Module is a native `<details>`, so it reads and collapses without JavaScript. The current Module starts open. No link
 * prefetches, since a Track can hold dozens and each target page would read the catalog. The title filter narrows the rendered
 * list in the browser (S6-RDR-4). `touch` gives the drawer's 44 px targets; `onNavigate` lets the drawer close on a choice.
 */
export function TrackSidebar({
   outline,
   className,
   touch = false,
   onNavigate,
}: {
   outline: TrackSidebarOutline;
   className?: string;
   touch?: boolean;
   onNavigate?: () => void;
}) {
   const { title, href } = outline;
   const hydrated = useHydrated();
   const [query, setQuery] = useState("");
   const filterId = useId();
   const filtering = query.trim() !== "";
   const { groups, count } = filterOutline(outline.groups, query);
   const announcement = !filtering ? "" : count === 0 ? NO_MATCH : `${count} ${count === 1 ? "match" : "matches"}`;
   const practice = usePracticeCardsState();

   return (
      <nav aria-label="Track contents" data-track={href ? trackIdentityOfHref(href)?.family : undefined} className={cn("space-y-4", className)}>
         <p aria-hidden="true" className="m-0 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase">
            Track
         </p>
         {/* The bar sits in the gap under the title, so the contents do not move when it arrives. */}
         <div className="relative mt-1!">
            <p className="m-0 text-body font-semibold leading-snug">
               {href ? (
                  <PendingLink href={href} onClick={onNavigate} className="text-foreground transition-micro hover:text-primary">
                     {title}
                  </PendingLink>
               ) : (
                  title
               )}
            </p>
            <SidebarProgress outline={outline} />
         </div>
         {hydrated ? (
            <div>
               <label htmlFor={filterId} className="sr-only">
                  Filter by title
               </label>
               <input
                  id={filterId}
                  type="search"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  placeholder="Filter by title"
                  autoComplete="off"
                  className={cn(
                     "w-full rounded-md border border-input bg-transparent px-3 text-supporting text-foreground outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50",
                     touch ? "min-h-11" : "h-9"
                  )}
               />
               <p role="status" className="sr-only">
                  {announcement}
               </p>
            </div>
         ) : null}
         {filtering && count === 0 ? <p className="m-0 text-supporting text-muted-foreground">{NO_MATCH}</p> : null}
         {practice?.resume.kind === "failed" ? (
            <div className="rounded-md border border-border/60 px-3 py-2">
               <p role="alert" className="m-0 text-supporting text-foreground">
                  We could not check your open attempts.
               </p>
               <button type="button" onClick={practice.retry} className="mt-1 inline-flex min-h-11 cursor-pointer items-center text-supporting font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
                  Retry
               </button>
            </div>
         ) : null}
         <div className="space-y-1">
            {groups.map((group) => (
               <SidebarGroup key={group.key} group={group} open={filtering || group.current} touch={touch} onNavigate={onNavigate} />
            ))}
         </div>
         {href ? (
            <PendingLink href={href} onClick={onNavigate} className={cn("inline-flex min-h-11 items-center gap-2 text-supporting font-medium text-[var(--primary-text)]")}>
               Track overview
               <ArrowRight aria-hidden="true" className="size-4" />
            </PendingLink>
         ) : null}
      </nav>
   );
}

/** The Track's bar and percentage (FE-3 §7.2), once every step in it is known. Level-choice Tracks count nothing. */
function SidebarProgress({ outline: { href, groups } }: { outline: TrackSidebarOutline }) {
   const slug = href?.slice(href.lastIndexOf("/") + 1) ?? "";
   // The current Module is asked for first (§10.2.1).
   const ids = useMemo(() => {
      const ordered = [...groups].sort((a, b) => Number(b.current) - Number(a.current));
      return isLevelChoiceTrack({ slug }) ? [] : ordered.flatMap(({ entries }) => entries.map(({ id }) => id)).filter((id) => /^(lesson|problem)\./.test(id));
   }, [slug, groups]);
   const progress = useStepProgress(ids);
   return progress ? (
      <div className="absolute inset-x-0 top-full flex items-center gap-3 text-xs font-semibold text-muted-foreground tabular-nums">
         <ProgressBar done={progress.done} total={progress.total} label="Track progress" className="flex-1" />
         <span aria-hidden="true">{percentOf(progress.done, progress.total)}%</span>
      </div>
   ) : null;
}

type RowProps = { touch: boolean; onNavigate?: () => void };

/** A Module as a native `<details>`; its rows ask for their completion only while it is open. */
function SidebarGroup({ group, open, ...row }: RowProps & { group: OutlineGroup; open: boolean }) {
   const [shown, setShown] = useState(open);
   return (
      <details open={open} onToggle={(event) => setShown(event.currentTarget.open)} className="group border-t border-border pt-1">
         <summary
            className={cn(
               "flex cursor-pointer list-none items-start gap-2 py-1.5 text-supporting [&::-webkit-details-marker]:hidden",
               "min-h-11"
            )}
         >
            <span className="w-4 shrink-0 font-semibold text-muted-foreground">
               <span className="sr-only">Module </span>
               {group.number}
            </span>
            <span className="min-w-0 flex-1 font-semibold text-foreground">{group.title}</span>
            <span className="sr-only">
               , {group.entries.length} {group.entries.length === 1 ? "item" : "items"}
            </span>
            <ChevronDown aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180 motion-reduce:transition-none" />
         </summary>
         <ModuleOpenContext value={shown}>
            <ol className="m-0 list-none space-y-0.5 p-0 pb-2">
               {group.entries.map((entry) => (
                  <li key={entry.id}>
                     <SidebarEntry entry={entry} {...row} />
                  </li>
               ))}
            </ol>
         </ModuleOpenContext>
      </details>
   );
}

/** One entry, led by its state: completed, being read, or neither. The slot is there from the first paint, so nothing moves. */
function SidebarEntry({ entry, onNavigate }: RowProps & { entry: OutlineEntry }) {
   const done = useCompletionMark(entry.id) === "complete";
   const link = (
      <PendingLink
         href={entry.href}
         onClick={onNavigate}
         aria-current={entry.current ? "page" : undefined}
         data-state={done ? "completed" : undefined}
         className={cn(
            "relative flex items-start gap-2 rounded-md border-l-2 py-1.5 pr-2 pl-2 text-supporting leading-snug transition-micro",
            "min-h-11 min-w-0 flex-1 items-center",
            entry.current ? "border-primary bg-muted font-semibold text-foreground" : "border-transparent text-muted-foreground hover:bg-muted/60 hover:text-foreground"
         )}
      >
         {done ? (
            <Check aria-hidden="true" data-slot="sidebar-mark" className="mt-0.5 size-4 shrink-0 text-primary" />
         ) : entry.current ? (
            <CircleDot aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-primary" />
         ) : (
            <Circle aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground/50" />
         )}
         <span className="min-w-0 flex-1">
            <span className="block">{entry.title}</span>
            {entry.kind || entry.access === "premium" ? (
               <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs font-normal text-muted-foreground">
                  {entry.kind ? (
                     <span className="inline-flex items-center gap-1">
                        <PencilRuler aria-hidden="true" className="size-3.5" />
                        {entry.kind}
                     </span>
                  ) : null}
                  {entry.access === "premium" ? <PremiumMark /> : null}
               </span>
            ) : null}
         </span>
         {done ? <span className="sr-only">, completed</span> : null}
      </PendingLink>
   );
   // A Problem row carries one trailing practice action beside its reading link (N3); every other row stays the link alone.
   if (entry.type !== "problem") return link;
   return (
      <div className="flex items-center gap-1">
         {link}
         <SidebarPracticeAction contentId={entry.id} title={entry.title} href={entry.href} access={entry.access} onNavigate={onNavigate} />
      </div>
   );
}
