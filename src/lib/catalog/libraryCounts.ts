import { listCatalogItems } from "./client";
import type { CatalogItemPage, CatalogItemType, CatalogResult } from "./types";

/** Published inventory counts by item type, derived from the public catalog list; the only library numbers the homepage may show. */
export interface LibraryCounts {
   problem: number;
   lesson: number;
   knowledge: number;
}

export interface LibraryScan {
   /** The scan's first page, exactly as the public list returns it: the role strip reads the same entries, so no second read is needed. */
   firstPage: CatalogResult<CatalogItemPage>;
   /** Counts over every page of the public list, or null when any page failed or never ended: a partial scan is not a count. */
   counts: LibraryCounts | null;
}

/** The counted types; anything else the list ever carries is not part of the inventory numbers. */
const COUNTED_TYPES: readonly CatalogItemType[] = ["problem", "lesson", "knowledge"];
const SCAN_PAGE_LIMIT = 100;
/** A runaway cursor loop is a failure, not an infinite read: far beyond any catalog this count is for. */
const SCAN_MAX_PAGES = 50;

/** Count the entries of the given pages per counted type. Pure, so the scan's arithmetic is testable without the API. */
export function countItemsByType(pages: readonly CatalogItemPage[]): LibraryCounts {
   const counts: LibraryCounts = { problem: 0, lesson: 0, knowledge: 0 };
   for (const page of pages) {
      for (const item of page.items) {
         if (COUNTED_TYPES.includes(item.type)) counts[item.type] += 1;
      }
   }
   return counts;
}

/**
 * The published catalog read the homepage's inventory numbers come from: the public item list, page after page until the
 * cursor runs out. The first page is kept for the role strip, so the scan is the only list read the page needs. A page
 * that fails or a scan that does not end leaves the counts null rather than a number that is not true.
 */
export async function scanLibraryItems(): Promise<LibraryScan> {
   const first = await listCatalogItems({ limit: SCAN_PAGE_LIMIT });
   if (first.status !== "ok") return { firstPage: first, counts: null };
   const pages: CatalogItemPage[] = [first.data];
   let cursor = first.data.next_cursor;
   let failed = false;
   while (cursor !== null && pages.length < SCAN_MAX_PAGES) {
      const page = await listCatalogItems({ limit: SCAN_PAGE_LIMIT, cursor });
      if (page.status !== "ok") {
         failed = true;
         break;
      }
      pages.push(page.data);
      cursor = page.data.next_cursor;
   }
   const complete = !failed && cursor === null;
   return { firstPage: first, counts: complete ? countItemsByType(pages) : null };
}
