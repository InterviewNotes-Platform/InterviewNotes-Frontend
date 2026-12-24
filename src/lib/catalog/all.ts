import { listCatalogItems } from "@/lib/catalog/client";
import type { CatalogMeta } from "@/lib/catalog/types";

const PAGE_SIZE = 100;
const PAGE_CAP = 50;

/** Every published item, page by page. `complete` is false when a page could not be read. */
export async function listAllCatalogItems(): Promise<{ items: CatalogMeta[]; complete: boolean }> {
   const items: CatalogMeta[] = [];
   let cursor: string | undefined;
   for (let page = 0; page < PAGE_CAP; page += 1) {
      const result = await listCatalogItems({ limit: PAGE_SIZE, cursor });
      if (result.status !== "ok") return { items, complete: false };
      items.push(...result.data.items);
      if (!result.data.next_cursor) break;
      cursor = result.data.next_cursor;
   }
   return { items, complete: true };
}
