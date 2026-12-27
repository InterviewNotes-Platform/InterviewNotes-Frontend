import type { Metadata } from "next";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { TracksIndex } from "@/components/track/TracksIndex";
import { tabsOf } from "@/components/track/tabList";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { Footer } from "@/components/layout/Footer";
import { LearnSwitch } from "@/components/layout/LearnSwitch";
import { LearnNextStep } from "@/components/next-step/AreaNextStep";
import { PageContainer } from "@/components/layout/PageContainer";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { listedTracks, tracksIndex } from "@/lib/catalog/trackIndex";
import { publicPageMetadata } from "@/lib/seo";

// The Track list is read from the catalog per request and is never built or cached statically.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
   return withPreviewRobots(
      publicPageMetadata({
         title: "Tracks | InterviewNotes",
         description: "Every published InterviewNotes Track, with its modules, its Lessons and practice problems, and what is free or Premium.",
         path: "/tracks",
      })
   );
}

// Public metadata only, sent without a session (P8 spec §5): the Track list, then each listed Track's public outline in parallel.
export default async function TracksPage() {
   const list = await listCatalogTracks();
   const outlines = new Map(await Promise.all((listedTracks(list) ?? []).map(async ({ track }) => [track.slug, await getCatalogTrack(track.slug)] as const)));
   const index = tracksIndex(list, outlines);

   return (
      <>
         <PreviewMarker />
         {/* The same Tracks the page lists: one whose outline is gone gets no tab either. */}
         <TrackTabsBar tabs={index.status === "ok" ? tabsOf(index.tracks) : []} />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-5xl">
                  <LearnSwitch current="tracks" />
                  <header className="mb-8 max-w-2xl md:mb-10">
                     <h1 className="m-0 text-title text-balance">Learn in order, one Track at a time.</h1>
                  </header>
                  {/* The big card and its quiet rows open the page (owner-approved Design A, 2026-12-27);
                      the discovery list they summarize stays below as the All Tracks surface. */}
                  <div className="mb-12">
                     <LearnNextStep />
                  </div>
                  <div id="all-tracks" className="scroll-mt-20">
                     <TracksIndex index={index} />
                  </div>
               </div>
            </PageContainer>
            <Footer />
            <BottomTabBar />
         </div>
      </>
   );
}
