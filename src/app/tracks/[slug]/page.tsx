import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { CatalogStateNotice } from "@/app/_catalog/CatalogStateNotice";
import { JsonLd, PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { TrackCurriculum, TrackHeader } from "@/components/catalog/TrackCurriculum";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { CompletionMarksProvider } from "@/components/track/CompletionMarks";
import { trackTabs } from "@/components/track/tabList";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { itemImage, pageTitle, publicPageMetadata } from "@/lib/seo";
import { breadcrumbSchema } from "@/lib/structured-data";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { catalogHref } from "@/lib/catalog/routes";
import { isLevelChoiceTrack } from "@/lib/catalog/levelChoice";
import { lessonSummariesOf } from "@/lib/catalog/summaries";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { curriculumOf } from "@/lib/catalog/track";
import { reportRender } from "@/lib/perf/hotpath";
import type { CatalogTrack } from "@/lib/catalog/types";
import { TRACKS_INDEX_HREF } from "@/lib/primary-navigation";

interface PageProps {
   params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
   const { slug } = await params;
   const result = await getCatalogTrack(slug);
   if (result.status === "retired") return { robots: { index: false, follow: false } };
   // A notice, never content, and the page a crawler now meets directly — out of the index, as the item pages.
   if (result.status !== "ok") return { robots: { index: false, follow: false } };
   const { title, summary: description } = result.data;
   return withPreviewRobots(publicPageMetadata({ title: pageTitle(title), description, path: `/tracks/${slug}`, image: itemImage("track", slug, title) }));
}

// The tinted header with where to start or continue, then the board: one column per Module.
function TrackBody({ track, summaries }: { track: CatalogTrack; summaries: ReadonlyMap<string, string> | null }) {
   const curriculum = curriculumOf(track);
   return (
      <>
         <nav aria-label="Breadcrumb" className="mb-4 text-supporting">
            <ol role="list" className="m-0 flex list-none flex-wrap items-center gap-x-2 p-0 text-muted-foreground">
               <li>
                  <Link href={TRACKS_INDEX_HREF} prefetch={false} className="inline-flex min-h-11 items-center font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
                     Tracks
                  </Link>
               </li>
               <li aria-hidden="true">/</li>
               <li className="min-w-0 wrap-anywhere">
                  {track.title}
               </li>
            </ol>
         </nav>
         <TrackHeader track={track} curriculum={curriculum} summaries={summaries} />
         <div className="mt-6 md:mt-8">
            <TrackCurriculum track={track} curriculum={curriculum} />
         </div>
      </>
   );
}

// Tracks are public and never gated, so unlike item pages this route sends no session.
export default async function TrackPage({ params }: PageProps) {
   reportRender("track");
   const { slug } = await params;
   // `all` is reserved for the full Track list (integrator 8120822891): the static route always wins over this
   // segment, but even a direct server render never serves a Track of that slug under the reserved address.
   if (slug === "all") notFound();
   // The Track list is read alongside the outline: it only feeds the Track bar, which is omitted if it fails.
   const [result, list] = await Promise.all([getCatalogTrack(slug), listCatalogTracks()]);
   if (result.status === "notFound") notFound();
   // Only a level-choice Track lists its Lessons with summaries here; the Module pages show the rest.
   const summaries = result.status === "ok" && isLevelChoiceTrack(result.data) ? await lessonSummariesOf(result.data) : null;
   const body = result.status === "ok" ? <TrackBody track={result.data} summaries={summaries} /> : <CatalogStateNotice state={result.status} />;

   return (
      <>
         <PreviewMarker />
         {result.status === "ok" ? (
            <JsonLd data={breadcrumbSchema([{ name: "Home", path: "/" }, { name: "Tracks", path: "/tracks" }, { name: result.data.title, path: `/tracks/${slug}` }])} />
         ) : null}
         <TrackTabsBar tabs={trackTabs(list)} current={catalogHref(`track.${slug}`) ?? undefined} level="page" />
         <div data-reader data-reader-surface="desk" data-track={trackIdentity(slug).family}>
            <PageContainer as="main" className="py-4 md:py-8">
               {prepEnabled() ? <CompletionMarksProvider apiUrl={prepApiUrl()}>{body}</CompletionMarksProvider> : body}
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
