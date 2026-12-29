import { Fragment } from "react";
import { CatalogBody, type ReadingMode } from "@/components/catalog/CatalogBody";
import { headingLines, markdownBlocks, parseBlocks } from "@/components/catalog/blocks";
import type { CatalogItem } from "@/lib/catalog/types";
import { chapterSegments, spliceFigures, type Anchor } from "./anchoredFigures";
import { architectureViews } from "./architectureView";
import { FlowDiagramServer } from "@/components/learning/flow/FlowDiagramServer";
import { InteractionProvider } from "./InteractionProvider";
import type { ArchitectureInteractionView } from "./sceneTypes";

/**
 * A Lesson's body with its concept_flow figures enhanced at their contract fallback anchors (v0 §6.1, §15): the
 * served `educational_interactions` array is narrowed defensively, each valid figure replaces exactly the static
 * fence or table it enhances, and anything absent, malformed or unanchored leaves the Markdown byte-for-byte as
 * authored. The cards are the one shared renderer — no separate Lesson renderer exists (contract v0 §1).
 */
export function LessonInteractiveBody({ item, stayOnDeployment, reading }: { item: CatalogItem; stayOnDeployment: boolean; reading?: ReadingMode }) {
   const body = item.body?.format === "markdown@1" ? item.body.text : null;
   const views = body ? architectureViews(item.educational_interactions) : [];
   // Only a valid enhancement with both an anchor and a renderable diagram touches the document at all.
   const figures = views.filter((view) => view.fallback && view.capabilities.static_diagram && view.scene);
   if (!body || figures.length < 1) {
      return <>{item.body ? <CatalogBody body={item.body} stayOnDeployment={stayOnDeployment} reading={reading} /> : null}</>;
   }

   const headingIds = item.headings.filter((heading) => heading.level === 2).map((heading) => heading.id);
   const segments = chapterSegments(body, headingIds);
   // The fragments concatenate exactly to the document, so their heading lines in render order are the
   // document's heading sequence: each fragment's slice is the next count entries of the API's list, and
   // `headingIds` inside CatalogBody still validates level, text and uniqueness per fragment, failing closed.
   // Every markdown fragment in render order, computed in one pure pass before any JSX: heading slices and
   // exhibit scopes are assigned sequentially here rather than inside render-time closures (react-hooks purity).
   // Link reference definitions are document-scoped in markdown, so each rendered fragment carries the full set:
   // without them a reference-style link in one chapter whose definition sits in another would silently un-link.
   const referenceDefs = extractReferenceDefinitions(body);

   const segmentPlans = segments.map((segment, index) => {
      const owned = segment.id ? figures.filter((view) => view.owning_section_id === segment.id) : [];
      const text = segment.lines.join("\n");
      const anchors: Anchor[] = owned.map((view) =>
         view.fallback!.mermaid_index !== undefined
            ? { kind: "mermaid" as const, ordinal: view.fallback!.mermaid_index }
            : { kind: "table" as const, ordinal: view.fallback!.table_index! },
      );
      const pieces = spliceFigures(text, anchors);
      const byAnchor = new Map(owned.map((view, position) => [`${anchors[position].kind}:${anchors[position].ordinal}`, view] as const));
      const fragmentPlans = pieces.map((piece) => {
         if (piece.type !== "markdown" || !piece.text.trim()) return null;
         return { text: withReferenceDefinitions(piece.text, referenceDefs), sourceText: piece.text };
      });
      return { index, owned, pieces, byAnchor, fragmentPlans };
   });
   // Heading slices and exhibit scopes follow the fragments' render order. Two pure passes: the first counts
   // headings per fragment, the second assigns each fragment its slice — no closure mutates shared state.
   const fragmentHeadingCounts = segmentPlans.flatMap((plan) =>
      plan.fragmentPlans.map((fragment) => (fragment ? markdownBlocks(parseBlocks(fragment.sourceText)).flatMap((block) => headingLines(block.text)).length : null)),
   );
   const fragmentSlices: (ReadingMode | undefined)[] = [];
   {
      let cursor = 0;
      let counter = 0;
      for (const count of fragmentHeadingCounts) {
         if (count === null) {
            fragmentSlices.push(undefined);
         } else {
            counter += 1;
            fragmentSlices.push(reading ? { ...reading, headings: item.headings.slice(cursor, cursor + count), exhibitScope: `lesson-fragment-${counter}` } : undefined);
            cursor += count;
         }
      }
   }

   // Stitch each fragment's reading into the plans, in the same flat document order the slices were assigned:
   // plain loops, since a closure reassigning outer state is an impure render pattern.
   const finalPlans = [];
   {
      let stitchPosition = 0;
      for (const plan of segmentPlans) {
         const stitched = [];
         for (const fragment of plan.fragmentPlans) {
            const fragmentReading = fragmentSlices[stitchPosition];
            stitchPosition += 1;
            stitched.push(fragment ? { text: fragment.text, reading: fragmentReading } : null);
         }
         finalPlans.push({ ...plan, fragmentPlans: stitched });
      }
   }
   return (
      <>
         {finalPlans.map(({ index, owned, pieces, byAnchor, fragmentPlans }) => {
            if (owned.length < 1) {
               const plan = fragmentPlans[0];
               return plan ? <CatalogBody key={`plain-${index}`} body={{ format: "markdown@1", text: plan.text }} stayOnDeployment={stayOnDeployment} reading={plan.reading} /> : null;
            }
            // Figures whose anchors did not resolve emit no piece: their static fallback stays exactly as authored.
            return (
               <Fragment key={index}>
                  {pieces.map((piece, pieceIndex) => {
                     if (piece.type === "markdown") {
                        const plan = fragmentPlans[pieceIndex];
                        return plan ? <CatalogBody key={pieceIndex} body={{ format: "markdown@1", text: plan.text }} stayOnDeployment={stayOnDeployment} reading={plan.reading} /> : null;
                     }
                     const view = byAnchor.get(`${piece.anchor.kind}:${piece.anchor.ordinal}`);
                     if (!view) return null;
                     return (
                        <InteractionProvider key={pieceIndex} view={view}>
                           <FigureCard view={view} />
                        </InteractionProvider>
                     );
                  })}
               </Fragment>
            );
         })}
      </>
   );
}

function FigureCard({ view }: { view: ArchitectureInteractionView }) {
   // concept_flow takes the same flow layout and views (8076956664 item 2); the decision and core views
   // absent from its data simply never render.
   return <FlowDiagramServer view={view} />;
}

const REFERENCE_DEFINITION = /^ {0,3}\[[^\]]+\]:\s+\S/;

/** Every link reference definition in the document, fence-aware so an example inside code stays code. */
function extractReferenceDefinitions(text: string): string[] {
   const defs: string[] = [];
   let fence: string | null = null;
   for (const line of text.split("\n")) {
      const inCode = fence !== null;
      const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
      if (fence === null) {
         if (match) fence = match[1];
      } else if (match && match[1].startsWith(fence) && !match[2].trim()) {
         fence = null;
      }
      if (!inCode && fence === null && REFERENCE_DEFINITION.test(line)) defs.push(line);
   }
   return defs;
}

/** Appends the document's reference definitions so the fragment resolves the same links; definitions render nothing. */
function withReferenceDefinitions(text: string, defs: readonly string[]): string {
   if (defs.length < 1) return text;
   const present = new Set(defs.filter((def) => text.includes(def)));
   const missing = defs.filter((def) => !present.has(def));
   if (missing.length < 1) return text;
   return `${text}\n\n${missing.join("\n")}`;
}
