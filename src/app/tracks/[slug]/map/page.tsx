import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { CatalogStateNotice } from "@/app/_catalog/CatalogStateNotice";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { Footer } from "@/components/layout/Footer";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { PageContainer } from "@/components/layout/PageContainer";
import { PendingLink } from "@/components/navigation/PendingLink";
import { CompletionMarksProvider } from "@/components/track/CompletionMarks";
import { CurriculumMap } from "@/components/track/CurriculumMap";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { trackTabs } from "@/components/track/tabList";
import { Button } from "@/components/ui/button";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { isDesignFirstTrackSlug, isWorkedDesignEntry } from "@/lib/catalog/designFirst";
import { catalogEntryHref, catalogHref } from "@/lib/catalog/routes";
import { curriculumOf } from "@/lib/catalog/track";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import type { CatalogTrack } from "@/lib/catalog/types";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import { reportRender } from "@/lib/perf/hotpath";
import { publicPageMetadata } from "@/lib/seo";
import { TRACKS_INDEX_HREF } from "@/lib/primary-navigation";

interface PageProps {
   params: Promise<{ slug: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
   const result = await getCatalogTrack((await params).slug);
   // The map is noindex in every state, because it duplicates the Track page as a navigation aid — and a thin
   // unavailable or retired notice is even less indexable than the duplicate. Its curriculum links stay followable.
   const robots = { index: false, follow: true };
   if (result.status !== "ok") return withPreviewRobots({ robots });
   return withPreviewRobots({
      robots,
      ...publicPageMetadata({ title: `Curriculum map | ${result.data.title}`, description: result.data.summary, path: `/tracks/${(await params).slug}/map` }),
   });
}

function mapRows(track: CatalogTrack) {
   return curriculumOf(track).modules.map(({ module, rows }) => ({
      key: module.key,
      title: module.title,
      designs: rows
         .filter(({ entry }) => isWorkedDesignEntry(entry))
         .map(({ entry, href }) => ({ id: entry.id, href, title: entry.title, summary: entry.summary, access: entry.access })),
   }));
}

function MapBody({ track }: { track: CatalogTrack }) {
   const trackHref = catalogEntryHref({ ...track, type: "track" });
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
               {trackHref ? (
                  <li>
                     <PendingLink href={trackHref} className="inline-flex min-h-11 items-center font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
                        {track.title}
                     </PendingLink>
                  </li>
               ) : null}
               <li aria-hidden="true">/</li>
               <li aria-current="page" className="min-w-0 wrap-anywhere">Curriculum map</li>
            </ol>
         </nav>
         <header className="mb-6 flex flex-col gap-5 rounded-2xl bg-[var(--track-tint)] p-5 md:mb-8 md:p-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="min-w-0 max-w-2xl">
               <p className="m-0 text-xs font-semibold tracking-[0.12em] text-muted-foreground uppercase">{track.title}</p>
               <h1 className="m-0 mt-2 text-title text-balance wrap-anywhere font-[family-name:var(--font-reader-serif)]">Curriculum map</h1>
               <p className="mt-3 mb-0 text-body text-pretty">Optional. The list roadmap stays the default way in.</p>
            </div>
            {trackHref ? (
               <Button asChild variant="outline" className="min-h-11 w-fit bg-background/80">
                  <PendingLink href={trackHref}>
                     <ArrowLeft aria-hidden="true" />
                     Back to the roadmap
                  </PendingLink>
               </Button>
            ) : null}
         </header>
         <CurriculumMap subdomains={mapRows(track)} />
      </>
   );
}

// Public like the Track page: the outline only, and no session. The map is meaningful only for design-first Tracks.
export default async function TrackMapPage({ params }: PageProps) {
   reportRender("track");
   const { slug } = await params;
   const [result, list] = await Promise.all([getCatalogTrack(slug), listCatalogTracks()]);
   if (result.status === "notFound") notFound();
   const track = result.status === "ok" ? result.data : null;
   if (track && !isDesignFirstTrackSlug(track.slug)) notFound();
   const body = track ? <MapBody track={track} /> : <CatalogStateNotice state={result.status === "retired" ? "retired" : "unavailable"} />;

   return (
      <>
         <PreviewMarker />
         <TrackTabsBar tabs={trackTabs(list)} current={catalogHref(`track.${slug}`) ?? undefined} />
         <div data-reader data-reader-surface="desk" data-track={trackIdentity(slug).family}>
            <PageContainer as="main" className="py-4 md:py-8">
               {prepEnabled() ? <CompletionMarksProvider apiUrl={prepApiUrl()}>{body}</CompletionMarksProvider> : body}
            </PageContainer>
            <Footer />
            <BottomTabBar />
         </div>
      </>
   );
}
