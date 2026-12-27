import "server-only";


import { timeRead } from "@/lib/perf/hotpath";
import { createClient } from "@/lib/supabase/server";
import { previewDelivery } from "./preview";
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

/**
 * The server-side read budget (N8). A free-tier API sleeps and takes tens of seconds to wake; a host kills the
 * invocation at its own limit and serves its bare error page instead of the product. The budget is far below any
 * such limit and far above a warm read, so a sleeping backend costs the visitor one shell with a retry message —
 * never the host's page — and the retry machinery wakes it in the background.
 */
export const CATALOG_READ_TIMEOUT_MS = 5000;

/**
 * The last good public copy of a shareable read, in this instance's memory (N8): when a fresh read fails or
 * times out, a copy the cache already holds is served rather than nothing. Session-carrying reads are never
 * stored here — exactly the reads the edge cache may keep, no others. Serverless instances are ephemeral, so this
 * is a resilience for a warm instance, never a correctness dependency.
 *
 * Three bounds keep the store honest. Only the reads every visitor shares are kept — the Track list, each Track
 * outline and the unfiltered first page of items — never a filtered or cursor path, so a crafted URL cannot grow
 * the map. Copies expire after an hour: a warm instance must not serve last week's outline. And a copy is deleted
 * the moment the API gives an authoritative answer about access or existence (401, 402, 404, 410): a withdrawn
 * item never comes back through this door.
 */
const LAST_GOOD_TTL_MS = 3_600_000;
const LAST_GOOD_MAX_ENTRIES = 64;

type LastGoodCopy = { body: unknown; storedAt: number };
const lastGoodPublicCopy = new Map<string, LastGoodCopy>();

/** Test seam. */
export function forgetLastGoodPublicCopies(): void {
   lastGoodPublicCopy.clear();
}

const LIST_FILTER_KEYS = ["type", "tag", "difficulty", "level", "access", "track", "module", "cursor"];

/** Only the reads shared by every visitor may be copied: the Track list, a Track outline, the unfiltered first page. */
function copyablePublicPath(path: string): boolean {
   if (path === "/catalog/tracks") return true;
   if (/^\/catalog\/tracks\/[^/?]+$/.test(path)) return true;
   if (!/^\/catalog\/items(?:\?|$)/.test(path)) return false;
   const query = path.includes("?") ? path.slice(path.indexOf("?") + 1) : "";
   return !query.split("&").some((pair) => LIST_FILTER_KEYS.includes(pair.split("=")[0]));
}

function heldFreshCopy(path: string): unknown {
   const held = lastGoodPublicCopy.get(path);
   if (!held) return undefined;
   if (Date.now() - held.storedAt > LAST_GOOD_TTL_MS) {
      lastGoodPublicCopy.delete(path);
      return undefined;
   }
   return held.body;
}

function storeCopy(path: string, body: unknown): void {
   if (!copyablePublicPath(path)) return;
   if (!lastGoodPublicCopy.has(path) && lastGoodPublicCopy.size >= LAST_GOOD_MAX_ENTRIES) {
      const oldest = lastGoodPublicCopy.keys().next().value;
      if (oldest !== undefined) lastGoodPublicCopy.delete(oldest);
   }
   lastGoodPublicCopy.set(path, { body, storedAt: Date.now() });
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
   const noStore = withSession || Boolean(token) || !delivery.shareable;
   // The copy this read may fall back to: never for a session-carrying read, only the shared public paths.
   const fallback = (): { status: "ok"; data: T } | null => {
      if (noStore) return null;
      const held = heldFreshCopy(path);
      return held !== undefined && isValid(held) ? { status: "ok", data: held } : null;
   };
   let response: Response | null = null;
   let status = 0;
   const deadlineAt = Date.now() + CATALOG_READ_TIMEOUT_MS;
   try {
      try {
         response = await timed(
            fetch(`${base}${path}`, {
               headers: { ...delivery.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
               // Signed-in, preview and session-path (item body, /related) reads are never cached: a cached
               // 200 would outlive a later 401/404/410 (F-1). Only public metadata and lists keep the 60 s cache.
               ...(noStore ? { cache: "no-store" as const } : { next: { revalidate: REVALIDATE_SECONDS } }),
            }),
            deadlineAt
         );
      } catch (error) {
         // A timeout lands here as a rejection like any other transport failure: the page renders its shell
         // with a retry message, and where a last good public copy of this read exists it is served instead.
         const held = fallback();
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
         lastGoodPublicCopy.delete(path);
         return { status: "unauthenticated" };
      }
      if (response.status === 402) {
         lastGoodPublicCopy.delete(path);
         return { status: "unentitled" };
      }
      if (response.status === 404) {
         lastGoodPublicCopy.delete(path);
         return { status: "notFound" };
      }
      if (response.status === 410) {
         lastGoodPublicCopy.delete(path);
         return { status: "retired" };
      }
      if (!response.ok) {
         // A waking backend often answers through its platform's error pages before it can serve; the last good
         // public copy is a better answer than none. The access statuses above are authoritative and never papered over.
         const held = fallback();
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
         const held = fallback();
         if (held) return held;
         console.error(`catalog: the body of ${path} could not be read:`, error);
         return unavailable("malformed");
      }
      if (!isValid(body)) {
         const held = fallback();
         if (held) return held;
         console.error(`catalog: ${path} returned an unexpected shape`);
         return unavailable("malformed");
      }
      if (!noStore) storeCopy(path, body);
      return { status: "ok", data: body };
   } finally {
      timer.end(status);
   }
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
