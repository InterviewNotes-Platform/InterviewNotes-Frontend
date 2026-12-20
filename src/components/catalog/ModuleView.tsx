import Link from "next/link";
import { PendingLink } from "@/components/navigation/PendingLink";
import { DesignPath, type DesignPathRow } from "@/components/track/DesignCard";
import { ModulePart } from "@/components/track/ModulePart";
import { CurrentStep, DoneCount, StepChip, StepState } from "@/components/track/StepMarks";
import { catalogHref, linkableEntries } from "@/lib/catalog/routes";
import { isDesignFirstTrackSlug, isWorkedDesignEntry } from "@/lib/catalog/designFirst";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { TRACKS_INDEX_HREF } from "@/lib/primary-navigation";
import { PremiumMark } from "./EntryRow";
import { plural } from "./TrackCurriculum";

const CRUMB = "inline-flex min-h-11 items-center font-medium text-[var(--primary-text)] underline-offset-4 hover:underline md:min-h-0";
const KIND = { lesson: "Lesson", problem: "Practice problem", knowledge: "Knowledge" } as const;

interface RowsProps {
   rows: { entry: CatalogOutlineEntry; href: string }[];
   summaries: ReadonlyMap<string, string> | null;
   emptyText?: string;
}

function Rows({ rows, summaries, emptyText = "None in this Module yet" }: RowsProps) {
   if (!rows.length) return <p className="m-0 border-t border-border py-3 text-supporting text-muted-foreground">{emptyText}</p>;
   return (
      <ul role="list" className="m-0 list-none p-0 pb-1">
         {rows.map(({ entry, href }) => {
            const step = entry.type !== "knowledge";
            const premium = entry.access === "premium";
            const summary = summaries?.get(entry.id);
            return (
               <li key={entry.id} className="border-t border-border">
                  <PendingLink href={href} className="group flex min-h-14 items-center gap-3 rounded-md py-3 -outline-offset-2 transition-micro hover:bg-surface">
                     {step ? <StepState contentId={entry.id} /> : null}
                     <span className="min-w-0 flex-1">
                        <span className="block text-body font-medium text-foreground wrap-anywhere transition-micro group-hover:text-primary">{entry.title}</span>
                        <span className="block text-supporting text-pretty text-muted-foreground">
                           {KIND[entry.type as keyof typeof KIND]}
                           {summary ? ` · ${summary}` : null}
                        </span>
                     </span>
                     {step ? <StepChip contentId={entry.id} premium={premium} /> : premium ? <PremiumMark /> : null}
                  </PendingLink>
               </li>
            );
         })}
      </ul>
   );
}

/**
 * One Module (FE-3 §6.4): where it sits in the Track, then its Lessons, Knowledge and practice. Outcomes, prerequisites
 * and a standfirst have no catalog field yet, so none is shown (§10.3 C1).
 */
export function ModuleView({ track, index, summaries }: { track: CatalogTrack; index: number; summaries: ReadonlyMap<string, string> | null }) {
   const moduleOfPage = track.modules[index];
   const curriculum = curriculumOf(track);
   const { rows } = curriculum.modules[index];
   const lessons = rows.filter(({ entry }) => entry.type === "lesson");
   const problems = rows.filter(({ entry }) => entry.type === "problem");
   const knowledge = linkableEntries(moduleOfPage.items.filter(({ type }) => type === "knowledge"));
   const designFirst = isDesignFirstTrackSlug(track.slug);
   const designRows: DesignPathRow[] = problems.map(({ entry, href }) => ({ id: entry.id, href, title: entry.title, summary: entry.summary, access: entry.access }));
   const trackHref = catalogHref(`track.${track.slug}`);
   const memory = `${track.slug}/${moduleOfPage.key}`;
   const levels = isLevelChoiceTrack(track);
   const ids = (list: typeof rows) => (levels ? [] : list.map(({ entry }) => entry.id));
   const allRows = curriculum.modules.flatMap((part) => part.rows);
   const trackProgressRows = designFirst ? allRows.filter(({ entry }) => isWorkedDesignEntry(entry)) : allRows;
   const moduleProgressRows = designFirst ? problems : rows;
   const trackSteps = ids(trackProgressRows);
   const container = designFirst ? "Subdomain" : "Module";

   return (
      <>
         <nav aria-label="Breadcrumb" className="mb-4 text-supporting">
            <ol role="list" className="m-0 flex list-none flex-wrap items-center gap-x-2 p-0 text-muted-foreground">
               <li>
                  <Link href={TRACKS_INDEX_HREF} prefetch={false} className={CRUMB}>
                     Tracks
                  </Link>
               </li>
               <li aria-hidden="true">/</li>
               <li className="min-w-0 wrap-anywhere">
                  {trackHref ? (
                     <PendingLink href={trackHref} className={CRUMB}>
                        {track.title}
                     </PendingLink>
                  ) : (
                     track.title
                  )}
               </li>
               <li aria-hidden="true">/</li>
               <li aria-current="page">{container} {index + 1}</li>
            </ol>
         </nav>
         <div aria-hidden="true" data-slot="module-segments" className="flex gap-1.5">
            {track.modules.map(({ key }, position) => (
               <span key={key} className={`h-1.5 flex-1 rounded-full ${position === index ? "bg-[var(--track-ink)]" : "bg-border"}`} />
            ))}
         </div>
         <p className="m-0 mt-3 text-xs font-semibold tracking-[0.08em] text-[var(--track-ink)] uppercase">
            {container} {index + 1} of {track.modules.length}
            <DoneCount ids={ids(moduleProgressRows)} of />
         </p>
         <h1 className="m-0 mt-2 mb-6 text-title text-balance wrap-anywhere font-[family-name:var(--font-reader-serif)]">{moduleOfPage.title}</h1>
         {/* This Module is read first (§10.2.1). */}
         <CurrentStep trackSteps={trackSteps} first={ids(moduleProgressRows)}>
            <div className="flex flex-col gap-4">
               {designFirst ? (
                  <>
                     <ModulePart label="Worked designs" memoryKey={`${memory}/worked-designs`} defaultOpen detail={plural(problems.length, "worked design")}>
                        {designRows.length ? <DesignPath rows={designRows} /> : <p className="m-0 border-t border-border py-3 text-supporting text-muted-foreground">None in this subdomain yet</p>}
                     </ModulePart>
                     <ModulePart label="Supporting lessons" memoryKey={`${memory}/lessons`} detail={<>{plural(lessons.length, "lesson")}<DoneCount ids={ids(lessons)} /></>}>
                        <Rows rows={lessons} summaries={summaries} emptyText="None in this subdomain yet" />
                     </ModulePart>
                     <ModulePart label="Knowledge to keep open" memoryKey={`${memory}/knowledge`} detail={plural(knowledge.length, "entry", "entries")}>
                        <Rows rows={knowledge} summaries={null} emptyText="None in this subdomain yet" />
                     </ModulePart>
                  </>
               ) : (
                  <>
                     <ModulePart label="Lessons" memoryKey={`${memory}/lessons`} defaultOpen detail={<>{plural(lessons.length, "Lesson")}<DoneCount ids={ids(lessons)} /></>}>
                        <Rows rows={lessons} summaries={summaries} />
                     </ModulePart>
                     <ModulePart label="Knowledge to keep open" memoryKey={`${memory}/knowledge`} detail={plural(knowledge.length, "entry", "entries")}>
                        <Rows rows={knowledge} summaries={null} />
                     </ModulePart>
                     <ModulePart label="Practice" memoryKey={`${memory}/practice`} detail={<>{plural(problems.length, "Problem")}<DoneCount ids={ids(problems)} /></>}>
                        <Rows rows={problems} summaries={null} />
                     </ModulePart>
                  </>
               )}
            </div>
         </CurrentStep>
         {rows.length + knowledge.length === 0 ? <p className="m-0 text-body text-muted-foreground">No published steps yet</p> : null}
      </>
   );
}
