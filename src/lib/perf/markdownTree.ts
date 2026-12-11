import { cache } from "react";
import remarkGfm from "remark-gfm";
import remarkParse from "remark-parse";
import { unified, type Processor } from "unified";
import { countParse } from "@/lib/perf/hotpath";
import type { CatalogItem } from "@/lib/catalog/types";
import { markdownBlocks, parseBlocks } from "@/components/catalog/blocks";

const parser = unified().use(remarkParse).use(remarkGfm);

const INLINE_MATH_SENTINEL = "\uE000INMATH:";
const FENCE = /^ {0,3}(`{3,}|~{3,})(.*)$/;

function nextFence(fence: string | null, line: string): string | null {
   const match = FENCE.exec(line);
   if (fence === null) return match ? match[1] : null;
   return match && match[1].startsWith(fence) && !match[2].trim() ? null : fence;
}

function backticksNeeded(text: string): string {
   const runs = [0, ...[...text.matchAll(/`+/g)].map((match) => match[0].length)];
   return "`".repeat(Math.max(...runs) + 1);
}

/** Protect one line's `\\(…\\)` spans as inline code so Markdown emphasis and escaping never rewrite the expression. */
function protectMathLine(line: string): string {
   let out = "";
   let at = 0;
   let codeRun = 0;
   while (at < line.length) {
      if (line[at] === "`") {
         let stop = at;
         while (line[stop] === "`") stop += 1;
         const run = stop - at;
         if (codeRun === 0) {
            const marker = "`".repeat(run);
            if (line.indexOf(marker, stop) !== -1) codeRun = run;
         } else if (run === codeRun) {
            codeRun = 0;
         }
         out += line.slice(at, stop);
         at = stop;
         continue;
      }
      if (codeRun === 0 && line.startsWith("\\(", at)) {
         const close = line.indexOf("\\)", at + 2);
         if (close > at + 2) {
            const source = line.slice(at + 2, close);
            const ticks = backticksNeeded(source);
            out += `${ticks}${INLINE_MATH_SENTINEL}${source}${ticks}`;
            at = close + 2;
            continue;
         }
      }
      out += line[at];
      at += 1;
   }
   return out;
}

/**
 * `markdown@1` uses TeX's inline delimiters `\\(…\\)`. CommonMark does not know them: without protection it
 * treats each backslash as escaping punctuation, and `_`/`^` inside the expression as ordinary Markdown tokens.
 * Keep the exact expression inside inline code marked for the catalog renderer; code fences and inline code stay literal.
 */
export function protectInlineMath(text: string): string {
   if (!text.includes("\\(")) return text;
   let fence: string | null = null;
   return text
      .split("\n")
      .map((line) => {
         const inCode = fence !== null;
         fence = nextFence(fence, line);
         return inCode || fence !== null ? line : protectMathLine(line);
      })
      .join("\n");
}

export function inlineMathSource(text: string): string | null {
   return text.startsWith(INLINE_MATH_SENTINEL) ? text.slice(INLINE_MATH_SENTINEL.length) : null;
}

const parse = (text: string) => (countParse(), parser.parse(protectInlineMath(text)));
const parsedThisRender = cache(parse);

/** `BODY_PARSE_ONCE=off` restores a fresh parse at every use, with no reuse and no early parse. */
export const parseOnce = () => process.env.BODY_PARSE_ONCE !== "off";

/** The tree of one markdown block, parsed once per render (React's request-scoped `cache`, never kept across requests). */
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
