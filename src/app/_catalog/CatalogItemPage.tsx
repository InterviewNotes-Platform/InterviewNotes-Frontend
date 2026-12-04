import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { parseReleasedBodies } from "@/lib/perf/markdownTree";
import { KnowledgeHeader } from "@/components/catalog/KnowledgeHeader";
import { LessonHeader } from "@/components/catalog/LessonHeader";
import { ProblemHeader } from "@/components/catalog/ProblemHeader";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { ReaderShell } from "@/components/reader/ReaderShell";
import { getCatalogItem, getCatalogItemMeta, getCatalogLazyItem } from "@/lib/catalog/client";
import { loadItemEnrichment, loadItemNavigationCore } from "@/lib/catalog/navigation";
import { outlineOf } from "@/lib/catalog/outline";
import { isPreview } from "@/lib/catalog/preview";
import { catalogHref } from "@/lib/catalog/routes";
import type { CatalogItemType, CatalogMeta } from "@/lib/catalog/types";
import { reportRender } from "@/lib/perf/hotpath";
import type { ReaderSurface } from "@/lib/reader/shellPolicy";
import { CatalogStateNotice } from "./CatalogStateNotice";
import { KnowledgePage, knowledgeTools } from "./KnowledgePage";
import { LessonClose, LessonPage, lessonTools, StreamedLessonClose } from "./LessonPage";
import { PreviewMarker, withPreviewRobots } from "./PreviewMarker";
import { ProblemPage } from "./ProblemPage";
import { LazyProblemPage } from "../../components/catalog/lazy/LazyProblemPage";
import { lazyChunksConfig } from "@/lib/lazy-chunks-flag";

export async function catalogItemMetadata(type: CatalogItemType, slug: string): Promise<Metadata> {
   const result = await getCatalogItemMeta(type, slug);
   if (result.status !== "ok") return withPreviewRobots({});
   return withPreviewRobots({ title: result.data.title, description: result.data.summary });
}

/** The public teaser for a locked item: metadata only, in the header its type uses when readable. */
function TeaserHeader({ type, meta }: { type: CatalogItemType; meta: CatalogMeta }) {
   if (type === "lesson") return <div className="mb-12"><LessonHeader meta={meta} /></div>;
   if (type === "knowledge") return <div className="mb-12"><KnowledgeHeader meta={meta} /></div>;
   return <div className="mb-12"><ProblemHeader meta={meta} /></div>;
}

/** The composition of a readable Knowledge entry or Problem; the Lesson's composition streams its close (P8-RSP-03) and stands apart. */
const READABLE = { knowledge: KnowledgePage, problem: ProblemPage } as const;

/** The selected design's surfaces (P8-D-072): Lesson and Knowledge on paper, Problem on the desk. */
const SURFACE: Record<CatalogItemType, ReaderSurface> = { lesson: "paper", knowledge: "paper", problem: "desk" };

/**
 * One canonical page per catalog type + slug. The API decides what this caller may read; the page only presents the
 * result it is given. Relationships are loaded only for a body the API has already released, so a locked page shows no
 * Track or related context: it keeps the public header its type uses when readable, and a notice. Both sit in the reader
 * shell, which shows Track orientation only for `access="readable"` (S-LSN-18).
 */

export async function CatalogItemPage({ type, slug }: { type: CatalogItemType; slug: string }) {
   reportRender(type);

   // The lazy-chunk experiment (local flag only): a Problem is read as its small first payload, and the browser
   // loads the remaining section groups itself. Any answer short of a readable manifest falls through to the
   // baseline read, which resolves the same state the same way — the experiment never decides access itself.
   if (type === "problem") {
      const lazyConfig = lazyChunksConfig();
      if (lazyConfig) {
         const lazy = await getCatalogLazyItem(type, slug);
         if (lazy.status === "ok") {
            const navigation = await loadItemNavigationCore(type, slug);
            const outline = navigation?.home ? outlineOf(navigation.home.track, navigation.id) : null;
            return (
               <>
                  <PreviewMarker />
                  <ReaderShell access="readable" surface={SURFACE[type]} outline={outline}>
                     <LazyProblemPage
                        manifest={lazy.data}
                        navigation={navigation}
                        stayOnDeployment={isPreview()}
                        apiUrl={lazyConfig.apiUrl}
                        variant={lazyConfig.variant}
                     />
                  </ReaderShell>
               </>
            );
         }
      }
   }

   const result = await getCatalogItem(type, slug);
   if (result.status === "notFound") notFound();

   if (result.status === "ok") {
      const Page = type === "lesson" ? null : READABLE[type];
      // The authorized body is parsed while the Track reads wait; `/related` still follows the item's own answer.
      const [navigation] = await Promise.all([loadItemNavigationCore(type, slug), parseReleasedBodies(result.data)]);
      // P8-RSP-03: the close and related sections of a Lesson read one more round trip (the Next Lesson's summary,
      // each Practice row). That read starts now but is not awaited: the page renders through the body without it
      // and streams the sections in behind the first paint, so a reader never waits for them to start reading.
      // The promise settles on its own for every consumer; a failure of a read inside it degrades to no detail
      // (S-PRC-6), it does not reject.
      const enrichment = navigation
         ? loadItemEnrichment(navigation, type).catch((error) => {
              // The close's detail is never worth the page: a failed enrichment degrades to no summary and no rows (S-PRC-6).
              console.error("catalog: the item enrichment failed:", error);
              return { nextSummary: null, practice: [] };
           })
         : null;
      const outline = navigation?.home ? outlineOf(navigation.home.track, navigation.id) : null;
      // The streamed close is the Suspense boundary's late content; its fallback is the same close already settled
      // without the summary and rows, so the whole page structure is in the first paint either way.
      const closeProps = { item: result.data, navigation: navigation! };
      const belowBody =
         type === "lesson" && navigation ? (
            <Suspense fallback={<LessonClose {...closeProps} enrichment={null} />}>
               <StreamedLessonClose {...closeProps} enrichment={enrichment!} />
            </Suspense>
         ) : null;
      return (
         <>
            <PreviewMarker />
            <ReaderShell access="readable" surface={SURFACE[type]} outline={outline} expandWide={type === "lesson"} tools={type === "lesson" ? lessonTools(result.data) : type === "knowledge" ? knowledgeTools(result.data) : undefined}>
               {type === "lesson" || Page === null ? (
                  <LessonPage item={result.data} navigation={navigation} belowBody={belowBody} stayOnDeployment={isPreview()} />
               ) : (
                  <Page item={result.data} navigation={navigation} stayOnDeployment={isPreview()} />
               )}
            </ReaderShell>
         </>
      );
   }

   let header: React.ReactNode = null;
   // Public metadata is a safe teaser; the body stays withheld.
   if (result.status === "unauthenticated" || result.status === "unentitled") {
      const meta = await getCatalogItemMeta(type, slug);
      if (meta.status === "ok") header = <TeaserHeader type={type} meta={meta.data} />;
   }
   return (
      <>
         <PreviewMarker />
         <ReaderShell access="locked" surface={SURFACE[type]}>
            <PageContainer as="main" className="py-12 md:py-16">
               <ReadingColumn>
                  {header}
                  <CatalogStateNotice state={result.status} signInPath={catalogHref(`${type}.${slug}`) ?? undefined} />
               </ReadingColumn>
            </PageContainer>
         </ReaderShell>
      </>
   );
}
