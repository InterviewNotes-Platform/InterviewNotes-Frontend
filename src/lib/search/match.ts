import type { SearchRow } from "./searchIndex";
import { visibleTopics } from "@/lib/catalog/practice";

/* Matching over title, tags and summary (FE-3 §8.1): case- and accent-insensitive, substring, title matches first. */

/** The text without case or accents, with where each of its characters came from. */
function fold(text: string): { folded: string; at: number[] } {
   let folded = "";
   const at: number[] = [];
   let index = 0;
   for (const character of text) {
      for (const part of character.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()) {
         folded += part;
         for (let unit = 0; unit < part.length; unit++) at.push(index);
      }
      index += character.length;
   }
   at.push(index);
   return { folded, at };
}

export const queryTokens = (query: string) => fold(query).folded.split(/\s+/).filter(Boolean);

/** Lower is better; null when the token is nowhere in the row. */
function rank(token: string, title: string, tags: string, summary: string): number | null {
   if (title.startsWith(token)) return 0;
   if (title.split(/[^\p{L}\p{N}]+/u).some((word) => word.startsWith(token))) return 1;
   if (title.includes(token)) return 2;
   if (tags.includes(token)) return 3;
   return summary.includes(token) ? 4 : null;
}

/** The rows holding every word of the query, best first. A blank query matches nothing. */
export function searchRows(rows: readonly SearchRow[], query: string): SearchRow[] {
   const tokens = queryTokens(query);
   if (tokens.length === 0) return [];
   return rows
      .flatMap((row) => {
         const title = fold(row.title).folded;
         const tags = fold(visibleTopics(row.tags).join(" ")).folded;
         const summary = fold(row.summary).folded;
         const ranks = tokens.map((token) => rank(token, title, tags, summary));
         return ranks.includes(null) ? [] : [{ row, worst: Math.max(...(ranks as number[])) }];
      })
      .sort((a, b) => a.worst - b.worst || a.row.title.localeCompare(b.row.title))
      .map(({ row }) => row);
}

/** `title` cut into plain and matched pieces, in order, for highlighting. */
export function highlight(title: string, query: string): { text: string; match: boolean }[] {
   const { folded, at } = fold(title);
   const marked = new Array<boolean>(title.length).fill(false);
   for (const token of queryTokens(query)) {
      for (let from = folded.indexOf(token); from !== -1; from = folded.indexOf(token, from + token.length)) {
         marked.fill(true, at[from], at[from + token.length]);
      }
   }
   const pieces: { text: string; match: boolean }[] = [];
   for (let index = 0; index < title.length; index++) {
      const last = pieces[pieces.length - 1];
      if (last && last.match === marked[index]) last.text += title[index];
      else pieces.push({ text: title[index], match: marked[index] });
   }
   return pieces;
}
