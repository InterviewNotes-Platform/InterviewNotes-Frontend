import { ArrowRight } from "lucide-react";
import { Fragment } from "react";
import { PendingLink } from "@/components/navigation/PendingLink";
import { ModuleSection } from "@/components/track/ModuleSection";
import { StepState } from "@/components/track/StepMarks";
import { TrackProgressCard } from "@/components/track/TrackProgressCard";
import { Button } from "@/components/ui/button";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { moduleFragmentId, moduleHref } from "@/lib/catalog/moduleLocation";
import type { Curriculum, PlacedEntry } from "@/lib/catalog/track";
import type { CatalogTrack } from "@/lib/catalog/types";
import { PremiumMark } from "./EntryRow";

export const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

// Prefetching a link makes the server render its target page, which reads that item. A Track page
// reads the catalog once; only following a link reads the next page, so none of these links prefetch. Each one
// acknowledges a click at once with a pending hint instead (PendingLink, P8-RSP-02).

/** What the outline holds, such as "3 modules · 4 lessons"; only what it actually delivers is counted. */
export function curriculumSummary({ modules, counts }: Curriculum): string {
   return [
      modules.length ? plural(modules.length, "module") : "",
      counts.lesson ? plural(counts.lesson, "lesson") : "",
      counts.problem ? plural(counts.problem, "practice problem") : "",
   ]
      .filter(Boolean)
      .join(" · ");
}

/** "3 Lessons · 1 Problem" on a Module column; a zero count is left out. */
export const moduleCounts = ({ lesson, problem }: Curriculum["counts"]) =>
   [lesson ? plural(lesson, "Lesson") : "", problem ? plural(problem, "Problem") : ""].filter(Boolean).join(" · ");

/** A level-choice Track (A-9): every Lesson as an equal choice, in curriculum order, with no recommended or first level. */
function LevelChoice({ curriculum, summaries }: { curriculum: Curriculum; summaries?: ReadonlyMap<string, string> | null }) {
   const levels = curriculum.modules.flatMap(({ rows }) => rows).filter(({ entry }) => entry.type === "lesson");
   // Never a Start action here, even for a listed Track with no Lesson entry.
   if (levels.length === 0) return null;
   return (
      <section aria-labelledby="track_levels_heading" className="mt-8">
         <h2 id="track_levels_heading" className="m-0 text-subsection">
            Choose your level
         </h2>
         <ul role="list" className="m-0 mt-3 list-none p-0">
            {levels.map(({ entry, href }) => (
               <li key={entry.id}>
                  <PendingLink
                     href={href}
                     className="group -mx-2 block min-h-11 rounded-md px-2 py-2.5 transition-micro -outline-offset-2 hover:bg-surface"
                  >
                     <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <span className="text-body font-medium text-foreground transition-micro group-hover:text-primary">{entry.title}</span>
                        {entry.access === "premium" ? <PremiumMark /> : null}
                     </span>
                     {summaries?.get(entry.id) ? (
                        <span className="mt-1 block text-supporting text-pretty text-muted-foreground">{summaries.get(entry.id)}</span>
                     ) : null}
                  </PendingLink>
               </li>
            ))}
         </ul>
      </section>
   );
}

/** The recommended first step (S6-TRK-5): the same card for every reader. */
function StartCard({ href, entry }: Pick<PlacedEntry, "href" | "entry">) {
   return (
      <div data-slot="start-card" className="w-full shrink-0 rounded-xl border border-border bg-background p-4 lg:w-72">
         <p className="m-0 text-xs font-semibold tracking-[0.08em] text-muted-foreground uppercase">Recommended starting point</p>
         <p id="track_start_note" className="m-0 mt-2 text-supporting">
            {entry.access === "premium" ? (
               <span className="mr-2 inline-flex align-middle">
                  <PremiumMark />
               </span>
            ) : null}
            {entry.title}
         </p>
         <Button
            asChild
            size="lg"
            className="mt-3 h-auto min-h-11 w-full rounded-full bg-[var(--track-ink)] px-6 text-body text-background hover:bg-[var(--track-ink)] hover:opacity-90 md:rounded-md"
         >
            <PendingLink href={href} aria-describedby="track_start_note">
               Start the Track
               <ArrowRight aria-hidden="true" />
            </PendingLink>
         </Button>
      </div>
   );
}

/** The tinted header: what the Track is, and where to start it. */
export function TrackHeader({ track, curriculum, summaries }: { track: CatalogTrack; curriculum: Curriculum; summaries?: ReadonlyMap<string, string> | null }) {
   const summary = curriculumSummary(curriculum);
   const choose = isLevelChoiceTrack(track);
   const { start } = curriculum;
   const steps = curriculum.modules.flatMap(({ rows }) => rows);
   const empty = steps.length === 0;
   return (
      <>
         <header className="flex flex-col gap-6 rounded-2xl bg-[var(--track-tint)] p-5 md:p-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 max-w-2xl">
               <p className="m-0 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Track</p>
               <h1 className="m-0 mt-2 text-title text-balance wrap-anywhere font-[family-name:var(--font-reader-serif)]">{track.title}</h1>
               {track.summary ? <p className="mt-3 mb-0 text-body text-pretty">{track.summary}</p> : null}
               {summary ? (
                  <p data-slot="curriculum-summary" className="mt-3 mb-0 text-supporting text-muted-foreground">
                     {summary.split(" · ").map((part, index) => (
                        <Fragment key={part}>
                           {index > 0 ? " · " : null}
                           <span className="whitespace-nowrap">{part}</span>
                        </Fragment>
                     ))}
                  </p>
               ) : null}
            </div>
            {!choose && start ? (
               <TrackProgressCard steps={steps.map(({ entry, href }) => ({ id: entry.id, href, title: entry.title }))}>
                  <StartCard {...start} />
               </TrackProgressCard>
            ) : null}
         </header>
         {empty ? <p className="mt-8 mb-0 text-body text-muted-foreground">Nothing is published in this Track yet.</p> : null}
         {choose ? <LevelChoice curriculum={curriculum} summaries={summaries} /> : null}
      </>
   );
}

/** One step of a Module column. */
function BoardStep({ entry, href }: PlacedEntry) {
   const problem = entry.type === "problem";
   const premium = entry.access === "premium";
   return (
      <li>
         <PendingLink href={href} className="group flex min-h-11 items-start gap-2 rounded-md py-2.5 transition-micro -outline-offset-2 hover:bg-surface">
            <StepState contentId={entry.id} />
            <span className="min-w-0 flex-1">
               <span className="block text-supporting font-medium text-foreground wrap-anywhere transition-micro group-hover:text-primary">{entry.title}</span>
               {problem || premium ? (
                  <span className="mt-1 flex flex-wrap items-center gap-2">
                     {problem ? (
                        <span className="rounded-full bg-[var(--track-tint)] px-2.5 py-0.5 text-xs font-semibold text-[var(--track-ink)]">Problem</span>
                     ) : null}
                     {premium ? <PremiumMark /> : null}
                  </span>
               ) : null}
            </span>
         </PendingLink>
      </li>
   );
}

interface TrackCurriculumProps {
   track: CatalogTrack;
   curriculum: Curriculum;
}

/** The board (FE-3 §6.2): one column per Module in the API's order. Ids with `_` never equal a Module key. */
export function TrackCurriculum({ track, curriculum }: TrackCurriculumProps) {
   // A Track with no modules has nothing to outline; the header already says so.
   if (curriculum.modules.length === 0) return null;
   const first = curriculum.modules.findIndex(({ rows }) => rows.length > 0);
   // Levels are alternatives (A-9): no next one, and no count of them.
   const levels = isLevelChoiceTrack(track);
   const ids = (rows: PlacedEntry[]) => (levels ? [] : rows.map(({ entry }) => entry.id));
   const trackSteps = ids(curriculum.modules.flatMap(({ rows }) => rows));
   return (
      <nav aria-label={`${track.title} outline`}>
         <div className="grid gap-4 max-md:gap-2 md:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {curriculum.modules.map(({ module, rows, counts }, index) => (
               <ModuleSection
                  key={module.key}
                  id={moduleFragmentId(module)}
                  number={index + 1}
                  title={module.title}
                  counts={moduleCounts(counts)}
                  href={moduleHref(track, module)}
                  first={index === first}
                  steps={ids(rows)}
                  trackSteps={trackSteps}
               >
                  {rows.length ? (
                     <ol role="list" className="m-0 list-none p-0">
                        {rows.map((row) => (
                           <BoardStep key={row.entry.id} {...row} />
                        ))}
                     </ol>
                  ) : (
                     <p className="m-0 py-2 text-supporting text-muted-foreground">No published steps yet</p>
                  )}
               </ModuleSection>
            ))}
         </div>
      </nav>
   );
}
