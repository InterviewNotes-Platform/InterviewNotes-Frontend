import { getCatalogTrack, listCatalogItems, listCatalogTracks } from "@/lib/catalog/client";
import type { CatalogMeta, CatalogTrack } from "@/lib/catalog/types";
import { buildSearchIndex, type SearchIndex } from "@/lib/search/searchIndex";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 100;
/** A bound on the cursor walk, far above the catalog's size, so a repeating cursor cannot loop for ever. */
const MAX_PAGES = 50;
// The upstream public reads keep their own 60 s cache; this answer is never stored again on the way to the browser.
const HEADERS = { "cache-control": "no-store" };

async function allItems(): Promise<CatalogMeta[] | null> {
   const items: CatalogMeta[] = [];
   let cursor: string | undefined;
   for (let page = 0; page < MAX_PAGES; page++) {
      const answer = await listCatalogItems({ limit: PAGE_SIZE, cursor });
      if (answer.status !== "ok") return null;
      items.push(...answer.data.items);
      if (!answer.data.next_cursor) return items;
      cursor = answer.data.next_cursor;
   }
   return null;
}

/** Every listed Track's outline in list order. A Track retired since the list was read is left out; any failure is null. */
async function outlines(): Promise<CatalogTrack[] | null> {
   const list = await listCatalogTracks();
   if (list.status !== "ok") return null;
   const answers = await Promise.all(list.data.tracks.map(({ slug }) => getCatalogTrack(slug)));
   if (answers.some(({ status }) => status !== "ok" && status !== "notFound" && status !== "retired")) return null;
   return answers.flatMap((answer) => (answer.status === "ok" ? [answer.data] : []));
}

async function readIndex(): Promise<SearchIndex | null> {
   const [tracks, items] = await Promise.all([outlines(), allItems()]);
   return tracks && items ? buildSearchIndex(tracks, items) : null;
}

/** Public metadata only, the same for every caller: no session is read or sent, and no body is ever requested. */
export async function GET() {
   const index = await readIndex();
   return index ? Response.json(index, { headers: HEADERS }) : Response.json({ code: "unavailable" }, { status: 503, headers: HEADERS });
}
