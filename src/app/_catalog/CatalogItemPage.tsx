import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { parseReleasedBodies } from "@/lib/perf/markdownTree";
import { KnowledgeHeader } from "@/components/catalog/KnowledgeHeader";
import { LessonHeader } from "@/components/catalog/LessonHeader";
import { ProblemHeader } from "@/components/catalog/ProblemHeader";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { ReaderShell } from "@/components/reader/ReaderShell";
import { trackTabs } from "@/components/track/tabList";
import { TrackTabsBar } from "@/components/track/TrackTabsBar";
import { getCatalogItem, getCatalogItemMeta, listCatalogTracks } from "@/lib/catalog/client";
import { loadItemEnrichment, loadItemNavigationCore, placeInTrack } from "@/lib/catalog/navigation";
import { orientationHome, orientationOutline, orientationPlacements } from "@/lib/catalog/orientation";
import { LessonBreadcrumb } from "@/components/catalog/TrackContext";
import { EndOfTrack, NextLesson, PreviousInTrack } from "@/components/catalog/LessonClose";
import { lessonPosition } from "@/lib/catalog/curriculum";
import { outlineOf } from "@/lib/catalog/outline";
import { isPreview } from "@/lib/catalog/preview";
import { catalogHref } from "@/lib/catalog/routes";
import type { CatalogItemType, CatalogMeta } from "@/lib/catalog/types";
import { reportRender } from "@/lib/perf/hotpath";
import { itemImage, pageTitle, publicPageMetadata } from "@/lib/seo";
import { articleSchema, breadcrumbSchema, itemCrumbs } from "@/lib/structured-data";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import type { ReaderPrefs } from "@/lib/reader/readerPrefs";
import type { ReaderSurface } from "@/lib/reader/shellPolicy";
import { CatalogStateNotice } from "./CatalogStateNotice";
import { KnowledgePage, knowledgeTools } from "./KnowledgePage";
import { LessonClose, lessonContents, LessonPage, lessonTools, StreamedLessonClose } from "./LessonPage";
import { JsonLd, PreviewMarker, withPreviewRobots } from "./PreviewMarker";
import { ProblemPage } from "./ProblemPage";

export async function catalogItemMetadata(type: CatalogItemType, slug: string): Promise<Metadata> {
   const result = await getCatalogItemMeta(type, slug);
   // A withdrawn entry answers with a notice, not the entry: it must leave search results.
   if (result.status === "retired") return { robots: { index: false, follow: false } };
   if (result.status !== "ok") return withPreviewRobots({});
   const path = catalogHref(`${type}.${slug}`);
   const { title, summary: description, access } = result.data;
   if (!path) return withPreviewRobots({ title: pageTitle(title), description });
   const metadata = publicPageMetadata({ title: pageTitle(title), description, path, image: itemImage(type, slug, title) });
   // A locked page offers a crawler only the teaser, so it does not enter the index as a thin stub.
   if (access !== "free") return withPreviewRobots({ ...metadata, robots: { index: false, follow: true } });
   return withPreviewRobots(metadata);
}

/** The Track bar streams in by itself: the list it needs must never hold back a readable body. */
async function StreamedTrackBar({ current }: { current?: string }) {
   return <TrackTabsBar tabs={trackTabs(await listCatalogTracks())} current={current} />;
}

/** Holds the bar's height until the list arrives, so the page under it does not move. */
const trackBarSpace = <div aria-hidden="true" data-track-tabs className="min-h-14 border-b border-border md:min-h-13" />;

/** The public teaser for a locked item: metadata only, in the header its type uses when readable. */
function TeaserHeader({ type, meta }: { type: CatalogItemType; meta: CatalogMeta }) {
   if (type === "lesson") return <div className="mb-12"><LessonHeader meta={meta} /></div>;
   if (type === "knowledge") return <div className="mb-12"><KnowledgeHeader meta={meta} /></div>;
   return <div className="mb-12"><ProblemHeader meta={meta} /></div>;
}

/** The composition of a readable Knowledge entry or Problem; the Lesson's composition streams its close (P8-RSP-03) and stands apart. */
const READABLE = { knowledge: KnowledgePage, problem: ProblemPage } as const;

/** FE-3R keeps every readable catalog item on the paper surface; the worked-design Problem is a reading experience too. */
const SURFACE: Record<CatalogItemType, ReaderSurface> = { lesson: "paper", knowledge: "paper", problem: "paper" };

/**
 * One canonical page per catalog type + slug. The API decides what this caller may read; the page only presents the
 * result it is given. Relationships are loaded only for a body the API has already released, so a locked page shows no
 * Track or related context: it keeps the public header its type uses when readable, and a notice. Both sit in the reader
 * shell; a locked Lesson also carries the public-track orientation the revision of S-LSN-18 (2026-12-25) admits, built below.
 */
export async function CatalogItemPage({ type, slug, prefs }: { type: CatalogItemType; slug: string; prefs?: ReaderPrefs }) {
   reportRender(type);
   const result = await getCatalogItem(type, slug, { includeRelated: true });
   if (result.status === "notFound") notFound();

   if (result.status === "ok") {
      const Page = type === "lesson" ? null : READABLE[type];
      // The authorized body is parsed while any remaining Track reads wait. A newer backend already included
      // `/related` in the item answer; an older one still gets the same ordered fallback item → `/related` read.
      const [navigation] = await Promise.all([
         loadItemNavigationCore(type, slug, result.data.related),
         parseReleasedBodies(result.data),
      ]);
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
            <JsonLd data={breadcrumbSchema(itemCrumbs(result.data, navigation?.home?.track ?? null))} />
            <JsonLd data={articleSchema(result.data)} />
            {/* Only a readable Lesson or Problem placed in a Track; the locked page's orientation is the locked wiring's own (S-LSN-18). */}
            {type !== "knowledge" && navigation?.home ? (
               <Suspense fallback={trackBarSpace}>
                  <StreamedTrackBar current={catalogHref(`track.${navigation.home.track.slug}`) ?? undefined} />
               </Suspense>
            ) : null}
            <ReaderShell
               access="readable"
               surface={SURFACE[type]}
               outline={outline}
               expandWide={type === "lesson"}
               prefs={prefs}
               columns={type !== "knowledge"}
               contents={type === "lesson" ? lessonContents(result.data).contents : undefined}
               itemState={prepEnabled() && (type === "lesson" || type === "problem") ? { apiUrl: prepApiUrl() } : undefined} tools={type === "lesson" ? lessonTools(result.data) : type === "knowledge" ? knowledgeTools(result.data) : undefined}>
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
   let lockedOutline = null;
   let lockedOrientation: React.ReactNode = null;
   let lockedSequence: React.ReactNode = null;
   // Public metadata is a safe teaser; the body stays withheld.
   if (result.status === "unauthenticated" || result.status === "unentitled") {
      // S-LSN-18 (revised 2026-12-25): a locked Lesson carries Track orientation built exclusively from the public
      // Track outline — the same reads a signed-out visitor's Track page makes. Only Lessons: the revision's scope.
      // A missing, slow or failed lookup or outline read is no orientation, never an error and never a retry.
      const itemId = `${type}.${slug}`;
      const [meta, placements] = await Promise.all([
         getCatalogItemMeta(type, slug),
         type === "lesson" ? orientationPlacements(itemId) : null,
      ]);
      if (meta.status === "ok") header = <TeaserHeader type={type} meta={meta.data} />;
      const home = placements ? orientationHome(placements) : null;
      if (home) {
         const track = await orientationOutline(home.track);
         // placeInTrack confirms the item is really in this outline's sequence before anything is shown from it.
         const placement = track ? placeInTrack(track, itemId) : null;
         if (track && placement) {
            lockedOutline = outlineOf(track, itemId);
            // The orientation pieces a readable Lesson presents, reused unchanged: they are pure presentation over
            // the public outline — titles, ordering and the access mark, no learner state, nothing body-borne.
            // The Next Lesson's summary is never read here: titles and ordering only.
            lockedOrientation = (
               <>
                  <LessonBreadcrumb placement={placement} position={lessonPosition(track, itemId)} />
               </>
            );
            lockedSequence = (
               <div className="mt-16 space-y-12">
                  {placement.nextLesson ? <NextLesson placement={placement} summary={null} /> : <EndOfTrack placement={placement} />}
                  <PreviousInTrack placement={placement} />
               </div>
            );
         }
      }
   }
   return (
      <>
         <PreviewMarker />
         <ReaderShell access="locked" surface={SURFACE[type]} outline={lockedOutline} expandWide={type === "lesson"} columns={type !== "knowledge"} prefs={prefs}>
            <PageContainer as="main" className="py-12 md:py-16">
               <ReadingColumn>
                  {lockedOrientation}
                  {header}
                  <CatalogStateNotice state={result.status} signInPath={catalogHref(`${type}.${slug}`) ?? undefined} />
                  {lockedSequence}
               </ReadingColumn>
            </PageContainer>
         </ReaderShell>
      </>
   );
}
