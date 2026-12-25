import type { Metadata } from "next";
import { cookies } from "next/headers";
import { notFound } from "next/navigation";
import { CatalogStateNotice } from "@/app/_catalog/CatalogStateNotice";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { ModuleView } from "@/components/catalog/ModuleView";
import { PageContainer } from "@/components/layout/PageContainer";
import { ReaderShell } from "@/components/reader/ReaderShell";
import { trackTabs } from "@/components/track/tabList";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { getCatalogTrack, listCatalogTracks } from "@/lib/catalog/client";
import { outlineOf } from "@/lib/catalog/outline";
import { catalogHref } from "@/lib/catalog/routes";
import { lessonSummariesOf } from "@/lib/catalog/summaries";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import type { CatalogTrack } from "@/lib/catalog/types";
import { reportRender } from "@/lib/perf/hotpath";
import { readReaderPrefs } from "@/lib/reader/readerPrefs";
import { pageTitle, publicPageMetadata } from "@/lib/seo";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";

interface PageProps {
   params: Promise<{ slug: string; moduleKey: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
   const { slug, moduleKey } = await params;
   const result = await getCatalogTrack(slug);
   const found = result.status === "ok" ? result.data.modules.find(({ key }) => key === moduleKey) : undefined;
   if (result.status !== "ok" || !found) return withPreviewRobots({});
   const title = pageTitle(`${found.title} | ${result.data.title}`);
   // A Module has no summary of its own, so its description names it rather than repeating the Track's.
   const description = `${found.title}, a module of the ${result.data.title} track: ${result.data.summary}`;
   return withPreviewRobots(publicPageMetadata({ title, description, path: `/tracks/${slug}/modules/${moduleKey}` }));
}

/** The Track panel opens this page's Module, not the first. */
function panelOf(track: CatalogTrack, moduleKey: string) {
   const outline = outlineOf(track, "");
   return outline && { ...outline, groups: outline.groups.map((group) => ({ ...group, current: group.key === moduleKey })) };
}

// Public like the Track page: the outline only, and no session.
export default async function ModulePage({ params }: PageProps) {
   reportRender("track");
   const { slug, moduleKey } = await params;
   const [result, list] = await Promise.all([getCatalogTrack(slug), listCatalogTracks()]);
   if (result.status === "notFound") notFound();
   const track = result.status === "ok" ? result.data : null;
   const index = track ? track.modules.findIndex(({ key }) => key === moduleKey) : -1;
   if (track && index < 0) notFound();
   const summaries = track ? await lessonSummariesOf(track) : null;

   return (
      <>
         <PreviewMarker />
         <TrackTabsBar tabs={trackTabs(list)} current={catalogHref(`track.${slug}`) ?? undefined} />
         <div data-track={trackIdentity(slug).family}>
            <ReaderShell
               access="readable"
               surface="desk"
               outline={track ? panelOf(track, moduleKey) : null}
               modeControl={false}
               prefs={readReaderPrefs(await cookies())}
               itemState={prepEnabled() ? { apiUrl: prepApiUrl() } : undefined}
            >
               <PageContainer as="main" className="py-6 md:py-10">
                  <div className="mx-auto w-full max-w-[57rem]">
                     {track ? <ModuleView track={track} index={index} summaries={summaries} /> : <CatalogStateNotice state={result.status === "retired" ? "retired" : "unavailable"} />}
                  </div>
               </PageContainer>
            </ReaderShell>
            <BottomTabBar />
         </div>
      </>
   );
}
