import { Fragment } from "react";
import { CatalogBody, type ReadingMode } from "@/components/catalog/CatalogBody";
import { headingLines, markdownBlocks, parseBlocks } from "@/components/catalog/blocks";
import type { CatalogItem } from "@/lib/catalog/types";
import { chapterSegments, spliceFigures, type Anchor } from "./anchoredFigures";
import { architectureViews } from "./architectureView";
import { ArchitectureCard } from "./ArchitectureCard";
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
   let headingCursor = 0;
   const fragmentReading = (text: string, scope: string): ReadingMode | undefined => {
      if (!reading) return undefined;
      const count = markdownBlocks(parseBlocks(text)).flatMap((block) => headingLines(block.text)).length;
      const slice = item.headings.slice(headingCursor, headingCursor + count);
      headingCursor += count;
      return { ...reading, headings: slice, exhibitScope: scope };
   };
   let fragmentCounter = 0;
   const nextScope = () => `lesson-fragment-${(fragmentCounter += 1)}`;
   // Link reference definitions are document-scoped in markdown, so each rendered fragment carries the full set:
   // without them a reference-style link in one chapter whose definition sits in another would silently un-link.
   const referenceDefs = extractReferenceDefinitions(body);
   return (
      <>
         {segments.map((segment, index) => {
            const owned = segment.id ? figures.filter((view) => view.owning_section_id === segment.id) : [];
            const text = segment.lines.join("\n");
            if (owned.length < 1) {
               return <CatalogBody key={`plain-${index}`} body={{ format: "markdown@1", text: withReferenceDefinitions(text, referenceDefs) }} stayOnDeployment={stayOnDeployment} reading={fragmentReading(text, nextScope())} />;
            }
            const anchors: Anchor[] = owned.map((view) =>
               view.fallback!.mermaid_index !== undefined
                  ? { kind: "mermaid" as const, ordinal: view.fallback!.mermaid_index }
                  : { kind: "table" as const, ordinal: view.fallback!.table_index! },
            );
            const pieces = spliceFigures(text, anchors);
            // Figures whose anchors did not resolve emit no piece: their static fallback stays exactly as authored.
            const byAnchor = new Map(owned.map((view, position) => [`${anchors[position].kind}:${anchors[position].ordinal}`, view] as const));
            return (
               <Fragment key={index}>
                  {pieces.map((piece, pieceIndex) => {
                     if (piece.type === "markdown") {
                        return piece.text.trim() ? <CatalogBody key={pieceIndex} body={{ format: "markdown@1", text: withReferenceDefinitions(piece.text, referenceDefs) }} stayOnDeployment={stayOnDeployment} reading={fragmentReading(piece.text, nextScope())} /> : null;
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
   return <ArchitectureCard view={view} />;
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
