// Test-only stand-in for the backend catalog/content API and Supabase's user endpoint, serving fixture.json.
// Access decisions mirror backend `app/routers/catalog.py`: the API decides, the frontend only renders.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";

const fixture = JSON.parse(readFileSync(new URL("./fixture.json", import.meta.url), "utf8"));
const [apiPort, authPort] = process.argv.slice(2).map(Number);
const HOST = "127.0.0.1";
// Set: a preview API (backend D9), answering /catalog only to the holder of this secret. Unset: production.
const previewToken = process.env.FAKE_API_PREVIEW_TOKEN;
// Set: comma-separated extra credentials the preview API accepts for the same catalog, so one spec can own its log slice.
const extraPreviewTokens = new Set((process.env.FAKE_API_EXTRA_PREVIEW_TOKENS ?? "").split(",").filter(Boolean));
// Set: a second credential the preview API accepts, for a catalog with nothing published (empty states).
const emptyToken = process.env.FAKE_API_EMPTY_TOKEN;
// Set: the homepage's free-chapter Lesson (`anatomy-of-a-model-request`) exists with this access, "free" or "premium". Unset: unknown (404).
const freeChapterAccess = process.env.FAKE_API_FREE_CHAPTER;
// "off": the relation answer omits embedded Track outlines, as the contract permits an older backend to do.
const embedRelatedTracks = process.env.FAKE_API_RELATED_TRACKS !== "off";
// Unplaced, so the reader shows it without a Track; its meta is what the homepage reads.
const FREE_CHAPTER = freeChapterAccess && {
   id: "lesson.anatomy-of-a-model-request",
   type: "lesson",
   slug: "anatomy-of-a-model-request",
   title: "Anatomy of a Model Request",
   summary: "Home free-chapter marker.",
   tags: [],
   difficulty: null,
   level: null,
   access: freeChapterAccess,
   body: "## Anatomy heading\n\nFree chapter body marker.\n",
   headings: [{ id: "anatomy-heading", level: 2, text: "Anatomy heading" }],
};
const PRIVATE = "private, no-store";
/** Every /catalog request, with its query string and the preview credential it presented, served or refused. */
const catalogLog = [];
/**
 * Test control, not a catalog route: `PUT /__fault?path=…&delayMs=…&status=…` slows or fails that /catalog path, or /content/health, (a path ending
 * in `*` matches every path it begins) until `DELETE /__fault?path=…`, or `DELETE /__fault` for every fault.
 */
const faults = new Map();
const heldHealth = new Set();
const faultFor = (path) => faults.get(path) ?? [...faults.values()].find((f) => f.path.endsWith("*") && path.startsWith(f.path.slice(0, -1))) ?? null;

const items = new Map(fixture.items.map((item) => [item.id, item]));
const tracks = new Map(fixture.tracks.map((track) => [track.slug, track]));
const courses = new Map(fixture.legacy.courses.map((course) => [course.slug, course]));

function send(res, status, body, headers = {}) {
   res.writeHead(status, { "content-type": "application/json", ...headers });
   res.end(JSON.stringify(body));
}

/** The fixture identity for a bearer token; an unknown token is no user, as in backend `get_optional_user`. */
function identityOf(req) {
   const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1];
   return Object.values(fixture.identities).find((identity) => identity.token === token) ?? null;
}

function meta({ id, type, slug, title, summary, tags, category, difficulty, level, access }) {
   return { id, type, slug, title, summary, tags, category: category ?? null, difficulty, level, access };
}

/** 401/402 for a premium item, else the premium section ids to withhold (backend `_authorize`). */
function authorize(item, identity, sections = item.sections ?? []) {
   const premium = new Set(sections.filter((section) => section.access === "premium").map((section) => section.id));
   const entitled = identity?.entitled === true;
   if (item.access === "premium" && !entitled) return { status: identity ? 402 : 401 };
   return { withheld: entitled ? new Set() : premium };
}

/**
 * P4 fields (spec §15.1), served from fixture values and never from a type map (S-SPN-16). Only an item whose
 * fixture carries a `spine` is a P4 Problem; any other is served as a backend that predates P4 would.
 * A link whose target is withheld names nothing: `target: null, withheld: true` (S-API-4).
 * A released section keeps its own `spine_position`, so a hint over a withheld target stays placed (X-1).
 */
function p4Fields(section, withheld) {
   const target = section.link ?? null;
   const link = target === null ? null : withheld.has(target) ? { target: null, withheld: true } : { target, withheld: false };
   return { spine_position: section.spine_position ?? null, link, dimension: section.dimension ?? null };
}

/**
 * An interview stage is listed whenever the document has a section there, flagged when any section positioned
 * there is withheld (X-2). A review surface is listed only with a released section and is never flagged.
 */
function spineOut(item, withheld) {
   return item.spine.flatMap(({ position, kind }) => {
      const here = item.sections.filter((section) => section.spine_position === position);
      if (kind === "review_surface") {
         return here.some((section) => !withheld.has(section.id)) ? [{ position, kind, withheld: null }] : [];
      }
      return [{ position, kind, withheld: here.some((section) => withheld.has(section.id)) }];
   });
}

/**
 * The X-3 locked-part disclosure (reading-depth amendment §2.2), computed for the caller exactly as the contract
 * backend does: one entry per spine position with withheld sections, in spine order, carrying only presence, the
 * authored titles (null where a section has none) and the approximate size — never text, types or exact counts.
 * A fixture item without a spine is a pre-P4 backend and discloses nothing, exactly as an older backend would.
 */
function lockedPartsOut(item, sections, withheld) {
   if (withheld.size === 0) return {};
   // A Problem served without a spine simulates a backend that predates P4 — and that backend predates X-3 too,
   // so it discloses nothing. Knowledge has no spine by nature and discloses at the null position.
   if (item.type === "problem" && !Array.isArray(item.spine)) return {};
   const positions = [];
   for (const section of sections) {
      if (!withheld.has(section.id)) continue;
      const position = section.spine_position ?? null;
      if (!positions.includes(position)) positions.push(position);
   }
   if (positions.length === 0) return {};
   const words = (text) => {
      const stripped = String(text ?? "").replace(/```[\s\S]*?```/g, " ");
      const count = (stripped.match(/[\p{L}\p{N}]+/gu) ?? []).length;
      return Math.max(100, Math.round(count / 100) * 100);
   };
   const entries = positions.map((position) => {
      const here = sections.filter((section) => (section.spine_position ?? null) === position && withheld.has(section.id));
      return {
         spine_position: position,
         section_count: here.length,
         approx_words: words(here.map((section) => section.text).join(" ")),
         section_titles: here.map((section) => section.title ?? null),
      };
   });
   return { locked_parts: entries };
}

function itemOut(item, withheld, identity) {
   const sections = item.sections ?? [];
   const p4 = Array.isArray(item.spine);
   return {
      ...meta(item),
      body: item.body ? { format: "markdown@1", text: item.body } : null,
      headings: item.headings ?? [],
      sections: sections
         .filter((section) => !withheld.has(section.id))
         .map((section) => ({
            id: section.id,
            type: section.type,
            title: section.title,
            ...(p4 ? p4Fields(section, withheld) : {}),
            body: { format: "markdown@1", text: section.text },
         })),
      sections_withheld: sections.some((section) => withheld.has(section.id)),
      ...lockedPartsOut(item, sections, withheld),
      ...(p4 ? { spine: spineOut(item, withheld) } : {}),
      ...(item.architecture_interaction ? { educational_interactions: [interactionOut(item.architecture_interaction, identity)] } : {}),
   };
}

/**
 * The served interaction shape of contract v0: the authored envelope's payload fields at the top level, and the
 * access values resolved into `capabilities` booleans for this caller — exactly what the frontend's defensive
 * narrowing reads. Provisional fixture path, clearly synthetic content only.
 */
function interactionOut(authored, identity) {
   // concept_flow (contract v0 §6.1/§15): no access resolution, no capabilities object — access is all-or-nothing
   // by whether the owning body is served at all, and feature availability is the presence of the data blocks.
   if (authored.kind === "concept_flow") {
      return {
         schema: authored.schema,
         kind: authored.kind,
         kind_version: authored.kind_version,
         interaction_id: authored.interaction_id,
         title: authored.payload.title,
         summary: authored.payload.summary,
         owning_section_id: authored.payload.owning_section_id,
         fallback: authored.payload.fallback,
         ...(authored.payload.scene ? { scene: authored.payload.scene } : {}),
         ...(authored.payload.scenarios ? { scenarios: authored.payload.scenarios } : {}),
         ...(authored.payload.text_equivalent ? { text_equivalent: authored.payload.text_equivalent } : {}),
         ...(authored.payload.parameters ? { parameters: authored.payload.parameters } : {}),
         ...(authored.payload.parameter_outcomes ? { parameter_outcomes: authored.payload.parameter_outcomes } : {}),
         ...(authored.payload.component_inspector ? { component_inspector: authored.payload.component_inspector } : {}),
         ...(authored.payload.comparisons ? { comparisons: authored.payload.comparisons } : {}),
      };
   }
   const entitled = identity?.entitled === true;
   const capabilities = Object.fromEntries(Object.entries(authored.access ?? {}).map(([key, access]) => [key, access === "free" || (access === "premium" && entitled)]));
   return {
      schema: authored.schema,
      kind: authored.kind,
      kind_version: authored.kind_version,
      interaction_id: authored.interaction_id,
      title: authored.payload.title,
      summary: authored.payload.summary,
      capabilities,
      ...(authored.payload.scene ? { scene: authored.payload.scene } : {}),
      ...(authored.payload.requirement_map ? { requirement_map: authored.payload.requirement_map } : {}),
      ...(authored.payload.section_focus ? { section_focus: authored.payload.section_focus } : {}),
      // Disallowed capability blocks are omitted server-side rather than hidden client-side (contract v0 §17
      // filtering map): walkthrough omits normal flows, what_if omits parameters/outcomes/failure drills.
      ...(capabilities.walkthrough && authored.payload.scenarios ? { scenarios: authored.payload.scenarios.filter((scenario) => scenario.kind !== "failure_drill" || capabilities.what_if) } : {}),
      ...(capabilities.walkthrough && authored.payload.text_equivalent ? { text_equivalent: authored.payload.text_equivalent } : {}),
      ...(capabilities.what_if && authored.payload.parameters ? { parameters: authored.payload.parameters } : {}),
      ...(capabilities.what_if && authored.payload.parameter_outcomes ? { parameter_outcomes: authored.payload.parameter_outcomes } : {}),
      ...(capabilities.decision_pins && authored.payload.decisions ? { decisions: authored.payload.decisions } : {}),
      ...(capabilities.component_inspector && authored.payload.component_inspector ? { component_inspector: authored.payload.component_inspector } : {}),
      ...(capabilities.comparisons && authored.payload.comparisons ? { comparisons: authored.payload.comparisons } : {}),
   };
}

function placements(item) {
   return fixture.tracks.flatMap((track) =>
      track.modules.flatMap((module) => {
         const index = module.items.indexOf(item.id);
         if (index === -1) return [];
         return [{ track: track.slug, module: module.key, position: index + 1, primary: item.home === track.slug }];
      })
   );
}

function trackOut(track) {
   const { id, slug, title, summary } = track;
   const modules = track.modules.map((module, index) => ({
      key: module.key,
      title: module.title,
      position: index + 1,
      items: module.items.map((itemId) => {
         const item = items.get(itemId);
         const primary = item.home === track.slug;
         return { id: item.id, type: item.type, slug: item.slug, title: item.title, summary: item.summary, access: item.access, primary };
      }),
   }));
   return { id, slug, title, summary, modules };
}

function relatedOut(item) {
   const relations = Object.fromEntries(
      Object.entries(item.relations ?? {}).map(([name, ids]) => [name, ids.map((id) => meta(items.get(id)))])
   );
   const placed = placements(item);
   return {
      id: item.id,
      relations,
      placements: placed,
      ...(embedRelatedTracks ? { tracks: [...new Set(placed.map((placement) => placement.track))].map((slug) => trackOut(tracks.get(slug))) } : {}),
   };
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ITEM_ID = /^(?:knowledge|lesson|problem)\.[a-z0-9]+(?:-[a-z0-9]+)*$/;
const LIST_PARAMS = new Set(["type", "category", "tag", "difficulty", "level", "access", "track", "module", "limit", "cursor"]);
const ENUMS = {
   type: ["track", "knowledge", "lesson", "problem"],
   difficulty: ["easy", "medium", "hard"],
   level: ["foundational", "intermediate", "advanced"],
   access: ["free", "premium"],
};
// Backend vocab: a category belongs to exactly one type; Lesson and Track have none (P1 §6.1, §6.4).
const CATEGORIES = {
   knowledge: ["concept", "term", "technology", "research", "pattern", "quick_reference"],
   problem: ["system_design", "ml_system_design"],
};
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 100;
const byId = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** Backend `GET /catalog/tracks`: published Tracks by id, identity and summary only, never paginated. */
function listTracks(res) {
   const listed = [...tracks.values()].sort(byId).map(({ id, slug, title, summary }) => ({ id, slug, title, summary }));
   return send(res, 200, { tracks: listed });
}

/**
 * Backend `GET /catalog/items`: parameter validation (422), then the handler's checks, then an AND of the
 * filters ordered by id with a keyset cursor. The cursor is the last item's id, as the backend issues it.
 */
function listItems(res, query) {
   const invalid = (detail) => send(res, 422, { detail });
   for (const [name, allowed] of Object.entries(ENUMS)) {
      if (query.has(name) && !allowed.includes(query.get(name))) return invalid(`Invalid ${name}`);
   }
   if (query.get("tag") === "") return invalid("Invalid tag");
   const category = query.get("category");
   if (category !== null) {
      if (!Object.values(CATEGORIES).some((values) => values.includes(category))) return invalid("Invalid category");
      const type = query.get("type");
      if (type !== null && !CATEGORIES[type]?.includes(category)) return invalid(`category ${category} is not defined for type ${type}`);
   }
   const limit = query.has("limit") ? Number(query.get("limit")) : DEFAULT_LIMIT;
   if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) return invalid("Invalid limit");
   const unsupported = [...new Set(query.keys())].filter((name) => !LIST_PARAMS.has(name)).sort();
   if (unsupported.length > 0) return invalid(`Unsupported query parameter: ${unsupported.join(", ")}`);

   const slug = query.get("track");
   const track = slug === null ? null : SLUG.test(slug) ? tracks.get(slug) : undefined;
   if (track === undefined) return send(res, 404, { detail: "Track not found" });
   if (query.get("type") === "track") return invalid("A Track is not an item");
   const moduleKey = query.get("module");
   if (moduleKey !== null && track === null) return invalid("module requires track");
   if (moduleKey !== null && !SLUG.test(moduleKey)) return invalid("Malformed module key");
   const cursor = query.get("cursor");
   if (cursor !== null && !ITEM_ID.test(cursor)) return invalid("Malformed cursor");

   const placed = track && new Set(track.modules.filter((m) => moduleKey === null || m.key === moduleKey).flatMap((m) => m.items));
   const matches = [...items.values()]
      .filter(
         (item) =>
            (!query.has("type") || item.type === query.get("type")) &&
            (category === null || item.category === category) &&
            (!query.has("access") || item.access === query.get("access")) &&
            (!query.has("difficulty") || item.difficulty === query.get("difficulty")) &&
            (!query.has("level") || item.level === query.get("level")) &&
            (!query.has("tag") || item.tags.includes(query.get("tag"))) &&
            (placed === null || placed.has(item.id)) &&
            (cursor === null || item.id > cursor)
      )
      .sort(byId);
   const page = matches.slice(0, limit);
   return send(res, 200, { items: page.map(meta), next_cursor: matches.length > limit ? page.at(-1).id : null });
}

function catalog(req, res, path, query) {
   if (path === "/catalog/tracks") return listTracks(res);
   if (path === "/catalog/items") return listItems(res, query);
   const track = /^\/catalog\/tracks\/([^/]+)$/.exec(path);
   if (track) {
      const found = tracks.get(decodeURIComponent(track[1]));
      return found ? send(res, 200, trackOut(found)) : send(res, 404, { detail: "Track not found" });
   }
   const match = /^\/catalog\/items\/([^/]+)\/([^/]+)(\/meta|\/related|\/page)?$/.exec(path);
   const id = match && `${decodeURIComponent(match[1])}.${decodeURIComponent(match[2])}`;
   const item = id && (FREE_CHAPTER?.id === id ? FREE_CHAPTER : items.get(id));
   if (!item) return send(res, 404, { detail: "Item not found" });

   if (match[3] === "/meta") return send(res, 200, meta(item));
   const identity = identityOf(req);
   if (match[3] === "/related") {
      const { status } = authorize(item, identity, []);
      if (status) return send(res, status, { detail: "Access denied" });
      return send(res, 200, relatedOut(item));
   }
   if (match[3] === "/page") {
      const { status, withheld } = authorize(item, identity);
      return status ? send(res, status, { detail: "Access denied" }) : send(res, 200, { ...itemOut(item, withheld, identity), related: relatedOut(item) });
   }
   const { status, withheld } = authorize(item, identity);
   return status ? send(res, status, { detail: "Access denied" }) : send(res, 200, itemOut(item, withheld, identity));
}

/** Backend `PreviewBoundary`: a preview API serves only its trusted server; production refuses any preview credential. */
function guardedCatalog(req, res, path, query) {
   const presented = req.headers["x-preview-token"] ?? null;
   catalogLog.push({ path, query: query.toString(), presented });
   if (previewToken === undefined) {
      return presented === null ? catalog(req, res, path, query) : send(res, 403, { detail: "Forbidden" });
   }
   res.setHeader("cache-control", PRIVATE);
   if (emptyToken !== undefined && presented === emptyToken) return emptyCatalog(res, path);
   return presented === previewToken || extraPreviewTokens.has(presented) ? catalog(req, res, path, query) : send(res, 403, { detail: "Forbidden" });
}

/** A catalog that is enabled and reachable but has published nothing: the lists are empty, every item is unknown. */
function emptyCatalog(res, path) {
   if (path === "/catalog/tracks") return send(res, 200, { tracks: [] });
   if (path === "/catalog/items") return send(res, 200, { items: [], next_cursor: null });
   return send(res, 404, { detail: "Not found" });
}

/** The legacy `/content` endpoints read by `/learn/*`. */
function content(req, res, path) {
   if (path === "/content/courses") {
      return send(
         res,
         200,
         fixture.legacy.courses.map(({ chapters, ...course }) => ({
            ...course,
            chapter_count: chapters.length,
            chapters: chapters.map(({ id, slug, title, section, order, is_premium, estimated_read_time }) => ({
               id,
               course_id: course.id,
               slug,
               title,
               section,
               order,
               is_premium,
               estimated_read_time,
            })),
         }))
      );
   }
   const match = /^\/content\/courses\/([^/]+)\/chapters\/([^/]+)$/.exec(path);
   const chapter = match && courses.get(match[1])?.chapters.find((candidate) => candidate.slug === match[2]);
   if (!chapter) return send(res, 404, { detail: "Chapter not found" });
   const identity = identityOf(req);
   if (chapter.is_premium && !identity?.entitled) return send(res, identity ? 402 : 401, { detail: "Access denied" });
   return send(res, 200, {
      chapter_id: chapter.id,
      title: chapter.title,
      body_markdown: chapter.body,
      body_blocks: [],
      updated_at: "2026-01-01T00:00:00Z",
   });
}

/** Every `/me/prep` request the browser made, as `METHOD path`. Its own log, so `/__catalog-log` stays catalog-only (decisions §2.2.4, A-3). */
const itemStateLog = [];
/** The `x-e2e-caller` each logged request carried (the test that sent it), or `untagged`; parallel to `itemStateLog`. */
const itemStateCallers = [];
/** `PUT /__item-state?user=<id>&continuity=off` mirrors `CONTINUITY_ENABLED` for that fixture user only, so parallel tests do not meet; `DELETE` turns it back on and, with `content=<id>`, drops that one row. */
const continuityOff = new Set();
const itemRows = new Map();
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, x-e2e-caller", "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
const CONTENT_ID = /^(lesson|problem)\.[a-z0-9]+(-[a-z0-9]+)*$/;
const respond = (res, status, body) => send(res, status, body, { ...CORS, "cache-control": PRIVATE });

/** Test double of api-contract §15.3, §15.4 and §15.9: version 0 for no row, 409 on a mismatch, a visit that never bumps the version. */
function itemStateApi(req, res, path, body) {
   const [head, contentId, tail] = path.slice("/me/prep/".length).split("/");
   itemStateLog.push(`${req.method} ${path}`);
   itemStateCallers.push(req.headers["x-e2e-caller"] ?? "untagged");
   // A browser call that skipped the tag (a page route that used `continue()`, say) would be missing from its test's log, so it is refused and the page fails loudly.
   if (req.headers.origin && !req.headers["x-e2e-caller"]) return respond(res, 400, { code: "untagged_browser_request" });
   const user = identityOf(req)?.user.id;
   if (head === "features" && req.method === "GET") return user ? respond(res, 200, { item_state_available: !continuityOff.has(user) }) : respond(res, 401, { code: "unauthenticated" });
   if (head !== "item-state" || (user && continuityOff.has(user))) return respond(res, 404, { code: "not_found" });
   if (!user) return respond(res, 401, { code: "unauthenticated" });
   // FE-3 §10.3 B1: the caller's completed rows. The fixtures hold far fewer than one page.
   if (contentId === "completed" && req.method === "GET" && !tail) {
      const items = [...itemRows].filter(([key, row]) => key.startsWith(`${user}|`) && row.completed_at).map(([, row]) => row);
      return respond(res, 200, { items, total: items.length, limit: 100, offset: 0 });
   }
   if (!CONTENT_ID.test(contentId ?? "")) return respond(res, 422, { code: "validation_error", fields: [{ field: "content_id", reason: "invalid_format" }] });
   const key = `${user}|${contentId}`;
   const row = itemRows.get(key);
   const none = { content_id: contentId, completed_at: null, last_visited_at: null, bookmarked_at: null, note: null, version: 0 };
   const now = new Date().toISOString();
   if (req.method === "GET" && !tail) return respond(res, 200, row ?? none);
   if (req.method === "POST" && tail === "visit") {
      const next = { ...(row ?? none), version: row?.version ?? 1, last_visited_at: now };
      return (itemRows.set(key, next), respond(res, 200, next));
   }
   if (req.method !== "PATCH" || tail) return respond(res, 404, { code: "not_found" });
   if (!Number.isInteger(body.version) || Object.keys(body).length < 2) return respond(res, 422, { code: "validation_error", fields: [{ field: "body", reason: "invalid_value" }] });
   if (body.version !== (row?.version ?? 0)) return respond(res, 409, { code: "version_conflict", current_version: row?.version ?? 0 });
   const next = { ...(row ?? none), version: body.version + 1 };
   if (typeof body.completed === "boolean") next.completed_at = body.completed ? (next.completed_at ?? now) : null;
   if (typeof body.bookmarked === "boolean") next.bookmarked_at = body.bookmarked ? (next.bookmarked_at ?? now) : null;
   if (body.note !== undefined) next.note = body.note;
   itemRows.set(key, next);
   return respond(res, 200, next);
}

/**
 * Test double of payment-spec §6.1, §9.1 and §9.2 for `/me/billing`. `PUT /__billing?checkout=<mode>&status=a,b,c&scope=<identity>&dispute=open|lost&cancellation_pending=true`
 * scripts one fixture identity, so parallel purchase/billing specs do not reset each other: checkout modes ok | disabled | entitled |
 * subscription | unavailable | slow | badurl | loopback | malformed; `status` is the state sequence the confirm call and each status
 * read take in turn (the last repeats). It grants nothing: Premium is only what a status says.
 */
const newBillingScope = () => ({ checkout: "ok", states: ["none"], plan: "annual", dispute: null, cancellationPending: false, renews: null, reads: 0, log: [] });
const billingScopes = new Map();
const billingKey = (identity) => identity?.user.id ?? "anonymous";
function billingScope(identity) {
   const key = billingKey(identity);
   if (!billingScopes.has(key)) billingScopes.set(key, newBillingScope());
   return billingScopes.get(key);
}
function billingControlKey(query) {
   const scope = query.get("scope");
   return fixture.identities[scope]?.user.id ?? scope ?? "shared";
}
const SESSION = /^cs_(test|live)_[A-Za-z0-9]+$/;
function billingBody(state, billing) {
   const premium = ["active", "canceling", "past_due"].includes(state);
   return { premium, source: state === "none" ? "none" : "stripe", plan: premium ? billing.plan : null, state, active_until: premium && billing.plan !== "lifetime" ? (state === "past_due" ? "2026-11-10T09:30:00Z" : "2027-11-10T09:30:00Z") : null, grace_until: state === "past_due" ? "2027-11-17T09:30:00Z" : null, renews: billing.renews ?? (state === "active" && billing.plan === "annual"), dispute: billing.dispute, cancellation_pending: billing.cancellationPending, purchase_enabled: true };
}
function billingApi(req, res, path, body) {
   const identity = identityOf(req);
   const billing = billingScope(identity);
   billing.log.push(`${req.method} ${path}${path === "/me/billing/checkout" ? ` ${JSON.stringify(body)}` : ""}`);
   if (!identity) return respond(res, 401, { detail: "Not authenticated", code: "unauthenticated" });
   const nextStatus = () => billingBody(billing.states[Math.min(billing.reads++, billing.states.length - 1)], billing);
   if (req.method === "GET" && path === "/me/billing/status") return respond(res, 200, nextStatus());
   if (req.method === "POST" && path === "/me/billing/portal") {
      if (Object.keys(body).length !== 0) return respond(res, 422, { detail: "Invalid", code: "validation_error" });
      if (billing.checkout === "unavailable") return respond(res, 503, { detail: "Unavailable", code: "billing_unavailable" });
      const portalUrl = billing.checkout === "badurl" ? "https://evil.example/session" : "https://billing.stripe.com/session/bps_test_fake";
      return respond(res, 200, { portal_url: portalUrl });
   }
   if (req.method === "GET" && path === "/me/billing/export") {
      return respond(res, 200, {
         format_version: 1,
         exported_at: "2026-12-07T00:00:00Z",
         access: { source: "stripe", plan: "annual", premium: true, active_until: "2027-11-10T09:30:00Z", grace_until: null },
         purchases: [{ plan: "annual", status: "fulfilled", livemode: false, created_at: "2026-11-10T09:30:00Z", updated_at: "2026-11-10T09:30:00Z", paid_at: "2026-11-10T09:30:00Z", access_until: "2027-11-10T09:30:00Z", grace_until: null, subscription_status: "active", cancel_at_period_end: false, refund_state: "none", dispute_state: billing.dispute ?? "none" }],
      });
   }
   if (req.method === "POST" && path === "/me/billing/checkout/confirm") {
      if (!SESSION.test(body.session_id ?? "") || body.session_id.includes("unknown")) return respond(res, 404, { detail: "Not found", code: "not_found" });
      return respond(res, 200, nextStatus());
   }
   if (req.method === "POST" && path === "/me/billing/subscription/resume") {
      if (Object.keys(body).length !== 0) return respond(res, 422, { detail: "Invalid", code: "validation_error" });
      const current = billing.states[Math.min(Math.max(billing.reads - 1, 0), billing.states.length - 1)];
      if (billing.plan !== "annual" || current !== "canceling") return respond(res, 409, { detail: "Refused", code: "subscription_not_resumable" });
      return respond(res, 200, billingBody("active", billing));
   }
   if (req.method !== "POST" || path !== "/me/billing/checkout") return respond(res, 404, { detail: "Not found", code: "not_found" });
   const checkoutKeys = Object.keys(body).sort().join(",");
   if ((checkoutKeys !== "plan" && checkoutKeys !== "intent,plan") || !["annual", "three_year", "lifetime"].includes(body.plan) || (body.intent !== undefined && !["purchase", "upgrade", "renewal"].includes(body.intent))) return respond(res, 422, { detail: "Invalid", code: "validation_error" });
   if (billing.dispute === "open") return respond(res, 409, { detail: "Refused", code: "payment_disputed" });
   const refusals = { disabled: [403, "billing_disabled"], entitled: [409, "already_entitled"], subscription: [409, "subscription_active"], unavailable: [503, "billing_unavailable"] };
   if (refusals[billing.checkout]) {
      const [status, code] = refusals[billing.checkout];
      return respond(res, status, { detail: "Refused", code, ...(code === "already_entitled" ? { current: billing.plan } : {}) });
   }
   // "ok" answers a Stripe-shaped URL; a browser test intercepts that host, so nothing reaches Stripe.
   const url = { badurl: "https://evil.example/pay", loopback: `http://${req.headers.host}/__test-checkout`, malformed: false }[billing.checkout] ?? `https://checkout.stripe.com/c/pay/cs_test_fake?plan=${body.plan}`;
   const reply = () => respond(res, 200, url === false ? { url: 1 } : { checkout_url: url });
   return billing.checkout === "slow" ? void setTimeout(reply, 1500) : reply();
}

const api = createServer((req, res) => {
   const { pathname: path, searchParams: query } = new URL(req.url, `http://${HOST}`);
   if (req.method === "OPTIONS") return res.writeHead(204, CORS).end();
   // `?caller=<x-e2e-caller>` narrows the log to the requests one test sent, so a test that expects silence is not answered for by a test running beside it.
   if (path === "/__item-state-log") return respond(res, 200, query.has("caller") ? itemStateLog.filter((_, i) => itemStateCallers[i] === query.get("caller")) : itemStateLog);
   if (path === "/__item-state" && (req.method === "PUT" || req.method === "DELETE")) {
      const target = query.get("user");
      if (req.method === "PUT") {
         if (query.get("continuity") === "off") continuityOff.add(target);
         else continuityOff.delete(target);
      } else {
         continuityOff.delete(target);
         itemRows.delete(`${target}|${query.get("content")}`);
      }
      return respond(res, 200, { off: [...continuityOff] });
   }
   if (path.startsWith("/me/prep/")) {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      return void req.on("end", () => itemStateApi(req, res, path, raw ? JSON.parse(raw) : {}));
   }
   if (path === "/__billing" && req.method === "PUT") {
      const key = billingControlKey(query);
      const billing = newBillingScope();
      Object.assign(billing, { checkout: query.get("checkout") ?? "ok", states: (query.get("status") ?? "none").split(","), plan: query.get("plan") ?? "annual", dispute: ["open", "lost"].includes(query.get("dispute")) ? query.get("dispute") : null, cancellationPending: query.get("cancellation_pending") === "true", renews: query.has("renews") ? query.get("renews") === "true" : null });
      billingScopes.set(key, billing);
      return respond(res, 200, billing);
   }
   if (path === "/__billing-log") return respond(res, 200, billingScope({ user: { id: billingControlKey(query) } }).log);
   if (path.startsWith("/me/billing/")) {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      return void req.on("end", () => billingApi(req, res, path, raw ? JSON.parse(raw) : {}));
   }
   if (path === "/__fault" && (req.method === "PUT" || req.method === "DELETE")) {
      const target = query.get("path");
      if (req.method === "DELETE") {
         if (target) faults.delete(target);
         else faults.clear();
         // The API has woken: health checks it was holding answer now.
         if (!target || target === "/content/health") {
            const held = [...heldHealth];
            heldHealth.clear();
            for (const release of held) release();
         }
         return send(res, 200, { fault: null });
      }
      const fault = { path: target, delayMs: Number(query.get("delayMs") ?? 0), status: Number(query.get("status") ?? 0) };
      faults.set(target, fault);
      return send(res, 200, { fault });
   }
   if (req.method !== "GET") return send(res, 405, { detail: "Method not allowed" });
   if (path === "/health") return send(res, 200, { status: "ok" });
   if (path === "/__catalog-log") return send(res, 200, catalogLog);
   if (path.startsWith("/catalog/")) {
      const hit = faultFor(path);
      if (!hit) return guardedCatalog(req, res, path, query);
      return void setTimeout(() => (hit.status ? send(res, hit.status, { detail: "Injected fault" }) : guardedCatalog(req, res, path, query)), hit.delayMs);
   }
   if (path === "/content/health") {
      const hit = faultFor(path);
      const answer = () => (hit?.status ? send(res, hit.status, { detail: "Injected fault" }) : send(res, 200, { status: "ok", db: "up" }));
      if (!hit?.delayMs) return answer();
      const timer = setTimeout(() => (heldHealth.delete(release), answer()), hit.delayMs);
      const release = () => (clearTimeout(timer), answer());
      heldHealth.add(release);
      return;
   }
   if (path.startsWith("/content/")) return content(req, res, path);
   return send(res, 404, { detail: "Not found" });
});

/**
 * Supabase Auth `POST /auth/v1/token?grant_type=pkce`, called by `/auth/callback`. A journey's stubbed provider issues
 * `<identity>.<code_challenge>`; the code is honoured only for a fixture identity whose S256 challenge matches the verifier sent.
 */
function exchange(req, res) {
   let raw = "";
   req.on("data", (chunk) => (raw += chunk));
   req.on("end", () => {
      const { auth_code: code, code_verifier: verifier } = JSON.parse(raw || "{}");
      const [name, challenge] = String(code).split(".");
      const proven = Object.hasOwn(fixture.identities, name) && challenge === createHash("sha256").update(String(verifier)).digest("base64url");
      if (!proven) return send(res, 400, { code: 400, error_code: "flow_state_not_found", msg: "invalid flow state" });
      const { token, user } = fixture.identities[name];
      send(res, 200, { access_token: token, refresh_token: "e2e-unused-refresh-token", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user });
   });
}

/** Supabase Auth `GET /auth/v1/user`, called by the proxy and the browser client. */
const auth = createServer((req, res) => {
   const cors = {
      "access-control-allow-origin": req.headers.origin ?? "*",
      "access-control-allow-headers": req.headers["access-control-request-headers"] ?? "*",
      "access-control-allow-methods": "GET, OPTIONS",
   };
   if (req.method === "OPTIONS") return res.writeHead(204, cors).end();
   const path = new URL(req.url, `http://${HOST}`).pathname;
   if (req.method === "POST" && path === "/auth/v1/token") return exchange(req, res);
   const identity = path === "/auth/v1/user" ? identityOf(req) : null;
   if (!identity) return send(res, 401, { code: 401, error_code: "bad_jwt", msg: "invalid JWT" }, cors);
   return send(res, 200, identity.user, cors);
});

api.listen(apiPort, HOST);
if (authPort) auth.listen(authPort, HOST);
