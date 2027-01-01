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

/** The scan as two promises over one chain of reads: the first page settles as soon as it arrives, the scan when the cursor chain ends. */
export interface LibraryScanRead {
   /** The scan's first page as its own promise: the role strip renders from it without waiting for the continuation pages. */
   firstPage: Promise<CatalogResult<CatalogItemPage>>;
   /** The completed scan: the first page for the strip plus counts over every page, or null counts when any page failed or never ended. */
   scan: Promise<LibraryScan>;
}

/**
 * The published catalog read the homepage's inventory numbers come from: the public item list, page after page until the
 * cursor runs out. The first page is kept for the role strip, so the scan is the only list read the page needs — and the
 * strip never waits for the continuation pages the counts do. A page that fails or a scan that does not end leaves the
 * counts null rather than a number that is not true.
 */
export function scanLibraryItems(): LibraryScanRead {
   const firstPage = listCatalogItems({ limit: SCAN_PAGE_LIMIT });
   const scan = (async (): Promise<LibraryScan> => {
      const first = await firstPage;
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
   })();
   return { firstPage, scan };
}
