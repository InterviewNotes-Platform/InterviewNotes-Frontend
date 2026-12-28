import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CatalogStateNotice } from "@/app/_catalog/CatalogStateNotice";
import { BackLink } from "@/components/layout/BackLink";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { PracticeFilters } from "@/components/catalog/PracticeFilters";
import { NoProblems, ProblemCard, ProblemCount, ProblemPager } from "@/components/catalog/ProblemResults";
import { PageContainer } from "@/components/layout/PageContainer";
import { listCatalogTracks } from "@/lib/catalog/client";
import { orTransportAfter, pageReadDeadline } from "@/lib/catalog/deadline";
import { activeFilterCount, parsePracticeQuery, withKnownTrack } from "@/lib/catalog/practice";
import { loadProblemIndex, loadProblems } from "@/lib/catalog/problems";
import { problemTopics } from "@/lib/catalog/practice";
import { PracticeSearch } from "@/components/practice/PracticeSearch";
import { CardPracticeEntry, PracticeCardsProvider } from "@/components/practice/CardPracticeEntry";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import { Footer } from "@/components/layout/Footer";
import { linkableEntries } from "@/lib/catalog/routes";
import { KNOWLEDGE_HREF, PRACTICE_HREF, PREPARE_HREF, TRACKS_INDEX_HREF } from "@/lib/primary-navigation";
import { publicPageMetadata } from "@/lib/seo";

// The Problem list comes from the catalog at request time and is never built or cached statically.
export const dynamic = "force-dynamic";

const DESCRIPTION = "Interview-style Problems for ML and system design, filterable by topic, difficulty, level, Track and access.";

const NO_FILTERS = {
   tag: null,
   difficulty: null,
   level: null,
   track: null,
   access: null,
   cursor: null,
} as const;

/** A filtered or searched view repeats Problems listed elsewhere, so it is left out of search; a later page is its own page. */
export async function generateMetadata({ searchParams }: PageProps): Promise<Metadata> {
   const params = Object.entries((await searchParams) ?? {}).filter(([, value]) => value !== undefined && value !== "");
   const title = "Problems | InterviewNotes";
   if (params.some(([name]) => name !== "cursor")) return withPreviewRobots({ title, description: DESCRIPTION, robots: { index: false, follow: true } });
   /* While the API starts, the gate answers 503 before this runs — but when the probe has already answered and
      the list read itself then fails, the rendered page is the unavailable notice: it must not be indexed and
      must not canonicalize (S1). The read is the page's own first read, deduplicated inside the render. */
   /* The probe is the page's own read — cursor included (Devin Review on the launch layout): a healthy first
      page says nothing about the continuation the URL asks for, and only the read that renders can speak for
      its availability. Filtered URLs never reach here (they are already out of the index), so the unparsed
      query is exactly the page's own. */
   const cursorParam = params.find(([name]) => name === "cursor")?.[1];
   const cursor = typeof cursorParam === "string" ? cursorParam : null;
   const probe = await loadProblems({ ...NO_FILTERS, cursor });
   if (probe.status !== "ok") return withPreviewRobots({ title, description: DESCRIPTION, robots: { index: false, follow: false } });
   const path = cursor ? `/problems?cursor=${encodeURIComponent(cursor)}` : "/problems";
   return withPreviewRobots(publicPageMetadata({ title, description: DESCRIPTION, path }));
}

interface PageProps {
   searchParams: Promise<Record<string, string | string[] | undefined>>;
}

const LINK = "text-[var(--primary-text)] underline underline-offset-4";

// The public, indexable Problems list (owner decision 2026-12-27): the practice hub moved here unchanged — filters,
// search, orientation and all — with the URL query as state exactly as before; Practice reaches it as its See all,
// so it carries the back link every page below an area page carries (44 px on phones).
// Problem metadata is public and never gated, so this route sends no session. Each render reads the Track list, the capped
// unfiltered scan (Topics, and search when no filter is set), one page of Problems and, only when a filter is set, the capped
// scan those filters allow (search): list reads only, never an item.
export default async function ProblemsPage({ searchParams }: PageProps) {
   const requested = parsePracticeQuery(await searchParams);
   // The two read phases are sequential — the Problem query can only be built once the Track list is known —
   // so they share one deadline rather than each waiting a whole timeout of their own.
   const remaining = pageReadDeadline();
   const [tracks, scan] = await Promise.all([orTransportAfter(listCatalogTracks(), remaining()), orTransportAfter(loadProblemIndex(NO_FILTERS), remaining())]);
   // A Track the catalog does not list is dropped before any request, so it can never reach the API.
   const query = withKnownTrack(requested, tracks.status === "ok" ? tracks.data.tracks.map(({ slug }) => slug) : []);
   const filters = activeFilterCount(query);
   const [problems, index] = await Promise.all([orTransportAfter(loadProblems(query), remaining()), filters === 0 ? Promise.resolve(scan) : orTransportAfter(loadProblemIndex(query), remaining())]);
   if ([tracks, scan, problems, index].some(({ status }) => status === "notFound")) notFound();
   const topics = scan.status === "ok" ? { status: "ok" as const, data: problemTopics(scan.data.items) } : scan;
   const searchable =
      index.status === "ok"
         ? linkableEntries(index.data.items).map(({ entry, href }) => ({
              meta: entry,
              href,
           }))
         : [];

   const cards = problems.status === "ok" ? linkableEntries(problems.data.items) : [];
   // An empty first page with no filter means nothing is published at all: there is nothing to filter yet.
   const emptyCatalog = problems.status === "ok" && cards.length === 0 && filters === 0 && query.cursor === null;

   return (
      <>
         <PreviewMarker />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-12 md:py-16">
               <BackLink href={PRACTICE_HREF} label="Practice" />
               <header className="max-w-2xl">
                  <p className="m-0 mb-3 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">Practice</p>
                  <h1 className="m-0 text-title text-balance">Practice, one Problem at a time.</h1>
                  <p className="mt-4 mb-0 text-body text-pretty text-muted-foreground">
                     Interview-style Problems for ML and system design, for rehearsing the reasoning an interview asks for. Work each one the way you would in
                     the room: clarify the requirements, sketch a design, then defend the trade-offs.
                  </p>
                  <p className="mt-4 mb-0 text-supporting text-pretty text-muted-foreground">
                     Want the ground first? Build it in{" "}
                     <Link href={TRACKS_INDEX_HREF} prefetch={false} className={LINK}>
                        Tracks
                     </Link>
                     , or look up a concept in{" "}
                     <Link href={KNOWLEDGE_HREF} prefetch={false} className={LINK}>
                        Knowledge
                     </Link>
                     . Problems point back to both.
                  </p>
                  {prepEnabled() ? (
                     <p className="mt-4 mb-0 text-supporting text-pretty text-muted-foreground">
                        Preparing for a specific interview? Your{" "}
                        <Link href={PREPARE_HREF} prefetch={false} className={LINK}>
                           Prepare workspace
                        </Link>{" "}
                        keeps your written answers and stories in one place.
                     </p>
                  ) : null}
                  {preparationExperienceEnabled() ? (
                     <p className="mt-4 mb-0 text-supporting text-pretty text-muted-foreground">
                        Also in Practice:{" "}
                        <Link href="/practice/mocks" prefetch={false} className={LINK}>
                           Mock interviews
                        </Link>
                        {" · "}
                        <Link href="/practice/coding" prefetch={false} className={LINK}>
                           Practice done elsewhere
                        </Link>
                     </p>
                  ) : null}
               </header>
               <section aria-labelledby="problems-heading" className="mt-12 md:mt-16">
                  <h2 id="problems-heading" className="m-0 mb-6 text-section">
                     Problems
                  </h2>
                  {tracks.status !== "ok" || topics.status !== "ok" || problems.status !== "ok" || index.status !== "ok" ? (
                     <CatalogStateNotice state="unavailable" />
                  ) : emptyCatalog ? (
                     <NoProblems query={query} filtered={false} />
                  ) : (
                     <>
                        <PracticeFilters query={query} topics={topics.data} tracks={tracks.data.tracks} />
                        <div className="mt-8">
                           <PracticeCardsProvider apiUrl={prepApiUrl()}>
                              <PracticeSearch index={searchable} complete={index.status === "ok" && index.data.complete}>
                                 {cards.length === 0 ? (
                                    <NoProblems query={query} filtered={filters > 0} />
                                 ) : (
                                    <>
                                       <ProblemCount count={cards.length} />
                                       <ul role="list" className="m-0 mt-4 grid list-none gap-4 p-0 md:grid-cols-2 lg:grid-cols-3">
                                          {cards.map(({ entry, href }) => (
                                             <li key={entry.id}>
                                                <ProblemCard problem={entry} href={href} actions={<CardPracticeEntry contentId={entry.id} title={entry.title} access={entry.access} />} />
                                             </li>
                                          ))}
                                       </ul>
                                    </>
                                 )}
                                 <ProblemPager query={query} next={problems.data.next_cursor} />
                              </PracticeSearch>
                           </PracticeCardsProvider>
                        </div>
                     </>
                  )}
               </section>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
