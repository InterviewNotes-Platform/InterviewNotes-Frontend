import type { SearchIndex } from "./searchIndex";

/* The browser's one read of `/api/search-index` per tab: held in memory only, shared by every caller (FE-3 §8.1, §5.2). */

let pending: Promise<SearchIndex> | null = null;

const isIndex = (body: unknown): body is SearchIndex =>
   typeof body === "object" && body !== null && Array.isArray((body as SearchIndex).items) && Array.isArray((body as SearchIndex).tracks);

/** Rejects when the index cannot be read; a failure is forgotten, so the next call asks again. */
export function loadSearchIndex(): Promise<SearchIndex> {
   pending ??= fetch("/api/search-index")
      .then(async (response) => {
         if (!response.ok) throw new Error(`search index: ${response.status}`);
         const body: unknown = await response.json();
         if (!isIndex(body)) throw new Error("search index: unexpected shape");
         return body;
      })
      .catch((error) => {
         pending = null;
         throw error;
      });
   return pending;
}

/** Test seam. */
export function forgetSearchIndex(): void {
   pending = null;
}
