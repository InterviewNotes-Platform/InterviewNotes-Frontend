"use client";

import { ChevronLeft } from "lucide-react";
import { chapterOf, jumpProps, LESSON_LINE, type Neighbour } from "@/components/lesson/LessonOutline";
import { useActiveHeading } from "@/components/lesson/useActiveHeading";
import { PendingLink } from "@/components/navigation/PendingLink";
import type { ContentsEntry } from "@/lib/catalog/lesson";
import { cn } from "@/lib/utils";

/*
 * Where the reader is in a Lesson (FE-3 §7.4, §7.6): a reading position from the page's own headings, held nowhere. It is
 * not progress: nothing here is stored or counts as completion.
 */

function useReadingPosition(entries: readonly ContentsEntry[]) {
   const [active, choose] = useActiveHeading(entries.map(({ id }) => id), LESSON_LINE);
   const chapters = entries.filter(({ level }) => level === 2);
   const chapter = chapterOf(entries, active);
   // 0 above the first chapter's heading.
   const current = chapter ? chapters.findIndex(({ id }) => id === chapter.id) + 1 : 0;
   return { active, choose, chapters, current };
}

const EYEBROW = "m-0 text-xs font-bold tracking-[0.08em] text-muted-foreground uppercase";

/** The right column from 1280 px: the headings, the one being read marked, and the chapter the reader is in. */
export function OnThisPage({ entries, noun = "Lesson" }: { entries: readonly ContentsEntry[]; noun?: string }) {
   const { active, choose, chapters, current } = useReadingPosition(entries);
   const shown = Math.max(current, 1);
   return (
      <nav aria-label="On this page" className="mb-8">
         <p className={EYEBROW}>On this page</p>
         <ol className="m-0 mt-3 list-none border-l border-border p-0">
            {entries.map((entry) => (
               <li key={entry.id}>
                  <a
                     {...jumpProps(entry.id, choose)}
                     aria-current={entry.id === active ? "location" : undefined}
                     className={cn(
                        "-ml-px block border-l-2 border-transparent py-1.5 pr-2 text-supporting leading-snug text-muted-foreground no-underline transition-micro hover:text-foreground aria-[current=location]:border-[var(--track-mark,var(--primary))] aria-[current=location]:font-semibold aria-[current=location]:text-foreground",
                        entry.level === 3 ? "pl-6" : "pl-3"
                     )}
                  >
                     {entry.text}
                  </a>
               </li>
            ))}
         </ol>
         {chapters.length > 0 ? (
            <>
               <p className={cn(EYEBROW, "mt-6")}>This {noun}</p>
               <div aria-hidden="true" className="mt-2 h-1.5 overflow-hidden rounded-full bg-border">
                  <div data-progress-fill="" className="h-full w-full origin-left bg-[var(--track-mark,var(--primary))]" style={{ transform: `scaleX(${shown / chapters.length})` }} />
               </div>
               <p aria-hidden="true" className="m-0 mt-1 text-supporting text-muted-foreground">
                  Chapter {shown} of {chapters.length}
               </p>
               <p className="sr-only">
                  Reading position: chapter {shown} of {chapters.length}
               </p>
            </>
         ) : null}
      </nav>
   );
}

/** The phone's top-bar chapter bar: one segment per chapter, the current one in ink. */
export function ChapterBar({ entries, className }: { entries: readonly ContentsEntry[]; className?: string }) {
   const { chapters, current } = useReadingPosition(entries);
   if (chapters.length === 0) return null;
   // FE-3L R4: one position model with the step bar — before the first chapter's heading nothing is current,
   // and Next reads "Next: chapter 1".
   const shown = current;
   return (
      <div role="img" aria-label={shown === 0 ? `Before chapter 1 of ${chapters.length}` : `Chapter ${shown} of ${chapters.length}`} className={cn("flex min-w-0 flex-1 items-center gap-1", className)}>
         {chapters.map(({ id }, index) => (
            <span
               key={id}
               className={cn("h-1 min-w-0 flex-1 rounded-full", index + 1 < shown ? "bg-[var(--track-mark,var(--primary))]" : index + 1 === shown ? "bg-foreground" : "bg-border")}
            />
         ))}
      </div>
   );
}

/** The phone's chip above the title (§7.6): the Track, the Module and the chapter being read. */
export function PlaceChip({ entries, track, module }: { entries: readonly ContentsEntry[]; track: string; module: number }) {
   const { chapters, current } = useReadingPosition(entries);
   const chapter = chapters.length > 0 && current > 0 ? ` · chapter ${current} of ${chapters.length}` : "";
   return (
      <p data-slot="place-chip" className="m-0 mb-4 inline-block rounded-full bg-[var(--track-tint,var(--muted))] px-3 py-1 text-xs font-semibold text-[var(--track-ink,var(--foreground))] md:hidden">
         {track} · Module {module}
         {chapter}
      </p>
   );
}

const ROUND = "flex size-11 shrink-0 items-center justify-center rounded-full border border-border text-foreground no-underline transition-micro hover:bg-muted";
const NEXT =
   "flex min-h-11 min-w-0 flex-1 items-center justify-center rounded-md bg-[var(--primary-text)] px-4 text-body font-semibold text-[var(--reader-on-brand)] no-underline";

/** The phone's bottom bar: a shortcut between chapters, and past the ends to the neighbouring item. Scrolling stays native. */
export function LessonStepBar({ entries, previous, next }: { entries: readonly ContentsEntry[]; previous: Neighbour | null; next: Neighbour | null }) {
   const { choose, chapters, current } = useReadingPosition(entries);
   // One link is re-pointed as the chapter changes, so the change waits until the browser has followed the old target.
   const follow = (id: string) => void window.requestAnimationFrame(() => choose(id));
   const forward = chapters[current];
   const back = current > 1 ? chapters[current - 2] : null;
   if (chapters.length === 0 && !previous && !next) return null;
   const chevron = <ChevronLeft aria-hidden="true" className="size-5" />;
   return (
      <nav aria-label="Lesson steps" data-step-bar="" className="fixed inset-x-0 bottom-0 z-40 flex items-center gap-3 border-t border-border bg-background px-4 md:hidden">
         {back ? (
            <a {...jumpProps(back.id, follow)} aria-label={`Previous: chapter ${current - 1}`} className={ROUND}>
               {chevron}
            </a>
         ) : previous ? (
            <PendingLink href={previous.href} aria-label={`Previous: ${previous.title}`} className={ROUND}>
               {chevron}
            </PendingLink>
         ) : null}
         {forward ? (
            <a {...jumpProps(forward.id, follow)} className={NEXT}>
               Next: chapter {current + 1}
            </a>
         ) : next ? (
            <PendingLink href={next.href} className={NEXT}>
               <span className="truncate">Next: {next.title}</span>
            </PendingLink>
         ) : null}
      </nav>
   );
}
