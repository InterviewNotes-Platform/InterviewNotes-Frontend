/**
 * Splits a Lesson's `markdown@1` body into chapter segments and splices interaction cards at their contract
 * fallback anchors (v0 §6.1): `{section_id, mermaid_index}` or `{section_id, table_index}`, ordinals zero-based
 * inside the owning section. The static figure IS the fallback: a valid enhancement replaces exactly that fence
 * or table, never duplicates it, and anything unrecognized leaves the markdown untouched.
 *
 * Scanning mirrors the backend body scanner: lines inside fenced code are literal, and a `##` inside a `:::`
 * directive is callout content, not a chapter boundary.
 */

const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;
const DIRECTIVE_OPEN = /^ {0,3}:::[ \t]*\S/;
const DIRECTIVE_CLOSE = /^ {0,3}:::[ \t]*$/;
const HEADING2 = /^ {0,3}##(?:[ \t]+(.*?))?[ \t]*$/;
const AUTHORED_ID = /\{#([A-Za-z][\w:-]*)\}[ \t]*$/;

export interface ChapterSegment {
   /** The authored `{#id}` of the chapter heading, or the compiler-derived text when the server reports one. */
   id: string | null;
   lines: string[];
}

function fenceAfter(fence: string | null, line: string): string | null {
   const match = FENCE.exec(line);
   if (fence === null) return match ? match[1] : null;
   return match && match[1].startsWith(fence) && !match[2].trim() ? null : fence;
}

/**
 * Chapter segments in document order, headed by the preamble before the first `##` (id null). `fallbackIds` are
 * the server-reported heading ids in document order: an authored `{#id}` in the source wins; otherwise the next
 * server id is assigned so the compiler's derived anchor keeps working. Content before the first chapter heading
 * can never own a figure (a concept_flow fallback section_id is always a chapter), which the caller's lookup
 * enforces by construction.
 */
export function chapterSegments(text: string, headingIds: readonly string[] = []): ChapterSegment[] {
   const segments: ChapterSegment[] = [{ id: null, lines: [] }];
   let fence: string | null = null;
   let directiveDepth = 0;
   const derived = [...headingIds];
   for (const line of text.split("\n")) {
      const inCode = fence !== null;
      const before = fence;
      fence = fenceAfter(fence, line);
      if (!inCode && before === null && fence === null) {
         if (DIRECTIVE_OPEN.test(line)) directiveDepth += 1;
         else if (directiveDepth > 0 && DIRECTIVE_CLOSE.test(line)) directiveDepth -= 1;
         const heading = HEADING2.exec(line);
         if (heading) {
            // Every level-two heading line consumes one server-reported heading in document order — the
            // backend's rule counts headings inside directives too, since they render as real document
            // headings. Only a depth-zero heading is a chapter; a callout's heading is content.
            const next = derived.shift() ?? null;
            if (directiveDepth === 0) {
               const authored = heading[1] ? AUTHORED_ID.exec(heading[1]) : null;
               const id = authored ? authored[1] : next;
               segments.push({ id, lines: [line] });
               continue;
            }
         }
      }
      segments[segments.length - 1].lines.push(line);
   }
   return segments;
}

export type Anchor =
   | { kind: "mermaid"; ordinal: number }
   | { kind: "table"; ordinal: number };

export interface SplicedFigure {
   before: string;
   after: string;
   found: boolean;
}

const MERMAID_OPEN = /^ {0,3}(`{3,}|~{3,})mermaid(?:\s|$)/;
// GFM rows and dividers may omit their outer pipes: a row is any line holding a pipe, a divider only
// pipe/dash/colon/space with at least one dash per cell. Counting must match what renders as a table.
// An ATX heading (one to six marks then space or end) is never a row; `#123 | Open` is not a heading.
const TABLE_ROW = /^ {0,3}(?!#{1,6}(?:\s|$))\S[^\n]*\|[^\n]*$/;
const TABLE_DIVIDER = /^ {0,3}\|?[ ]*:?-+:?[ ]*(\|[ ]*:?-+:?[ ]*)+\|?[ \t]*$/;

/** A bare closing fence of the opener's character at least its length, as CommonMark closes fences. */
function mermaidClose(line: string, open: string): boolean {
   const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
   return match !== null && match[1][0] === open[0] && match[1].length >= open.length;
}

/**
 * Removes the ordinal-th figure of the anchor's kind from the section's markdown. `found` false means the anchor
 * does not resolve (stale or malformed interaction data): the section renders exactly as authored, statically.
 */
export function spliceFigure(text: string, anchor: Anchor): SplicedFigure {
   const lines = text.split("\n");
   let fence: string | null = null;
   let seen = 0;
   for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const inCode = fence !== null;
      const before = fence;
      fence = fenceAfter(fence, line);
      if (anchor.kind === "mermaid" && !inCode && before === null && MERMAID_OPEN.test(line)) {
         if (seen !== anchor.ordinal) {
            seen += 1;
            continue;
         }
         // The fence close is the first bare fence line of the opener's length or more after the opener.
         const open = MERMAID_OPEN.exec(line)![1];
         for (let end = index + 1; end < lines.length; end++) {
            if (mermaidClose(lines[end], open)) {
               return { before: lines.slice(0, index).join("\n"), after: lines.slice(end + 1).join("\n"), found: true };
            }
         }
         return { before: text, after: "", found: false };
      }
      if (anchor.kind === "table" && !inCode && before === null && fence === null && TABLE_ROW.test(line)) {
         // A table opens at a header row followed by its divider row; contiguous row lines are its body.
         if (!TABLE_DIVIDER.test(lines[index + 1] ?? "")) continue;
         if (seen !== anchor.ordinal) {
            seen += 1;
            continue;
         }
         let end = index + 1;
         while (end < lines.length && TABLE_ROW.test(lines[end])) end += 1;
         return { before: lines.slice(0, index).join("\n"), after: lines.slice(end).join("\n"), found: true };
      }
   }
   return { before: text, after: "", found: false };
}

export type BodyPiece = { type: "markdown"; text: string } | { type: "figure"; anchor: Anchor };

/**
 * One pass over a chapter's markdown collecting every figure the anchors name, as alternating markdown/figure
 * pieces in document order. Ordinals are per-kind positions in the original unspliced text, so any number of
 * cards can share a section without index drift. An anchor that resolves to nothing yields no piece — the
 * static figure stays exactly as authored.
 */
export function spliceFigures(text: string, anchors: readonly Anchor[]): BodyPiece[] {
   if (anchors.length < 1) return [{ type: "markdown", text }];
   const lines = text.split("\n");
   const pieces: BodyPiece[] = [];
   let fence: string | null = null;
   let seenMermaid = 0;
   let seenTable = 0;
   let cursor = 0;
   const wanted = (kind: Anchor["kind"], ordinal: number) => anchors.some((anchor) => anchor.kind === kind && anchor.ordinal === ordinal);
   const anchorFor = (kind: Anchor["kind"], ordinal: number) => anchors.find((anchor) => anchor.kind === kind && anchor.ordinal === ordinal)!;

   for (let index = 0; index < lines.length; index++) {
      const line = lines[index];
      const inCode = fence !== null;
      const before = fence;
      fence = fenceAfter(fence, line);
      if (!inCode && before === null && MERMAID_OPEN.test(line)) {
         const ordinal = seenMermaid;
         seenMermaid += 1;
         if (!wanted("mermaid", ordinal)) continue;
         const open = MERMAID_OPEN.exec(line)![1];
         for (let end = index + 1; end < lines.length; end++) {
            if (mermaidClose(lines[end], open)) {
               pieces.push({ type: "markdown", text: lines.slice(cursor, index).join("\n") });
               pieces.push({ type: "figure", anchor: anchorFor("mermaid", ordinal) });
               cursor = end + 1;
               index = end;
               // The scan jumps past the whole fence, so the tracker must not stay open on the opener it saw.
               fence = null;
               break;
            }
         }
         continue;
      }
      if (!inCode && before === null && fence === null && TABLE_ROW.test(line) && TABLE_DIVIDER.test(lines[index + 1] ?? "")) {
         const ordinal = seenTable;
         seenTable += 1;
         if (!wanted("table", ordinal)) continue;
         let end = index + 1;
         while (end < lines.length && TABLE_ROW.test(lines[end])) end += 1;
         pieces.push({ type: "markdown", text: lines.slice(cursor, index).join("\n") });
         pieces.push({ type: "figure", anchor: anchorFor("table", ordinal) });
         cursor = end;
         index = end - 1;
         continue;
      }
   }
   pieces.push({ type: "markdown", text: lines.slice(cursor).join("\n") });
   return pieces.filter((piece) => piece.type !== "markdown" || piece.text.trim().length > 0 || pieces.length === 1);
}
