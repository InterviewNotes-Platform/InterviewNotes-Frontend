import { cache } from "react";
import type { Nodes, Root } from "mdast";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified, type Processor } from "unified";
import { countParse } from "@/lib/perf/hotpath";
import type { CatalogItem } from "@/lib/catalog/types";
import { markdownBlocks, parseBlocks } from "@/components/catalog/blocks";

const parser = unified().use(remarkParse).use(remarkGfm);

const INLINE_MATH_SENTINEL = "\uE000INMATH:";
const LITERAL_TYPES = new Set(["code", "inlineCode", "html", "definition", "yaml", "toml"]);

interface MathCandidate {
   start: number;
   end: number;
   source: string;
}

function rangeOf(node: Root | Nodes): [number, number] | null {
   const start = node.position?.start.offset;
   const end = node.position?.end.offset;
   return typeof start === "number" && typeof end === "number" ? [start, end] : null;
}

function childrenOf(node: Root | Nodes): Nodes[] {
   return "children" in node && Array.isArray(node.children) ? (node.children as Nodes[]) : [];
}

function contains(node: Root | Nodes, position: number): boolean {
   const range = rangeOf(node);
   return range !== null && position >= range[0] && position < range[1];
}

/** Whether a source position is inside Markdown syntax whose contents must remain literal. */
function isLiteralPosition(node: Root | Nodes, position: number, atomicSpans: [number, number][]): boolean {
   if (!contains(node, position)) return false;
   const range = rangeOf(node);
   // Markdown syntax that begins inside an atomic math span is an artifact of the TeX source, not real syntax.
   if (LITERAL_TYPES.has(node.type) && range !== null && atomicSpans.some(([start, end]) => range[0] >= start && range[0] < end)) return false;
   if (LITERAL_TYPES.has(node.type)) return true;
   if ((node.type === "link" || node.type === "image") && !childrenOf(node).some((child) => contains(child, position))) return true;
   return childrenOf(node).some((child) => isLiteralPosition(child, position, atomicSpans));
}

function maskRange(text: string, start: number, end: number): string {
   const mask = text
      .slice(start, end)
      .split("")
      .map((char) => (char === "\n" ? char : "x"))
      .join("");
   return `${text.slice(0, start)}${mask}${text.slice(end)}`;
}

function findMath(text: string, isLiteral: (position: number, candidate: MathCandidate | null) => boolean, accept: (candidate: MathCandidate) => void): MathCandidate[] {
   const found: MathCandidate[] = [];
   let at = 0;
   while (at < text.length) {
      const start = text.indexOf("\\(", at);
      if (start === -1) return found;
      if (text[start - 1] === "\\" || isLiteral(start, null)) {
         at = start + 2;
         continue;
      }

      let closeSearch = start + 2;
      let accepted = false;
      for (;;) {
         const close = text.indexOf("\\)", closeSearch);
         const paragraphEnd = text.indexOf("\n\n", start + 2);
         if (close <= start + 2 || (paragraphEnd !== -1 && paragraphEnd < close)) break;
         const candidate = { start, end: close + 2, source: text.slice(start + 2, close) };
         if (isLiteral(close, candidate)) {
            closeSearch = close + 2;
            continue;
         }
         accept(candidate);
         found.push(candidate);
         at = close + 2;
         accepted = true;
         break;
      }
      if (!accepted) at = start + 2;
   }
   return found;
}

/**
 * `markdown@1` uses TeX's inline delimiters `\\(…\\)`. CommonMark does not know them: without protection it
 * treats each backslash as escaping punctuation, and `_`/`^` inside the expression as ordinary Markdown tokens.
 * A first parse tells us which source ranges are real text, so examples in code and link destinations stay literal.
 * The expression is URI-encoded inside marked inline code: encoding is stable there even in GFM tables, where
 * backslash-escaped pipes are normalized before inline code is parsed.
 */
export function protectInlineMath(text: string): string {
   if (!text.includes("\\(")) return text;
   let masked = text;
   let tree = parser.parse(masked) as unknown as Root;
   const candidates = findMath(
      text,
      (position, candidate) => isLiteralPosition(tree, position, candidate ? [[candidate.start, candidate.end]] : []),
      (candidate) => {
         masked = maskRange(masked, candidate.start, candidate.end);
         // Emphasis characters cannot hide a code span or link destination. Only reparse when the atomic TeX
         // carried syntax that can change those literal boundaries; ordinary corpus formulas avoid the extra parse.
         if (/[`\[\]<!]/.test(candidate.source)) tree = parser.parse(masked) as unknown as Root;
      },
   );
   let out = text;
   for (const { start, end, source } of candidates.reverse()) {
      // Keep source line numbers stable; the zero-width character stops a padding line becoming a blank line.
      const padding = "\n\u200b".repeat((source.match(/\n/g) ?? []).length);
      out = `${out.slice(0, start)}\`${INLINE_MATH_SENTINEL}${encodeURIComponent(source)}${padding}\`${out.slice(end)}`;
   }
   return out;
}

export function inlineMathSource(text: string): string | null {
   if (!text.startsWith(INLINE_MATH_SENTINEL)) return null;
   try {
      return decodeURIComponent(text.slice(INLINE_MATH_SENTINEL.length).replace(/(?:[ \n]\u200b)+$/, ""));
   } catch {
      return null;
   }
}

/**
 * The tree of one markdown text across renders. Parsing is a pure function of the text, so a tree is correct for every
 * later render of the same text — a republished body is a new key, never a stale hit — while a render that re-parses it
 * pays the full cost again. React's request-scoped `cache` cannot help across requests: the catalogue's pages render
 * dynamically on every visit, so without this store each visit re-parses every block, the largest cost of one render.
 * The key is the text itself: no hash collision can ever serve another text's tree, and the string is already in memory.
 * `globalThis` because the framework may load this module into more than one bundle — two stores would double the memory
 * and halve the hit rate, never corrupt: entries are write-once for one exact text.
 */
const TREE_CACHE_TEXT_BUDGET = 16 * 1024 * 1024;

interface TreeStore {
   entries: Map<string, Root>;
   bytes: number;
}

const treeSlot = globalThis as { __markdownTreeStore?: TreeStore };
const treeStore: TreeStore = treeSlot.__markdownTreeStore ?? { entries: new Map(), bytes: 0 };
treeSlot.__markdownTreeStore = treeStore;

function treeFor(text: string): Root | undefined {
   const held = treeStore.entries.get(text);
   if (!held) return undefined;
   // Most-recently-used ordering: a hot block survives, a body read once in a burst does not crowd it out.
   treeStore.entries.delete(text);
   treeStore.entries.set(text, held);
   return held;
}

function storeTree(text: string, tree: Root): void {
   if (treeStore.entries.has(text)) return;
   treeStore.entries.set(text, tree);
   treeStore.bytes += text.length;
   while (treeStore.bytes > TREE_CACHE_TEXT_BUDGET && treeStore.entries.size > 1) {
      const oldest = treeStore.entries.keys().next().value!;
      treeStore.bytes -= oldest.length;
      treeStore.entries.delete(oldest);
   }
}

/** Test seam: drop every tree the store holds, so one test's parsing never answers for another's. */
export function forgetMarkdownTrees(): void {
   treeStore.entries.clear();
   treeStore.bytes = 0;
}

const parse = (text: string) => {
   if (parseOnce()) {
      const held = treeFor(text);
      if (held) return held;
   }
   countParse();
   const tree = parser.parse(protectInlineMath(text));
   if (parseOnce()) storeTree(text, tree);
   return tree;
};
const parsedThisRender = cache(parse);

/** `BODY_PARSE_ONCE=off` restores a fresh parse at every use, with no reuse and no early parse. */
export const parseOnce = () => process.env.BODY_PARSE_ONCE !== "off";

/** The tree of one markdown block, parsed once per render and once across renders for one exact text. */
export const parseMarkdown = (text: string) => (parseOnce() ? parsedThisRender(text) : parse(text));

/** A react-markdown remark plugin: take the tree `parseMarkdown` holds, or a fresh normalized parse when sharing is off. */
export function sharedParse(this: Processor): void {
   this.parser = (doc) => parseMarkdown(String(doc));
}

/**
 * Parses the released markdown while the item's Track reads are in flight, yielding between blocks so those reads keep moving.
 * It never rejects: a failure logs one fixed message, nothing from the error, and the render parses what is left as it always did.
 */
export async function parseReleasedBodies({ body, sections }: Pick<CatalogItem, "body" | "sections">): Promise<void> {
   if (!parseOnce()) return;
   try {
      for (const found of [body, ...sections.map((section) => section.body)]) {
         if (found?.format !== "markdown@1") continue;
         for (const block of markdownBlocks(parseBlocks(found.text))) {
            await new Promise<void>((resolve) => setImmediate(resolve));
            parseMarkdown(block.text);
         }
      }
   } catch {
      console.error("catalog: early parse stopped");
   }
}
