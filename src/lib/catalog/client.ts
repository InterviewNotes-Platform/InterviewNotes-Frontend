import "server-only";


import { revalidateTag } from "next/cache";
import { after } from "next/server";

import { timeRead } from "@/lib/perf/hotpath";
import { createClient } from "@/lib/supabase/server";
import { previewDelivery } from "./preview";
import { SNAPSHOT_SERVE_ON_FAILURE_MS, passesItemSnapshotScan, passesSnapshotScan, purgeSnapshotStore, readLiveSnapshot, snapshotKey, snapshotStore, snapshotPurgeGeneration } from "./snapshot";
import type {
   CatalogLockedParts,
   CatalogBody,
   CatalogHeading,
   CatalogItem,
   CatalogItemListParams,
   CatalogItemPage,
   CatalogItemType,
   CatalogMeta,
   CatalogModule,
   CatalogOutlineEntry,
   CatalogPlacement,
   CatalogRelated,
   CatalogResult,
   CatalogSection,
   CatalogSpineEntry,
   CatalogTrack,
   CatalogTrackList,
   CatalogTrackSummary,
} from "./types";

/** How long a signed-out (or metadata) response may be cached at the edge. */
const REVALIDATE_SECONDS = 60;

/** The cache tag every shareable public catalog read carries, so a withdrawal, a scan rejection or the operator
 * purge can expire the framework cache on demand rather than inside its 60-second window. */
export const CATALOG_CACHE_TAG = "catalog-shareable-public";

/**
 * Expire every tagged catalog read at once: immediate expiry — the next read is a blocking miss, never a stale
 * serve. Outside a request's action/handler context the framework may refuse the call; the copy retirement
 * around it never depends on it, so the refusal costs nothing but the cache window the read path already had.
 */
export function expireCatalogCache(): void {
   try {
      revalidateTag(CATALOG_CACHE_TAG, { expire: 0 });
   } catch {
      // best-effort outside a route handler or action; the snapshot retirement stands either way
   }
}

/*
 * The framework refuses revalidateTag during a render — and every catalog read below answers inside one,
 * foreground or refresh — so an expiry the read path owes is scheduled into the response's own after-work,
 * the one render-adjacent context the framework accepts (verified end-to-end: an expiry scheduled there
 * really invalidates; one attempted inline throws every time). Where there is no response at all the
 * direct call is the same best effort it always was. Either way the copy retirement beside it never
 * depends on the expiry: worst case is the cache window the read path already had before the tag existed.
 */
function expireShareableCatalogCache(): void {
   try {
      after(() => {
         expireCatalogCache();
      });
   } catch {
      expireCatalogCache();
   }
}

/**
 * The server-side read budget (N8). A free-tier API sleeps and takes tens of seconds to wake; a host kills the
 * invocation at its own limit and serves its bare error page instead of the product. The budget is far below any
 * such limit and far above a warm read, so a sleeping backend costs the visitor one shell with a retry message —
 * never the host's page — and the retry machinery wakes it in the background.
 */
export const CATALOG_READ_TIMEOUT_MS = 5000;

/**
 * The public-content snapshot (N8, contract `public-content-snapshot-contract-2026-12-29.md`): when a fresh read
 * fails or times out, the stored copy of the same signed-out public read is served rather than nothing. Only the
 * reads every visitor shares are kept — the Track list, each Track outline, the unfiltered first page of items,
 * and the item body reads exactly as the reader makes them — never a filtered or cursor path, never the metadata
 * lanes, never a read that carried a session token. The write-time scan is the second belt: body-content keys
 * disqualify a metadata shape, a truthy withholding marker disqualifies an item body (contract §2, M2). Copies
 * serve up to the contract's 72-hour serve-on-failure age and are deleted the moment
 * the API answers authoritatively about access or existence (401, 402, 404, 410): while the API answers at all,
 * its answer is what the visitor receives. Serverless instances are ephemeral, so the in-memory binding is a
 * resilience, never a correctness dependency; the hosted binding is the owner's open decision.
 */

const LIST_FILTER_KEYS = ["type", "tag", "difficulty", "level", "access", "track", "module", "cursor"];

/**
 * An item body read exactly as the reader makes it: the bundled `/page` shape, or the bare item read of the
 * older-backend fallback — never `/meta`, never `/related` (public metadata lanes, not snapshotted in this
 * step), never a query. Item reads send the session whenever one exists, so the store eligibility additionally
 * depends on the read having carried no token at all.
 */
function copyableItemPath(path: string): boolean {
   return /^\/catalog\/items\/[^/?]+\/[^/?]+(?:\/page)?$/.test(path);
}

/** Only the reads shared by every visitor may be copied: the Track list, a Track outline, the unfiltered first page. */
function copyablePublicPath(path: string): boolean {
   if (path === "/catalog/tracks") return true;
   if (/^\/catalog\/tracks\/[^/?]+$/.test(path)) return true;
   if (!/^\/catalog\/items(?:\?|$)/.test(path)) return false;
   const query = path.includes("?") ? path.slice(path.indexOf("?") + 1) : "";
   return !query.split("&").some((pair) => LIST_FILTER_KEYS.includes(pair.split("=")[0]));
}

/** Test seam: drop every snapshot entry this instance holds. */
export async function forgetLastGoodPublicCopies(): Promise<void> {
   await snapshotStore().clear();
}

type Unavailable = Extract<CatalogResult<never>, { status: "unavailable" }>;

function unavailable(cause: Unavailable["cause"]): Unavailable {
   return { status: "unavailable", cause };
}

function apiUrl(): string | null {
   const url = process.env.API_URL;
   return url ? url.replace(/\/$/, "") : null;
}

/**
 * Whether a public catalog read is stored in the Data Cache on this deployment: true for production, false for a preview,
 * whose answers are private to this server and never stored, and false when no request can be made at all. Only a boolean:
 * the page that asks it never sees the credential or how it is delivered.
 */
export function publicReadsAreCached(): boolean {
   const base = apiUrl();
   return Boolean(base && previewDelivery(base)?.shareable);
}

/** The caller's Supabase access token, or null when signed out or Supabase is unreachable. */
async function getAccessToken(): Promise<string | null> {
   try {
      const supabase = await createClient();
      const { data } = await supabase.auth.getSession();
      return data.session?.access_token ?? null;
   } catch (error) {
      console.error("Could not read Supabase session:", error);
      return null;
   }
}

function isRecord(value: unknown): value is Record<string, unknown> {
   return typeof value === "object" && value !== null;
}

const ITEM_TYPES = ["knowledge", "lesson", "problem"];
const DIFFICULTIES = ["easy", "medium", "hard"];
const LEVELS = ["foundational", "intermediate", "advanced"];
const CATEGORIES = [
   "concept",
   "term",
   "technology",
   "research",
   "pattern",
   "quick_reference",
   "system_design",
   "ml_system_design",
   "low_level_design",
];

function isString(value: unknown): value is string {
   return typeof value === "string";
}

function isOneOfOrNull(value: unknown, allowed: string[]): boolean {
   return value === null || (isString(value) && allowed.includes(value));
}

function isMeta(value: unknown): value is CatalogMeta {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isString(value.type) &&
      ITEM_TYPES.includes(value.type) &&
      isString(value.slug) &&
      isString(value.title) &&
      isString(value.summary) &&
      Array.isArray(value.tags) &&
      value.tags.every(isString) &&
      isOneOfOrNull(value.category, CATEGORIES) &&
      isOneOfOrNull(value.difficulty, DIFFICULTIES) &&
      isOneOfOrNull(value.level, LEVELS) &&
      (value.access === "free" || value.access === "premium")
   );
}

/** Only `markdown@1` is renderable; any other body format is refused rather than shown raw. */
function isBody(value: unknown): value is CatalogBody {
   return isRecord(value) && value.format === "markdown@1" && isString(value.text);
}

function isHeading(value: unknown): value is CatalogHeading {
   return (
      isRecord(value) && isString(value.id) && typeof value.level === "number" && isString(value.text)
   );
}

/** `target` is null exactly when the link is withheld, so a withheld link never names a section. */
function isLink(value: unknown): boolean {
   return (
      isRecord(value) &&
      typeof value.withheld === "boolean" &&
      (value.target === null || isString(value.target)) &&
      (value.target === null) === value.withheld
   );
}

/** An absent field is an older backend; a present one must have its documented shape. Unknown strings are legal. */
function isSection(value: unknown): value is CatalogSection {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isString(value.type) &&
      (value.title === null || isString(value.title)) &&
      isBody(value.body) &&
      (value.spine_position === undefined || value.spine_position === null || isString(value.spine_position)) &&
      (value.link === undefined || value.link === null || isLink(value.link)) &&
      (value.dimension === undefined || value.dimension === null || isString(value.dimension))
   );
}

const SPINE_KINDS = ["interview_stage", "review_surface"];

/** `withheld` is a boolean for an interview stage and null for a review surface. */
function isSpineEntry(value: unknown): value is CatalogSpineEntry {
   return (
      isRecord(value) &&
      isString(value.position) &&
      isString(value.kind) &&
      SPINE_KINDS.includes(value.kind) &&
      (value.kind === "interview_stage" ? typeof value.withheld === "boolean" : value.withheld === null)
   );
}

function isOutlineEntry(value: unknown): value is CatalogOutlineEntry {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isString(value.type) &&
      ITEM_TYPES.includes(value.type) &&
      isString(value.slug) &&
      isString(value.title) &&
      (value.summary === undefined || isString(value.summary)) &&
      (value.access === "free" || value.access === "premium") &&
      typeof value.primary === "boolean"
   );
}

function isModule(value: unknown): value is CatalogModule {
   return (
      isRecord(value) &&
      isString(value.key) &&
      isString(value.title) &&
      typeof value.position === "number" &&
      Array.isArray(value.items) &&
      value.items.every(isOutlineEntry)
   );
}

function isTrack(value: unknown): value is CatalogTrack {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isString(value.slug) &&
      isString(value.title) &&
      isString(value.summary) &&
      Array.isArray(value.modules) &&
      value.modules.every(isModule)
   );
}

function isTrackSummary(value: unknown): value is CatalogTrackSummary {
   return isRecord(value) && isString(value.id) && isString(value.slug) && isString(value.title) && isString(value.summary);
}

function isTrackList(value: unknown): value is CatalogTrackList {
   return isRecord(value) && Array.isArray(value.tracks) && value.tracks.every(isTrackSummary);
}

function isItemPage(value: unknown): value is CatalogItemPage {
   return (
      isRecord(value) &&
      Array.isArray(value.items) &&
      value.items.every(isMeta) &&
      (value.next_cursor === null || isString(value.next_cursor))
   );
}

function isPlacement(value: unknown): value is CatalogPlacement {
   return (
      isRecord(value) &&
      isString(value.track) &&
      isString(value.module) &&
      typeof value.position === "number" &&
      typeof value.primary === "boolean"
   );
}

function isRelated(value: unknown): value is CatalogRelated {
   return (
      isRecord(value) &&
      isString(value.id) &&
      isRecord(value.relations) &&
      !Array.isArray(value.relations) &&
      Object.values(value.relations).every((items) => Array.isArray(items) && items.every(isMeta)) &&
      Array.isArray(value.placements) &&
      value.placements.every(isPlacement) &&
      (value.tracks === undefined || (Array.isArray(value.tracks) && value.tracks.every(isTrack)))
   );
}

/** X-3 entries carry only the four approved fields; a wrong shape anywhere refuses the item rather than guessing. */
function isLockedParts(value: unknown): value is CatalogLockedParts {
   return (
      isRecord(value) &&
      (typeof value.spine_position === "string" || value.spine_position === null) &&
      typeof value.section_count === "number" &&
      Number.isInteger(value.section_count) &&
      value.section_count >= 1 &&
      typeof value.approx_words === "number" &&
      Number.isInteger(value.approx_words) &&
      value.approx_words >= 100 &&
      Array.isArray(value.section_titles) &&
      value.section_titles.length === value.section_count &&
      value.section_titles.every((title) => typeof title === "string" || title === null)
   );
}

function isItem(value: unknown): value is CatalogItem {
   if (!isMeta(value)) return false;
   const item = value as unknown as Record<string, unknown>;
   return (
      (item.body === null || isBody(item.body)) &&
      Array.isArray(item.headings) &&
      item.headings.every(isHeading) &&
      Array.isArray(item.sections) &&
      item.sections.every(isSection) &&
      typeof item.sections_withheld === "boolean" &&
      (item.spine === undefined || item.spine === null || (Array.isArray(item.spine) && item.spine.every(isSpineEntry))) &&
      (item.related === undefined || isRelated(item.related)) &&
      (item.locked_parts === undefined || (Array.isArray(item.locked_parts) && item.locked_parts.every(isLockedParts)))
   );
}


/**
 * The read budget, enforced by racing the read rather than aborting it: an abort signal on the fetch
 * itself disables the render-level deduplication that keeps a page's repeated need for the same read to
 * one server request. The read the race abandons is never cancelled — it finishes in the background and
 * fills the same cache it always did, exactly as a read abandoned at the render deadline does.
 */
function timed<T>(work: Promise<T>, deadlineAt: number): Promise<T> {
   // Observe the work's failure even when the budget is spent before the race starts: the read finishes
   // in the background by design, and its rejection must never go unhandled.
   work.catch(() => {});
   const ms = deadlineAt - Date.now();
   if (ms <= 0) return Promise.reject(new Error("the read's budget was already spent"));
   return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("the read exceeded its budget")), ms);
      work.then(
         (value) => {
            clearTimeout(timer);
            resolve(value);
         },
         (error) => {
            clearTimeout(timer);
            reject(error);
         }
      );
   });
}

/** The longest a page waits for a stored copy to be retired. */
const RETIRE_WAIT_MS = 4000;

/** A withdrawal must land but not hold the page: wait briefly, then keep the invocation open for the rest. */
async function retire(key: string): Promise<void> {
   const deleting = snapshotStore().delete(key);
   try {
      await timed(deleting, Date.now() + RETIRE_WAIT_MS);
   } catch {
      try {
         after(() => deleting);
      } catch {
         // outside a request the delete still runs to its end
      }
   }
}

async function request<T>(
   path: string,
   isValid: (body: unknown) => body is T,
   withSession: boolean
): Promise<CatalogResult<T>> {
   const base = apiUrl();
   if (!base) {
      console.error("catalog: API_URL is not set");
      return unavailable("transport");
   }

   const delivery = previewDelivery(base);
   if (!delivery) {
      console.error("catalog: the preview credential cannot be sent safely; no request was made");
      return unavailable("transport");
   }

   const timer = timeRead(path);
   const token = withSession ? await getAccessToken() : null;
   timer.session();
   const key = snapshotKey(base, path);
   const itemRead = copyableItemPath(path);
   // A copyable read never uses the framework cache: the snapshot store is its cache (amendment 2026-12-30), and a
   // cache hit is by age, not the backend's current answer — a copy written or renewed from one was never verified.
   // Worse, the framework cache writes behind: an entry can land after the purge's expiry fired, and a hit on it
   // would traverse the success path and rewrite the copy the purge just invalidated. No cache, no hit, no chain.
   const noStore = withSession || Boolean(token) || !delivery.shareable || copyablePublicPath(path) || itemRead;
   // The snapshot this read may fall back to: only the whitelisted signed-out public paths, never a read that
   // carried a learner credential. Preview deployments take part — the snapshot is server-side, inside the same
   // privacy boundary the server already holds.
   const eligible = (copyablePublicPath(path) || itemRead) && !token;
   const fallback = async (): Promise<{ status: "ok"; data: T } | null> => {
      if (!eligible) return null;
      const held = await readLiveSnapshot(snapshotStore(), key);
      if (!held || Date.now() - held.storedAt > SNAPSHOT_SERVE_ON_FAILURE_MS) return null;
      return isValid(held.body) ? { status: "ok", data: held.body } : null;
   };

   // Serve-first (amendment 2026-12-30 §3): a verified copy of this read renders now, and the fresh read runs
   // behind it — never before it, never instead of it. The refresh is the ordinary read pipeline unchanged,
   // so its outcome carries the contract exactly: a success rewrites the copy, an authoritative negative
   // deletes it, a scan rejection retires it, and an unreachable backend changes nothing the visitor saw.
   // The result is discarded; the refresh exists for the copy, not for this visitor. It fires only because
   // a visitor arrived — a by-product of real traffic, never a wake probe.
   const performFreshRead = async (bypassCache = false): Promise<CatalogResult<T>> => {
   const writeGeneration = snapshotPurgeGeneration();
   // The moment this read began: the copy it may write answers only what the backend answered after this
   // instant, and a purge after it invalidates exactly that — the entry carries the start so no write,
   // however late it lands, recreates what a purge invalidated (the sibling race the generation alone
   // cannot close on a network binding).
   const readStartedAt = Date.now();
   let response: Response | null = null;
   let status = 0;
   const deadlineAt = Date.now() + CATALOG_READ_TIMEOUT_MS;
   try {
      try {
         response = await timed(
            fetch(`${base}${path}`, {
               headers: { ...delivery.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
               // Signed-in, preview, session-path (item body, /related) and copyable reads are never cached:
               // a cached 200 would outlive a later 401/404/410 (F-1), and a copyable path's cache is the
               // snapshot store. Only the reads copies never cover — metadata lanes, filtered lists — keep 60 s.
               // The refresh behind a serve bypasses the edge cache always: it exists to learn the backend's
               // answer now — a withdrawal, a newly withheld section, a republished body — and a cache hit is
               // not that answer. Only then do negatives propagate in the one round trip the amendment rules.
               ...(noStore || bypassCache ? { cache: "no-store" as const } : { next: { revalidate: REVALIDATE_SECONDS, tags: [CATALOG_CACHE_TAG] } }),
            }),
            deadlineAt
         );
      } catch (error) {
         // A timeout lands here as a rejection like any other transport failure: the page renders its shell
         // with a retry message, and where a last good public copy of this read exists it is served instead.
         const held = await fallback();
         if (held) return held;
         console.error(`catalog: request to ${path} failed:`, error);
         return unavailable("transport");
      } finally {
         timer.headers(response, noStore ? "ns" : "rv");
      }

      status = response.status;
      // The access statuses are authoritative — and they retire the stored copy, so a withdrawn item or a
      // lapsed entitlement never comes back through the fallback on a later failure.
      if (response.status === 401) {
         expireShareableCatalogCache();
         await retire(key);
         return { status: "unauthenticated" };
      }
      if (response.status === 402) {
         expireShareableCatalogCache();
         await retire(key);
         return { status: "unentitled" };
      }
      if (response.status === 404) {
         expireShareableCatalogCache();
         await retire(key);
         return { status: "notFound" };
      }
      if (response.status === 410) {
         expireShareableCatalogCache();
         await retire(key);
         return { status: "retired" };
      }
      if (response.status === 403) {
         // A refusal is authoritative in the same way — and it is deployment-wide, not this entry's: the API
         // platform denies this server the catalog itself — on a preview the boundary answers exactly this when
         // the credential is missing, wrong or no longer valid — so every stored copy stands on a credential
         // that does not work, not only this one. The whole store is purged, or each entry would serve once
         // against the rotation that was meant to end them all; a spurious refusal costs re-reads, never more.
         expireShareableCatalogCache();
         await purgeSnapshotStore();
         console.error(`catalog: ${path} returned 403`);
         return unavailable("upstream");
      }
      if (!response.ok) {
         // A waking backend often answers through its platform's error pages before it can serve; the last good
         // public copy is a better answer than none. The access statuses above are authoritative and never papered over.
         const held = await fallback();
         if (held) return held;
         console.error(`catalog: ${path} returned ${response.status}`);
         return unavailable("upstream");
      }

      let body: unknown;
      try {
         body = await timed(response.json(), deadlineAt);
      } catch (error) {
         // A stalled body fails here exactly like a stalled connection above — aborts included — and the last
         // good copy answers it the same way. Only the absence of a copy earns "malformed".
         const held = await fallback();
         if (held) return held;
         console.error(`catalog: the body of ${path} could not be read:`, error);
         return unavailable("malformed");
      }
      if (!isValid(body)) {
         const held = await fallback();
         if (held) return held;
         console.error(`catalog: ${path} returned an unexpected shape`);
         return unavailable("malformed");
      }
      const clean = itemRead ? passesItemSnapshotScan(body) : passesSnapshotScan(body);
      if (eligible && clean) {
         // The write is opportunistic persistence, never part of the answer: the answer is already decided
         // here, and a store that is slow or retrying must not hold the catalog response back with it. The
         // write never rejects (the binding degrades internally), so the unawaited promise is safe; a copy
         // lost to a frozen instance is rewritten by the next successful read either way.
         // …but only when no purge landed while the read was in flight: a purge invalidates exactly what this
         // answer was written from, and a write that arrives after it would resurrect the invalidated copy.
         if (snapshotPurgeGeneration() === writeGeneration) {
            const writing = snapshotStore().write(key, { body, storedAt: Date.now(), verifiedAt: readStartedAt });
            if (bypassCache) {
               // The refresh behind a serve answers to nobody — there the write is awaited, so the invocation
               // the platform holds open lasts until the copy really persists, not just until the read resolves.
               await writing;
            } else {
               // The foreground answer is already decided, so the write never holds the catalog response back —
               // but it is the copyable read's only persistence now, and a fire-and-forget promise races the
               // freeze a serverless host applies once the response ends. The write is therefore registered
               // with the response's own after() work, exactly like the cache expiry: the answer still flies,
               // and the invocation the platform holds open lasts until the copy really lands. Outside a
               // request there is no freeze to race, and the write runs best-effort as before.
               try {
                  after(async () => {
                     await writing;
                  });
               } catch {
                  void writing;
               }
            }
         }
      } else if (eligible) {
         // A scan rejection on a successful answer means the public shape changed — sections are withheld now
         // that were not before, or the answer is no longer verifiable as every visitor's. The copy written
         // under the old shape is exactly what the scan exists to keep out, so the rejection retires it like
         // a withdrawal: what the API no longer serves signed-out, the store must not either.
         expireShareableCatalogCache();
         await retire(key);
      }
      return { status: "ok", data: body };
   } finally {
      timer.end(status);
   }
   };

   if (eligible) {
      const held = await readLiveSnapshot(snapshotStore(), key);
      if (held && Date.now() - held.storedAt <= SNAPSHOT_SERVE_ON_FAILURE_MS && isValid(held.body)) {
         const refresh = performFreshRead(true).catch(() => unavailable("transport"));
         try {
            after(async () => {
               // The platform holds the invocation open for the refresh; what it resolves to never matters here.
               await refresh;
            });
         } catch {
            // `after` is unavailable outside a request; the refresh still runs best-effort.
         }
         return { status: "ok", data: held.body };
      }
   }
   return performFreshRead();
}

function itemPath(type: CatalogItemType, slug: string): string {
   return `/catalog/items/${encodeURIComponent(type)}/${encodeURIComponent(slug)}`;
}

/**
 * An item with the body or sections this caller may read; the API decides, never this client.
 * `includeRelated` asks a newer backend for the authorized item and `/related` payload in one round trip;
 * an older backend answers 404 for that additive path and this client falls back to the ordinary item read.
 */
export async function getCatalogItem(
   type: CatalogItemType,
   slug: string,
   options: { includeRelated?: boolean } = {}
): Promise<CatalogResult<CatalogItem>> {
   if (!options.includeRelated) return request(itemPath(type, slug), isItem, true);
   const bundled = await request(`${itemPath(type, slug)}/page`, isItem, true);
   return bundled.status === "notFound" ? request(itemPath(type, slug), isItem, true) : bundled;
}

/** Public metadata only: safe to show a signed-out or unentitled reader as a teaser. */
export function getCatalogItemMeta(
   type: CatalogItemType,
   slug: string
): Promise<CatalogResult<CatalogMeta>> {
   return request(`${itemPath(type, slug)}/meta`, isMeta, false);
}

/**
 * An item's related items and Track placements, as public metadata. A premium item's graph needs
 * entitlement, so the session is sent; the API answers 401/402 rather than this client deciding.
 */
export function getCatalogRelated(
   type: CatalogItemType,
   slug: string
): Promise<CatalogResult<CatalogRelated>> {
   return request(`${itemPath(type, slug)}/related`, isRelated, true);
}

/** A published Track and its outline. Tracks are never gated, so no session is sent and the response is shareable. */
export function getCatalogTrack(slug: string): Promise<CatalogResult<CatalogTrack>> {
   return request(`/catalog/tracks/${encodeURIComponent(slug)}`, isTrack, false);
}

/** Every published Track by id, as identity and summary only. Public metadata: no session is sent. */
export function listCatalogTracks(): Promise<CatalogResult<CatalogTrackList>> {
   return request("/catalog/tracks", isTrackList, false);
}

// Exactly the query parameters the API accepts: it answers any other with 422.
const LIST_PARAMS = ["type", "tag", "difficulty", "level", "access", "track", "module", "limit", "cursor"] as const;

function itemListQuery(params: CatalogItemListParams): string {
   const pairs = LIST_PARAMS.flatMap((name) => {
      const value = params[name];
      return value === undefined || value === "" ? [] : [`${name}=${encodeURIComponent(String(value))}`];
   });
   return pairs.length ? `?${pairs.join("&")}` : "";
}

/**
 * One page of published item metadata, in the API's id order, narrowed by an AND of the given filters.
 * The cursor is opaque: pass back the previous page's `next_cursor`. Public: no session is sent.
 */
export function listCatalogItems(params: CatalogItemListParams = {}): Promise<CatalogResult<CatalogItemPage>> {
   return request(`/catalog/items${itemListQuery(params)}`, isItemPage, false);
}
