import { headingIds, parseBlocks } from "@/components/catalog/blocks";
import { FlashcardEntry } from "@/components/prepare/flashcards/FlashcardEntry";
import { knowledgeCoverage } from "@/components/catalog/knowledgeRefs";
import { FullOutline } from "@/components/catalog/ItemNavigation";
import { CurriculumBlock, EndOfTrack, NextLesson, OtherLevels, PreviousInTrack } from "@/components/catalog/LessonClose";
import type { ReadingMode } from "@/components/catalog/CatalogBody";
import { BuildsOn, PracticeTransition, RelationGroup } from "@/components/catalog/LessonRelated";
import { AlternateTracks, LessonBreadcrumb } from "@/components/catalog/TrackContext";
import { LessonFolio } from "@/components/lesson/LessonFolio";
import { countExhibits, LessonOpening } from "@/components/lesson/LessonOpening";
import { LessonOutline, type Neighbour } from "@/components/lesson/LessonOutline";
import { LessonReaderFrame } from "@/components/lesson/LessonReaderFrame";
import "@/components/lesson/lesson-reader.css";
import { PageContainer } from "@/components/layout/PageContainer";
import { LessonStepBar, PlaceChip } from "@/components/reader/ReadingPosition";
import { ReaderControls } from "@/components/prepare/reader/ReaderControls";
import { lessonPosition } from "@/lib/catalog/curriculum";
import { isLevelChoiceTrack, levelsOf } from "@/lib/catalog/levelChoice";
import { contentsOf, knowledgeSupport, lessonRelations, prerequisitesOf, type ContentsEntry } from "@/lib/catalog/lesson";
import { practiceCandidates, practiceRow } from "@/lib/catalog/practiceStep";
import type { ItemEnrichment, ItemNavigationCore } from "@/lib/catalog/navigation";
import { catalogEntryHref } from "@/lib/catalog/routes";
import { trackIdentity } from "@/lib/catalog/trackFamily";
import type { CatalogItem, CatalogOutlineEntry } from "@/lib/catalog/types";
import { collectionOfContent } from "@/lib/prep/collections";
import { questionsOf } from "@/lib/prep/questions";
import { prepApiUrl, prepEnabled } from "@/lib/prep-flag";
import type { ReactNode } from "react";
import { ItemContent } from "./ItemContent";
import { QuizSection } from "@/components/quiz/QuizSection";

/** The question sections of a collection Lesson that offer "Prepare your answer": the registry and the question source decide which, flag off offers none. */
function prepareLinks(item: CatalogItem): ReadingMode["prepare"] {
   if (!prepEnabled()) return undefined;
   const collection = collectionOfContent(item.id);
   const lesson = collection?.lessons.find(({ content_id }) => content_id === item.id);
   const questionIds = collection && lesson ? new Set(questionsOf(lesson, item, collection.grouped).map(({ question_id }) => question_id)) : null;
   return questionIds?.size ? { contentId: item.id, questionIds, questionTag: collection?.grouped ? "h3" : "h2" } : undefined;
}

/** Contents link to heading ids, so they exist only while the rendered headings carry the API's ids. */
export function lessonContents(item: CatalogItem): { blocks: ReturnType<typeof parseBlocks> | null; contents: ContentsEntry[]; chapters: number } {
   const { body, headings } = item;
   const blocks = body?.format === "markdown@1" ? parseBlocks(body.text) : null;
   const anchored = blocks !== null && headingIds(blocks, headings) !== null;
   // The chapter total counts the level-2 headings themselves, never the contents list: the list is suppressed
   // below two entries because a short Lesson has no use for a folio, but the chapter numbering is the headings'
   // own. Anchoring guarantees the metadata and the rendered headings are the same set, so the count the CSS
   // increments towards is exactly the count of headings that render — a one-chapter Lesson reads "of 1", never "of 0".
   const chapters = anchored ? headings.filter(({ level }) => level === 2).length : 0;
   return { blocks, contents: anchored ? contentsOf(headings) : [], chapters };
}

/** The Lesson's study tools for the reader shell's `tools` slot (P8-T27): readable Lessons only, as the shell mounts them. */
export function lessonTools(item: CatalogItem) {
   return <LessonFolio entries={lessonContents(item).contents} />;
}

function neighbour(entry: CatalogOutlineEntry | null): Neighbour | null {
   const href = entry && catalogEntryHref(entry);
   return entry && href ? { href, title: entry.title, premium: entry.access === "premium" } : null;
}

function levelData(navigation: ItemNavigationCore) {
   const home = navigation.home ?? null;
   const levels = home && isLevelChoiceTrack(home.track) ? levelsOf(home.track) : null;
   return { home, levels };
}

/**
 * Everything below the Lesson's body: the close (Next lesson or End of Track, Knowledge, Practice, Problems, Back to
 * module) and the secondary context. A synchronous component, so it renders in the first pass with the enrichment a
 * caller already holds, and inside the streamed boundary once the enrichment lands (P8-RSP-03) — same markup either
 * way, the summary and the Practice rows being the only pieces the enrichment carries.
 */
export function LessonClose({ item, navigation, enrichment }: { item: CatalogItem; navigation: ItemNavigationCore; enrichment: ItemEnrichment | null }) {
   const { home, levels } = levelData(navigation);
   // Another level is offered once, in Other levels; a Next Lesson is offered once, in the close.
   const offeredLessons = levels ? levels.map(({ id }) => id) : home?.nextLesson ? [home.nextLesson.id] : [];
   // The Practice candidates are decided by the core data alone (the same pure computation the enrichment loader
   // runs), so neither the exclusion nor the rows themselves ever wait for the enrichment's reads: without it the
   // rows render degraded — every link, title, access mark and the placement/prerequisite relevance, missing only
   // the shared-Knowledge clause and any metadata the relations never carried (R-24). Nothing a reader without
   // JavaScript is owed is held back.
   const candidates = practiceCandidates(home?.track ?? null, navigation.id, navigation.relations, prerequisitesOf(navigation.relations).map(({ entry }) => entry.id));
   const practiceIds = candidates.map(({ id }) => id);
   const practiceRows = enrichment?.practice ?? candidates.map((candidate) => practiceRow(candidate, null, null));
   const related = lessonRelations(navigation.relations, [...offeredLessons, ...practiceIds]);
   const { blocks } = lessonContents(item);
   // The summaries the body offers in context are not repeated in Related Knowledge (S-KNW-6).
   const support = knowledgeSupport(navigation.relations);
   const offered = new Set(blocks ? knowledgeCoverage(blocks, support).offered : []);
   const position = home ? lessonPosition(home.track, navigation.id) : null;

   return (
      <>
         <div className="lesson-close mt-16 space-y-12 empty:hidden">
            {home ? (
               levels ? (
                  <OtherLevels placement={home} currentId={navigation.id} />
               ) : home.nextLesson ? (
                  <NextLesson placement={home} summary={enrichment?.nextSummary ?? null} />
               ) : (
                  <EndOfTrack placement={home} />
               )
            ) : null}
            <RelationGroup id="lesson_related_knowledge" label="Related Knowledge" rows={related.knowledge} withSummary summaryOffered={offered} />
            <PracticeTransition problems={practiceRows} />
            <RelationGroup id="lesson_related_problems" label="Related Problems" rows={related.problems} />
            {home ? <CurriculumBlock placement={{ ...home, previousLesson: null }} position={position} /> : null}
            {home && !levels ? <PreviousInTrack placement={home} /> : null}
            <FlashcardEntry itemId={navigation.id} />
         </div>
         <div className="mt-16 space-y-12 empty:hidden">
            <RelationGroup id="lesson_related_lessons" label="Related Lessons" rows={related.lessons} withSummary />
            <FullOutline navigation={navigation} reading currentLabel={levels ? "Current level" : undefined} className={home ? "lg:hidden" : undefined} />
            <AlternateTracks placements={navigation.alternates} />
         </div>
      </>
   );
}

/** The close once the enrichment lands (P8-RSP-03): one more round trip, streamed in behind the body, never holding the page. */
export async function StreamedLessonClose({ enrichment, ...props }: { enrichment: Promise<ItemEnrichment>; item: CatalogItem; navigation: ItemNavigationCore }) {
   return <LessonClose {...props} enrichment={await enrichment} />;
}

/**
 * A readable Lesson in the D × F v3 editorial reader (P8-T27): where it sits, the title page, what it builds on, the full
 * contents that dock into a section bar, the body with its exhibits, then `belowBody` — the close and secondary context,
 * composed by the caller. Production streams them in behind the first paint (P8-RSP-03, `StreamedLessonClose`); a caller
 * that already holds the enrichment renders `LessonClose` itself, in the same place with the same markup. A level-choice
 * Track (A-9) closes with its other levels instead of Next, Previous and End of Track. The home Track's contents (A-5) are
 * the reader shell's. Everything comes from the item the API released and its relations; nothing is fetched here. Rendered
 * only for `access="readable"`, so no Track context, contents or neighbours ever reach a locked page (S-LSN-18).
 */
export function LessonPage({
   item,
   navigation,
   belowBody = null,
   stayOnDeployment,
}: {
   item: CatalogItem;
   navigation: ItemNavigationCore | null;
   /** The close and secondary context (P8-RSP-03): production's streamed `LessonClose`, or nothing when there is no navigation. */
   belowBody?: ReactNode;
   stayOnDeployment: boolean;
}) {
   const home = navigation?.home ?? null;
   const levels = home && isLevelChoiceTrack(home.track) ? levelsOf(home.track) : null;
   const prerequisites = navigation ? prerequisitesOf(navigation.relations) : [];
   const { contents, chapters: chaptersCount } = lessonContents(item);
   const support = navigation ? knowledgeSupport(navigation.relations) : undefined;
   const position = home && navigation ? lessonPosition(home.track, navigation.id) : null;
   const kicker = navigation && home ? null : "Lesson";
   const counts = { chapters: chaptersCount, ...countExhibits(item.body?.format === "markdown@1" ? item.body.text : "") };
   const adjacent = home && !levels ? { previous: neighbour(home.previousLesson), next: neighbour(home.nextLesson) } : { previous: null, next: null };

   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <LessonReaderFrame chapters={counts.chapters}>
               <div className="mb-10 min-w-0 lg:mb-12">
                  {navigation && home ? (
                     <div className="lesson-orientation">
                        <LessonBreadcrumb placement={home} position={position} levels={levels?.length} />
                     </div>
                  ) : null}
                  {home && position ? <PlaceChip entries={contents} track={trackIdentity(home.track.slug).shortLabel ?? home.track.title} module={position.module.index} /> : null}
                  <LessonOpening meta={item} kicker={kicker} counts={counts} />
                  {prepEnabled() ? <ReaderControls key={item.id} contentId={item.id} apiUrl={prepApiUrl()} /> : null}
                  {navigation ? <BuildsOn rows={prerequisites} /> : null}
               </div>
               {contents.length > 0 ? <LessonOutline entries={contents} previous={adjacent.previous} next={adjacent.next} /> : null}
               <div className="min-w-0">
                  <ItemContent item={item} stayOnDeployment={stayOnDeployment} interactiveBody reading={{ headings: item.headings, knowledge: support, prepare: prepareLinks(item), exhibits: true }} />
                  {item.id.startsWith("lesson.") ? <QuizSection slug={item.id.slice("lesson.".length)} /> : null}
                  {navigation ? belowBody : null}
               </div>
            </LessonReaderFrame>
         </PageContainer>
         <LessonStepBar entries={contents} previous={adjacent.previous} next={adjacent.next} />
      </>
   );
}
