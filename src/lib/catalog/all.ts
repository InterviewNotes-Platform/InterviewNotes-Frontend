import { listCatalogItems } from "@/lib/catalog/client";
import type { CatalogMeta } from "@/lib/catalog/types";

const PAGE_SIZE = 100;
const PAGE_CAP = 50;

/**
 * Every published item, page by page. `complete` is false when a page could not be read — or when the chain
 * itself ran out of time: a backend answering every page just inside the read timeout would otherwise hold the
 * invocation past the host's own limit, so the chain shares one deadline across its pages.
 */
export const LIST_ALL_CHAIN_BUDGET_MS = 8000;

export async function listAllCatalogItems(): Promise<{ items: CatalogMeta[]; complete: boolean }> {
   const items: CatalogMeta[] = [];
   const deadline = Date.now() + LIST_ALL_CHAIN_BUDGET_MS;
   let cursor: string | undefined;
   for (let page = 0; page < PAGE_CAP; page += 1) {
      if (Date.now() >= deadline) return { items, complete: false };
      const result = await listCatalogItems({ limit: PAGE_SIZE, cursor });
      if (result.status !== "ok") return { items, complete: false };
      items.push(...result.data.items);
      if (!result.data.next_cursor) break;
      cursor = result.data.next_cursor;
   }
   return { items, complete: true };
}
