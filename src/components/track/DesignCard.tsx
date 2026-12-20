"use client";

import { useMemo } from "react";
import { ArrowRight, Check, Circle } from "lucide-react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { Badge } from "@/components/ui/badge";
import { useCompletionMark, useStepProgress } from "@/components/track/CompletionMarks";
import { ProgressBar } from "@/components/track/ProgressBar";
import type { CatalogAccess } from "@/lib/catalog/types";
import { cn } from "@/lib/utils";
import { PremiumMark } from "@/components/catalog/EntryRow";
import { ArchitectureThumb } from "./ArchitectureThumb";

export interface DesignPathRow {
   id: string;
   href: string;
   title: string;
   summary?: string;
   access: CatalogAccess;
}

function AccessMark({ access }: { access: CatalogAccess }) {
   if (access === "premium") return <PremiumMark />;
   return (
      <Badge variant="outline" className="text-muted-foreground">
         Free
      </Badge>
   );
}

function Status({ contentId }: { contentId: string }) {
   const state = useCompletionMark(contentId);
   if (!state) return null;
   const done = state === "complete";
   const Icon = done ? Check : Circle;
   return (
      <Badge variant="outline" className={done ? "border-[var(--track-mark)] bg-[var(--track-tint)] text-[var(--track-ink)]" : "text-muted-foreground"}>
         <Icon aria-hidden="true" />
         {done ? "Studied" : "Not started"}
      </Badge>
   );
}

/** Decorative path number; list order supplies the number to assistive technology. */
function PathNumber({ contentId, number }: { contentId: string; number: number }) {
   const done = useCompletionMark(contentId) === "complete";
   return (
      <span
         aria-hidden="true"
         className={cn(
            "z-10 mt-1 flex size-8.5 items-center justify-center rounded-full border-2 border-[var(--track-mark)] bg-[var(--track-tint)] text-sm font-bold text-[var(--track-ink)]",
            done && "border-[var(--track-ink)] bg-[var(--track-ink)] text-background"
         )}
      >
         {done ? <Check className="size-4" /> : number}
      </span>
   );
}

/** One worked-design card. The title link stretches over the whole card; there is no nested control. */
export function DesignCard({ row, number, startHere = false, last = false }: { row: DesignPathRow; number: number; startHere?: boolean; last?: boolean }) {
   const { id, href, title, summary, access } = row;
   return (
      <li className="relative grid grid-cols-[2.125rem_minmax(0,1fr)] gap-3 pb-4 last:pb-0">
         {!last ? <span aria-hidden="true" className="absolute top-10 bottom-0 left-4 border-l-2 border-dashed border-border" /> : null}
         <PathNumber contentId={id} number={number} />
         <div className="flex min-w-0 flex-col items-start gap-2">
            {startHere ? (
               <Badge variant="outline" className="border-[var(--track-mark)] bg-[var(--track-tint)] font-semibold text-[var(--track-ink)]">
                  Start here
               </Badge>
            ) : null}
            <article className="relative grid w-full overflow-hidden rounded-xl border border-border bg-[var(--reader-paper)] transition-micro hover:border-[var(--track-mark)] sm:grid-cols-[11rem_minmax(0,1fr)]">
               <ArchitectureThumb className="h-28 border-b border-border sm:h-full sm:min-h-36 sm:border-r sm:border-b-0" />
               <div className="flex min-w-0 flex-col gap-3 p-4">
                  <h3 className="m-0 text-body font-semibold wrap-anywhere">
                     <PendingLink href={href} stretched className="text-foreground transition-micro after:absolute after:inset-0 hover:text-primary">
                        {title}
                     </PendingLink>
                  </h3>
                  {summary ? <p className="m-0 line-clamp-2 text-supporting text-pretty text-muted-foreground">{summary}</p> : null}
                  <div className="mt-auto flex flex-wrap items-center gap-2">
                     <AccessMark access={access} />
                     <Status contentId={id} />
                     <span aria-hidden="true" className="ml-auto inline-flex items-center gap-1 text-supporting font-semibold text-[var(--track-ink)]">
                        Open design
                        <ArrowRight className="size-4" />
                     </span>
                  </div>
               </div>
            </article>
         </div>
      </li>
   );
}

/**
 * The numbered worked-design path for one subdomain. On a Track page `progressIds`/`fallbackStartId` cover all of its
 * designs, so exactly one global first-unfinished design is marked; on a subdomain page they default to this path.
 */
export function DesignPath({ rows, progressIds, fallbackStartId }: { rows: DesignPathRow[]; progressIds?: readonly string[]; fallbackStartId?: string }) {
   const ids = useMemo(() => rows.map(({ id }) => id), [rows]);
   const progress = useStepProgress(progressIds ?? ids);
   const startId = progress ? progress.next : (fallbackStartId ?? rows[0]?.id);
   return (
      <ol role="list" className="m-0 grid list-none gap-0 p-0">
         {rows.map((row, index) => (
            <DesignCard key={row.id} row={row} number={index + 1} startHere={row.id === startId} last={index === rows.length - 1} />
         ))}
      </ol>
   );
}

/** A subdomain path's completion count, shown only once every design's completion is known. */
export function DesignModuleProgress({ ids }: { ids: readonly string[] }) {
   const progress = useStepProgress(ids);
   if (!progress) return null;
   return (
      <span className="flex min-w-40 items-center gap-2 text-supporting font-semibold tabular-nums">
         <ProgressBar done={progress.done} total={progress.total} label="Subdomain design progress" unit="design" className="flex-1" />
         {progress.done} of {progress.total} {progress.total === 1 ? "design" : "designs"}
      </span>
   );
}

/** A jump chip's design count, omitted until every completion is known rather than shown partially. */
export function DesignJumpCount({ ids }: { ids: readonly string[] }) {
   const progress = useStepProgress(ids);
   if (!progress) return null;
   return (
      <>
         <span className="sr-only">
            {progress.done} of {progress.total} {progress.total === 1 ? "design" : "designs"} complete
         </span>
         <span aria-hidden="true" className="ml-1.5 rounded-full bg-[var(--track-tint)] px-1.5 text-xs font-semibold text-[var(--track-ink)] tabular-nums">
            {progress.done}/{progress.total}
         </span>
      </>
   );
}
