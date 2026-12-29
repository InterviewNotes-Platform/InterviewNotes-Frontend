import type { Metadata } from "next";
import Link from "next/link";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { TracksIndex } from "@/components/track/TracksIndex";
import { tabsOf } from "@/components/track/tabList";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { Footer } from "@/components/layout/Footer";
import { LearnSwitch } from "@/components/layout/LearnSwitch";
import { PageContainer } from "@/components/layout/PageContainer";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { dropReservedTracks, listedTracks, tracksIndex } from "@/lib/catalog/trackIndex";
import { publicPageMetadata } from "@/lib/seo";

// The full Track list on its own page (integrator decision 8120822891): /tracks stays the Learn area page;
// this is the discovery list it summarizes — public, indexable, server-rendered links for search engines and
// without JavaScript. `all` is reserved: the static route wins over any Track of that slug, always.
export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
   return withPreviewRobots(
      publicPageMetadata({
         title: "All Tracks | InterviewNotes",
         description: "Every published InterviewNotes Track, with its modules, its Lessons and practice problems, and what is free or Premium.",
         path: "/tracks/all",
      })
   );
}

export default async function AllTracksPage() {
   const list = await listCatalogTracks();
   const outlines = new Map(await Promise.all((listedTracks(list) ?? []).map(async ({ track }) => [track.slug, await getCatalogTrack(track.slug)] as const)));
   // `all` is reserved: a Track of that slug would link here and shadow itself, so it is never listed.
   const index = dropReservedTracks(tracksIndex(list, outlines));

   return (
      <>
         <PreviewMarker />
         <TrackTabsBar tabs={index.status === "ok" ? tabsOf(index.tracks) : []} />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-5xl">
                  <LearnSwitch current="tracks" />
                  {/* The back link's tap target is 44 px on phones, the negative margin keeping the visible spacing. */}
                  <p className="mb-6">
                     <Link href="/tracks" prefetch={false} className="inline-flex min-h-11 items-center -my-3 text-supporting text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                        ← Learn
                     </Link>
                  </p>
                  <header className="mb-8 max-w-2xl md:mb-10">
                     <h1 className="m-0 text-title text-balance">Every Track, in order.</h1>
                  </header>
                  <TracksIndex index={index} />
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
