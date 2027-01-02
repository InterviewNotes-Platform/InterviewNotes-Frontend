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
// Browser-readable routes that need it carry the same permissive test-harness CORS shape as /me/prep;
// the real backend decides its own allowlist.
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type, x-e2e-caller, idempotency-key", "access-control-allow-methods": "GET, POST, PATCH, PUT, DELETE, OPTIONS" };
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
         ...(authored.owner?.owner_type ? { owner_type: authored.owner.owner_type } : {}),
         ...(authored.owner?.owner_id ? { owner_id: authored.owner.owner_id } : {}),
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
      ...(authored.owner?.owner_type ? { owner_type: authored.owner.owner_type } : {}),
      ...(authored.owner?.owner_id ? { owner_id: authored.owner.owner_id } : {}),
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
   problem: ["system_design", "ml_system_design", "low_level_design"],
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

   if (match[3] === "/meta") return send(res, 200, meta(item), CORS);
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
const CONTENT_ID = /^(knowledge|lesson|problem)\.[a-z0-9]+(-[a-z0-9]+)*$/;
const respond = (res, status, body) => send(res, status, body, { ...CORS, "cache-control": PRIVATE });

/**
 * Test double of the preparation read surface `/me/prep/preparation/*` (the expanded-preparation contract):
 * every read answers one small contract-shaped row set — harness data, never pilot content — so the six
 * screens render honestly in the browser pins. `PUT /__preparation?mode=ok|empty|unavailable` scripts the
 * shape: empty is the new-learner truth (zeroes and nulls, never invented numbers), unavailable fails every
 * read with a 503 so the screens' failed state is pinned too.
 */
let preparationMode = "ok";
const PREP_PROFILE = {
   target_role: "Senior frontend engineer",
   interview_on: "2027-01-12",
   timezone: "Europe/Berlin",
   daily_goal_items: 3,
   weekly_goal_items: 15,
   available_minutes_per_day: 45,
   preferred_categories: ["system_design"],
   version: 2,
};
const PREP_PROFILE_EMPTY = {
   target_role: null,
   interview_on: null,
   timezone: null,
   daily_goal_items: null,
   weekly_goal_items: null,
   available_minutes_per_day: null,
   preferred_categories: [],
   version: 0,
};
const BREAKDOWN_ZERO = { catalog_item_completion: 0, quiz_attempt: 0, practice_attempt: 0, mistake_revision: 0, external_solution: 0, mock_session: 0 };
const PREP_GOALS = {
   date: "2026-12-26",
   timezone: "Europe/Berlin",
   day: {
      goal_items: 3,
      completed_items: 1,
      breakdown: { ...BREAKDOWN_ZERO, catalog_item_completion: 1 },
      completion_events: [{ kind: "catalog_item_completion", completed_at: "2026-12-26T08:15:00+01:00" }],
      completion_events_total: 1,
      completion_events_truncated: false,
      starts_at: "2026-12-26T00:00:00+01:00",
      ends_at: "2026-12-27T00:00:00+01:00",
   },
   week: {
      goal_items: 15,
      completed_items: 4,
      breakdown: { ...BREAKDOWN_ZERO, catalog_item_completion: 3, practice_attempt: 1 },
      completion_events: [
         { kind: "catalog_item_completion", completed_at: "2026-12-22T08:15:00+01:00" },
         { kind: "practice_attempt", completed_at: "2026-12-23T09:20:00+01:00" },
         { kind: "catalog_item_completion", completed_at: "2026-12-24T10:05:00+01:00" },
         { kind: "catalog_item_completion", completed_at: "2026-12-26T08:15:00+01:00" },
      ],
      completion_events_total: 4,
      completion_events_truncated: false,
      starts_at: "2026-12-21T00:00:00+01:00",
      ends_at: "2026-12-28T00:00:00+01:00",
   },
};
const PREP_GOALS_EMPTY = {
   date: "2026-12-26",
   timezone: "Europe/Berlin",
   day: { goal_items: null, completed_items: 0, breakdown: { ...BREAKDOWN_ZERO }, completion_events: [], completion_events_total: 0, completion_events_truncated: false, starts_at: "2026-12-26T00:00:00+01:00", ends_at: "2026-12-27T00:00:00+01:00" },
   week: { goal_items: null, completed_items: 0, breakdown: { ...BREAKDOWN_ZERO }, completion_events: [], completion_events_total: 0, completion_events_truncated: false, starts_at: "2026-12-21T00:00:00+01:00", ends_at: "2026-12-28T00:00:00+01:00" },
};
const EVIDENCE_NONE = { state: "not_enough_evidence", observation_count: 0, positive_count: 0, negative_count: 0, unclear_count: 0, inputs: [] };
const ACTIVITY_ZERO = { catalog_item_completions: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, external_submissions: 0 };
const MOCK_ZERO = { configured: 0, active: 0, completed: 0, abandoned: 0 };
const prepProgressRow = (category) => ({
   category,
   evidence: { ...EVIDENCE_NONE },
   activity: category === "system_design" ? { ...ACTIVITY_ZERO, catalog_item_completions: 3, submitted_practice_attempts: 1 } : { ...ACTIVITY_ZERO },
   mock_sessions: { ...MOCK_ZERO },
});
const prepSkillRow = (label, state, counts, inputs = []) => ({
   label,
   state,
   observation_count: counts[0],
   positive_count: counts[1],
   negative_count: counts[2],
   unclear_count: counts[3],
   inputs,
   last_observed_at: counts[0] ? "2026-12-24T10:00:00Z" : null,
});
const finalInput = (observations, positive, negative, unclear = 0) => ({ kind: "final_evaluation", observation_count: observations, positive_count: positive, negative_count: negative, unclear_count: unclear, self_reported: false, server_execution: "not_applicable" });
const selfInput = (observations, positive, negative, unclear = 0) => ({ kind: "practice_self_review", observation_count: observations, positive_count: positive, negative_count: negative, unclear_count: unclear, self_reported: false, server_execution: "not_applicable" });

const PREP_PROGRESS = {
   schema_version: "in.prep-progress/1",
   date: "2026-12-26",
   timezone: "Europe/Berlin",
   window: { days: 90, starts_at: "2026-09-27", ends_at: "2026-12-26" },
   activity: { catalog_item_completions: 3, completed_quiz_attempts: 1, submitted_practice_attempts: 1, completed_behavioral_sessions: 0, revision_completions: 0, external_submissions: 0 },
   categories: ["system_design", "ml_system_design", "low_level_design", "coding", "behavioral"].map(prepProgressRow),
   skill_labels: [
      {
         label: "architecture",
         state: "weak",
         observation_count: 3,
         positive_count: 1,
         negative_count: 2,
         unclear_count: 0,
         inputs: [{ kind: "final_evaluation", observation_count: 3, positive_count: 1, negative_count: 2, unclear_count: 0, self_reported: false, server_execution: "not_applicable" }],
         last_observed_at: "2026-12-24T10:00:00Z",
      },
      prepSkillRow("estimation_and_scale", "weak", [3, 0, 2, 1], [finalInput(2, 0, 1, 1), selfInput(1, 0, 1)]),
      prepSkillRow("problem_framing", "observed_no_weak_signal", [2, 2, 0, 0], [finalInput(2, 2, 0)]),
      prepSkillRow("trade_off_reasoning", "not_enough_evidence", [1, 0, 0, 1], [selfInput(1, 0, 0, 1)]),
      prepSkillRow("communication_and_structure", "observed_no_weak_signal", [3, 3, 0, 0], [finalInput(3, 3, 0)]),
      prepSkillRow("data_and_storage", "not_enough_evidence", [0, 0, 0, 0], []),
   ],
   topic_keys: [
      {
         topic_key: "capacity",
         state: "weak",
         observation_count: 2,
         positive_count: 0,
         negative_count: 2,
         unclear_count: 0,
         inputs: [
            { kind: "mistake", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 0, self_reported: true, server_execution: "not_applicable" },
            { kind: "revision_completion", observation_count: 1, positive_count: 0, negative_count: 1, unclear_count: 0, self_reported: true, server_execution: "not_applicable" },
         ],
         last_observed_at: "2026-12-25T10:00:00Z",
      },
   ],
   missing_inputs: [],
};
const PREP_PROGRESS_EMPTY = { ...PREP_PROGRESS, activity: { catalog_item_completions: 0, completed_quiz_attempts: 0, submitted_practice_attempts: 0, completed_behavioral_sessions: 0, revision_completions: 0, external_submissions: 0 }, categories: ["system_design", "ml_system_design", "low_level_design", "coding", "behavioral"].map((category) => ({ category, evidence: { ...EVIDENCE_NONE }, activity: { ...ACTIVITY_ZERO }, mock_sessions: { ...MOCK_ZERO } })), skill_labels: [], topic_keys: [], missing_inputs: ["profile_target_role", "profile_interview_date", "profile_available_minutes"] };
const SKILL_HELP = { authored_hints: 1, model_nudges: 1, interviewer_replies: 0, stage_checks: 0, clarification_reveals: 0, adaptive_followups: 0 };
const skillUnit = (overrides) => ({
   dimension_id: "rubric-architecture",
   display_label: "Splitting the harness system",
   evidence_stage: "design",
   status: "assessed",
   level: "partly_shown",
   support: "both",
   help_used: SKILL_HELP,
   change_from_previous_visible: "same",
   change_reason: null,
   ...overrides,
});
const skillAttempt = (id, feedbackId, submittedAt, mark) => ({
   attempt_id: id,
   content_id: "problem.catalog-e2e-interaction",
   problem_title: "Harness problem: interaction fixture",
   written_feedback_id: feedbackId,
   rubric_version: "harness-rubric-1",
   category: "system_design",
   mode: "ai",
   practice_format: "guided",
   created_at: submittedAt,
   submitted_at: submittedAt,
   evidence: {
      ai_final_evaluation: {
         source: "ai_final_evaluation",
         feedback_id: feedbackId,
         generation: 1,
         completeness: "complete",
         created_at: submittedAt,
         units: [skillUnit({})],
      },
      self_review: {
         source: "self_review",
         updated_at: submittedAt,
         units: [
            {
               dimension_id: "rubric-architecture",
               display_label: "Splitting the harness system",
               evidence_stage: "design",
               mark,
               present: true,
               help_used: SKILL_HELP,
               change_from_previous_visible: "same",
               change_reason: null,
            },
         ],
      },
   },
});
const PREP_SKILL_EVIDENCE = {
   schema_version: "in.prep-skill-evidence/1",
   attempts_per_skill_series: 3,
   ai_evidence_state: "available",
   ai_evidence_reason: null,
   skills: [
      {
         skill_label: "architecture",
         state: "evidence",
         series: [
            {
               target_seniority: "senior",
               attempts: [
                  skillAttempt("11111111-1111-4111-8111-111111111111", "44444444-4444-4444-8444-444444444444", "2026-12-21T09:20:00Z", "partly"),
                  skillAttempt("22222222-2222-4222-8222-222222222222", "55555555-5555-4555-8555-555555555555", "2026-12-09T09:20:00Z", "not_yet"),
               ],
            },
         ],
      },
   ],
   excluded_attempt_counts: { pinned_problem_unreadable: 0, no_readable_units: 0, outside_display_window: 0 },
};
const PREP_SKILL_EVIDENCE_EMPTY = {
   ...PREP_SKILL_EVIDENCE,
   ai_evidence_state: "excluded",
   ai_evidence_reason: "capability_off_or_not_accepted",
   skills: [{ skill_label: "architecture", state: "no_evidence_yet", series: [] }],
};
const PREP_NEXT = {
   schema_version: "in.prep-next-problems/1",
   date: "2026-12-26",
   evidence_state: "evidence_based",
   has_practice_attempt: true,
   items: [
      { rank: 1, resource: { kind: "catalog_item", id: "problem.catalog-e2e-interaction", schema_version: "in.prep-resource/1" }, title: "Harness problem: interaction fixture", category: "system_design", difficulty: null, access: "free", reasons: [{ code: "weak_dimension_evidence", label: "architecture" }, { code: "weak_dimension_evidence", label: "estimation_and_scale" }, { code: "mistake_revision_due" }, { code: "category_balance" }], evidence_inputs: ["final_evaluation", "mistake", "practice_self_review"] },
      { rank: 2, resource: { kind: "catalog_item", id: "problem.p2-t4-practice", schema_version: "in.prep-resource/1" }, title: "Harness problem: second practice fixture", category: "ml_system_design", difficulty: "hard", access: "premium", reasons: [{ code: "low_self_reported_confidence" }, { code: "interview_date_proximity" }], evidence_inputs: ["practice_self_review"] },
      { rank: 3, resource: { kind: "catalog_item", id: "problem.p2-t5-premium-practice", schema_version: "in.prep-resource/1" }, title: "Harness problem: third practice fixture", category: "low_level_design", difficulty: "medium", access: "free", reasons: [{ code: "unattempted_in_current_track" }], evidence_inputs: [] },
   ],
};
const PREP_NEXT_EMPTY = { schema_version: "in.prep-next-problems/1", date: "2026-12-26", evidence_state: "not_enough_evidence", has_practice_attempt: false, items: [] };

/** The server leaves Premium candidates out for a Free learner and keeps the remaining ranks contiguous. */
function prepNextFor(identity, empty) {
   const source = empty ? PREP_NEXT_EMPTY : PREP_NEXT;
   if (empty || identity?.entitled === true) return source;
   return { ...source, items: source.items.filter((item) => item.access !== "premium").map((item, index) => ({ ...item, rank: index + 1 })) };
}
const PREP_PLAN = {
   schema_version: "in.prep-plan/1",
   start_date: "2026-12-26",
   days: 1,
   timezone: "Europe/Berlin",
   inputs: { target_role: "Senior frontend engineer", interview_on: "2027-01-12", interview_date_source: "profile", available_minutes_per_day: 45, available_minutes_source: "profile", technical_seniority: null, behavioral_target_level: null },
   missing_inputs: [],
   days_out: [
      { date: "2026-12-26", planned_minutes: 45, entries: [{ action: "practice_problem", resource: { kind: "catalog_item", id: "problem.catalog-e2e-interaction", schema_version: "in.prep-resource/1" }, title: "Harness problem: interaction fixture", planned_minutes: 45, continues: false, reasons: [{ code: "unattempted_in_current_track" }] }] },
   ],
};
const PREP_PLAN_EMPTY = {
   ...PREP_PLAN,
   inputs: { target_role: null, interview_on: null, interview_date_source: "missing", available_minutes_per_day: 30, available_minutes_source: "default", technical_seniority: null, behavioral_target_level: null },
   missing_inputs: ["profile_target_role", "profile_interview_date", "profile_available_minutes"],
   days_out: [{ date: "2026-12-26", planned_minutes: 30, entries: [] }],
};
const PREP_RECENT = { items: [{ resource: { kind: "catalog_item", id: "problem.catalog-e2e-interaction", schema_version: "in.prep-resource/1" }, surface: "problem", display_label: null, viewed_at: "2026-12-25T18:00:00Z" }], total: 1 };
const PREP_RECENT_EMPTY = { items: [], total: 0 };
const PREP_MISTAKES = {
   items: [
      { id: "5f9a0a2e-0000-4000-8000-00000000e2e1", title: "Harness mistake: capacity units confused", detail: "Harness detail text.", topic_keys: ["capacity"], resource: null, source_kind: "manual", status: "active", revision_step: 1, next_revision_due_at: "2026-12-27T09:00:00Z", resolved_at: null, created_at: "2026-12-24T09:00:00Z", updated_at: "2026-12-24T09:00:00Z", version: 1 },
   ],
   total: 1,
};
const PREP_MISTAKES_EMPTY = { items: [], total: 0 };
const PREP_EXTERNAL = { items: [{ id: "external-harness-1", url: "https://example.com/harness-problem", title: "Harness external problem", platform_label: "Example", topic_keys: ["graphs"], notes: "", status: "active", created_at: "2026-12-23T09:00:00Z", updated_at: "2026-12-23T09:00:00Z", version: 1 }], total: 1 };
const PREP_EXTERNAL_EMPTY = { items: [], total: 0 };
const PREP_MOCKS = {
   items: [
      { id: "mock-harness-1", category: "system_design", mode: "text", duration_minutes: 45, status: "completed", mission_id: null, mission_title: null, resource: null, resource_title: null, ended_reason: null, difficulty_input: { source: "default", value: null }, link: null, created_at: "2026-12-25T09:00:00Z", updated_at: "2026-12-25T09:00:00Z", activated_at: "2026-12-25T09:05:00Z", completed_at: "2026-12-25T09:50:00Z", abandoned_at: null, version: 1 },
   ],
   total: 1,
   options: [
      { category: "system_design", activatable: true, modes: ["text"] },
      { category: "ml_system_design", activatable: true, modes: ["text"] },
      { category: "low_level_design", activatable: false, modes: [] },
      { category: "coding", activatable: false, modes: [] },
      { category: "behavioral", activatable: true, modes: ["text"] },
   ],
};
const PREP_MOCKS_EMPTY = { items: [], total: 0, options: PREP_MOCKS.options };

/* The mixed-mock harness rows (the mock-rounds contract): one open mixed mock with its three rounds in
   different states, so the end journey has a round that ran, one running and one never started. Imaginary
   categories and minutes only — no prompt, question text or quality wording of any kind. */
const PREP_MIXED_SEED = [
   {
      id: "mixed-harness-1",
      title: "Harness rehearsal",
      state: "active",
      current_position: 2,
      rounds: [
         { position: 1, mock_session_id: "mixed-harness-1-r1", category: "system_design", duration_minutes: 45, state: "completed", available: true, skipped_at: null, link: { kind: "technical_practice_attempt", id: "harness-attempt-source", created_at: "2026-12-25T09:35:00Z", available: true } },
         { position: 2, mock_session_id: "mixed-harness-1-r2", category: "behavioral", duration_minutes: 15, state: "active", available: true, skipped_at: null },
         { position: 3, mock_session_id: "mixed-harness-1-r3", category: "low_level_design", duration_minutes: 45, state: "pending", available: true, skipped_at: null },
      ],
      created_at: "2026-12-24T09:00:00Z",
      updated_at: "2026-12-25T09:30:00Z",
      abandoned_at: null,
      version: 2,
   },
];

/* The activation fixture: a configured mock whose three rounds never started, each carrying the synthetic
   question reference the activation slice reads. References are imaginary harness identities only. It seeds
   only when a test scripts `activation=1`, because a second open mock would change what every Earlier-mocks
   journey pins. */
const PREP_MIXED_ACTIVATION = [
   {
      id: "mixed-harness-2",
      // Owned by the unentitled_billing fixture identity: the activation journeys sign in as it, and no other
      // journey — every one of which signs in differently — ever sees this mock in a list or detail read.
      owner: "00000000-0000-4000-8000-000000000003",
      title: "Harness activation rehearsal",
      state: "configured",
      current_position: 1,
      rounds: [
         { position: 1, mock_session_id: "mixed-harness-2-r1", category: "coding", duration_minutes: 45, state: "pending", available: true, skipped_at: null, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-999" } },
         { position: 2, mock_session_id: "mixed-harness-2-r2", category: "system_design", duration_minutes: 45, state: "pending", available: true, skipped_at: null, question_reference: { kind: "catalog_item", id: "problem.harness-design" } },
         { position: 3, mock_session_id: "mixed-harness-2-r3", category: "behavioral", duration_minutes: 15, state: "pending", available: true, skipped_at: null, question_reference: { kind: "behavioral_question", content_id: "harness-content", question_id: "harness-question" } },
      ],
      created_at: "2026-12-25T09:00:00Z",
      updated_at: "2026-12-25T09:00:00Z",
      abandoned_at: null,
      version: 1,
   },
];

/* The harness mock-interview content (contract §9/§10): synthetic step and prompt wording written for the
   harness alone, never the reviewed artifact's text, and imaginary question identities. Two presets only —
   one single-round, one multi-round — so the rail's served-only rule is pinned without copying the five. */
const PREP_MOCK_CONTENT = {
   schema_version: "in.prep-mock-interview-content/1",
   artifact_schema_version: "in.mock-interview-round-content/1",
   artifact_content_commit: "harness00000000000000000000000000000000000000",
   round_type_guidance: [
      { round_type: "dsa_coding", time_use_steps: ["Synthetic harness step one.", "Synthetic harness step two."], optional_followups: ["Synthetic harness follow-up."], looking_back_prompts: { went_well: ["Synthetic went-well prompt."], to_fix: ["Synthetic to-fix prompt."], try_next_time: ["Synthetic try-next prompt."] } },
   ],
   ready_mocks: [
      { id: "harness-focused-coding", title: "Harness coding rehearsal", purpose: "A synthetic one-round harness preset.", total_minutes: 45, rounds: [{ round_type: "dsa_coding", minutes: 45, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-999" } }] },
      {
         id: "harness-full-mixed",
         title: "Harness mixed rehearsal",
         purpose: "A synthetic multi-round harness preset.",
         total_minutes: 120,
         rounds: [
            { round_type: "dsa_coding", minutes: 45, question_reference: { kind: "dsa_bank_question", id: "IN-DSA-999" } },
            { round_type: "system_design", minutes: 60, question_reference: { kind: "catalog_item", id: "problem.harness-design" } },
            { round_type: "behavioral", minutes: 15, question_reference: null },
         ],
      },
   ],
};

function prepMixedOut(row) {
   return {
      id: row.id,
      title: row.title,
      state: row.state,
      current_position: row.current_position,
      rounds: row.rounds.map((round) => ({ ...round })),
      timing: {
         planned_duration_minutes: row.rounds.reduce((total, round) => total + round.duration_minutes, 0),
         started_at: row.state === "configured" ? null : row.started ? "2026-12-25T12:30:00Z" : row.created_at,
         expires_at: row.state === "active" ? new Date(Date.now() + 60 * 60 * 1000).toISOString() : null,
         remaining_ms: row.state === "active" ? 60 * 60 * 1000 : null,
         expired: false,
      },
      created_at: row.created_at,
      updated_at: row.updated_at,
      abandoned_at: row.abandoned_at,
      version: row.version,
   };
}

function prepSessionForRound(round) {
   const status = round.state === "completed" ? "completed" : round.state === "abandoned" ? "abandoned" : round.state === "active" ? "active" : "configured";
   return {
      id: round.mock_session_id,
      category: round.category,
      mode: "text",
      duration_minutes: round.duration_minutes,
      status,
      mission_id: null,
      mission_title: null,
      resource: null,
      resource_title: null,
      ended_reason: status === "abandoned" ? "explicitly_abandoned" : null,
      difficulty_input: { source: "default", value: null },
      question_reference: round.question_reference ?? null,
      link: round.link ?? null,
      created_at: "2026-12-24T09:00:00Z",
      updated_at: "2026-12-25T12:00:00Z",
      activated_at: status === "configured" ? null : "2026-12-25T09:30:00Z",
      completed_at: status === "completed" ? "2026-12-25T12:00:00Z" : null,
      abandoned_at: status === "abandoned" ? "2026-12-25T12:00:00Z" : null,
      version: 2,
   };
}

function prepRoundStateForEnd(state) {
   if (state === "completed" || state === "skipped") return state;
   if (state === "active") return "abandoned";
   return "unstarted";
}

function prepUnifiedItems(mixedRows, singleRows) {
   const childIds = new Set(mixedRows.flatMap((row) => row.rounds.map((round) => round.mock_session_id)));
   const mixed = mixedRows.map((row) => ({
      kind: "mixed",
      id: row.id,
      title: row.title,
      state: row.state,
      created_at: row.created_at,
      updated_at: row.updated_at,
      ended_early: row.state === "abandoned",
      rounds: row.rounds.map((round) => ({ position: round.position, category: round.category, state: round.state, duration_minutes: round.duration_minutes })),
   }));
   const singles = singleRows
      .filter((item) => !childIds.has(item.id))
      .map((item) => ({
         kind: "single",
         id: item.id,
         title: null,
         state: item.status,
         created_at: item.created_at,
         updated_at: item.updated_at,
         ended_early: item.status === "abandoned",
         rounds: [{ position: 1, category: item.category, state: item.status === "configured" ? "pending" : item.status === "active" ? "active" : item.status === "completed" ? "completed" : "abandoned", duration_minutes: item.duration_minutes }],
      }));
   return [...mixed, ...singles].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

/** Mutable preparation owner state for the write surface. It resets whenever a test scripts the mode. */
let prepProfileState;
let prepGoalState;
let prepMistakeRows;
let prepConfidenceRows;
let prepDraftRows;
let prepDraftClock;
let preparationPre051 = false;
let preparationWriteCounter = 0;
let preparationWriteLedger = new Map();
let prepMixedRows;
let prepUnifiedAbsent = null;
let prepMockSessionRows;
let prepLookbackRows = [];

function clone(value) {
   return JSON.parse(JSON.stringify(value));
}

function resetPreparationState() {
   prepLookbackRows = [];
   const empty = preparationMode === "empty";
   prepProfileState = clone(empty ? PREP_PROFILE_EMPTY : PREP_PROFILE);
   prepGoalState = clone(empty ? PREP_GOALS_EMPTY : PREP_GOALS);
   prepMistakeRows = clone(empty ? PREP_MISTAKES_EMPTY.items : PREP_MISTAKES.items);
   prepConfidenceRows = [];
   prepDraftRows = new Map();
   prepDraftClock = 0;
   const ownedRows = (prepMixedRows ?? []).filter((row) => row.owner);
   prepMixedRows = clone(empty ? [] : [...PREP_MIXED_SEED, ...PREP_MIXED_ACTIVATION]);
   // Owner-scoped rows keep their current state across a mode reset: they belong to the activation journeys
   // alone (no other identity can even read them), and those journeys reseed them through their own control.
   for (const owned of ownedRows) {
      // Even in empty mode the owner-scoped rows stay: empty is a pin of the identities that read the shared
      // rows, and no other identity can see these whether they are here or not.
      const index = prepMixedRows.findIndex((row) => row.id === owned.id);
      if (index >= 0) prepMixedRows[index] = owned;
      else prepMixedRows.push(owned);
   }
   prepMockSessionRows = clone(empty ? [] : PREP_MOCKS.items);
   preparationWriteCounter = 0;
   preparationWriteLedger = new Map();
}
resetPreparationState();

function stableWrite(value) {
   if (Array.isArray(value)) return `[${value.map(stableWrite).join(",")}]`;
   if (value !== null && typeof value === "object") return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${stableWrite(value[key])}`).join(",")}}`;
   return JSON.stringify(value);
}

function replayPreparationWrite(req, route, body) {
   const key = req.headers["idempotency-key"];
   const fingerprint = stableWrite({ route, body });
   const ledgerKey = `${route}|${key}`;
   const row = preparationWriteLedger.get(ledgerKey);
   if (!row) return null;
   if (row.fingerprint !== fingerprint) return { conflict: true };
   return { status: 200, body: clone(row.body) };
}

function rememberPreparationWrite(req, route, body, responseBody) {
   preparationWriteLedger.set(`${route}|${req.headers["idempotency-key"]}`, { fingerprint: stableWrite({ route, body }), body: clone(responseBody) });
}

function mistakeList(query) {
   const status = query.get("status");
   const limit = Math.min(Number(query.get("limit") ?? 25) || 25, 100);
   const offset = Number(query.get("offset") ?? 0) || 0;
   const filtered = status ? prepMistakeRows.filter((mistake) => mistake.status === status) : prepMistakeRows;
   return { items: filtered.slice(offset, offset + limit), total: filtered.length };
}

function revisionList() {
   const intervalDays = [1, 3, 7, 14, 30];
   const items = prepMistakeRows
      .filter((mistake) => mistake.status === "active" && mistake.next_revision_due_at !== null)
      .map((mistake) => ({ mistake_id: mistake.id, title: mistake.title, topic_keys: mistake.topic_keys, resource: mistake.resource, due_at: mistake.next_revision_due_at, interval_days: intervalDays[mistake.revision_step] ?? 30, version: mistake.version }))
      .sort((a, b) => (a.due_at === b.due_at ? a.mistake_id.localeCompare(b.mistake_id) : a.due_at < b.due_at ? -1 : 1));
   return { items, total: items.length };
}

function validWriteKey(req) {
   const key = req.headers["idempotency-key"];
   return typeof key === "string" && /^[A-Za-z0-9_-]{16,64}$/.test(key);
}

function sameConfidenceTarget(row, input) {
   if (input.topic_key !== undefined) return row.topic_key === String(input.topic_key).trim().toLowerCase();
   return row.resource && input.resource && row.resource.kind === input.resource.kind && row.resource.id === input.resource.id;
}

function removeMatchingMistakeDraft(draftKey, sourceVersion) {
   if (sourceVersion !== undefined && prepDraftRows.get(draftKey)?.version === sourceVersion) prepDraftRows.delete(draftKey);
}

function validMistakeDraftKey(key) {
   return key === "mistake:new" || /^mistake:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(key);
}

/** Harness flashcards: three cards over imaginary sections of a synthetic design — never pilot content. */
const HARNESS_FLASHCARD_TEXTS = [
   {
      card_id: "harness-queue-part",
      kind: "why_part_exists",
      front: "Why does the harness design place a queue before the worker fleet?",
      back: "Because the harness traffic arrives in bursts, and the queue absorbs the burst so the fleet scales at its own pace. The harness writes it as `enqueue(job)` in the design.",
      source: { section_id: "harness-parts", paragraph_index: 2, paragraph_sha256: "harness-parts-p2-sha256" },
   },
   {
      card_id: "harness-read-heavy",
      kind: "condition_favors_option",
      front: "Which condition favours the harness read-through option?",
      back: "A harness workload that reads the same keys many times for every write.",
      source: { section_id: "harness-trade-offs", paragraph_index: 1, paragraph_sha256: "harness-trade-offs-p1-sha256" },
   },
   {
      card_id: "harness-first-failure",
      kind: "what_fails_first",
      front: "Which part of the harness design fails first under a sudden spike?",
      back: "The harness single writer, because every write funnels through it before any replication.",
      source: { section_id: "harness-trade-offs", paragraph_index: 3, paragraph_sha256: "harness-trade-offs-p3-sha256" },
   },
];

/** The double's owner scheduling rows, in memory only and reset with the mode: owner state is never browser data. */
let flashcardRows = {};

/** The ok mode's seed, exactly the production shape: two harness cards carry a row as if reviewed once before
    (version 1, step 1, due since yesterday), so the due sitting has what only a row can give it, and the third
    stays row-less — the fresh-card path the deck alone can start. */
function seedFlashcardRows() {
   flashcardRows = {};
   if (preparationMode !== "ok") return;
   const today = prepToday();
   const yesterday = flashcardDueDate(today, -1);
   for (const text of HARNESS_FLASHCARD_TEXTS.slice(0, 2)) {
      flashcardRows[`knowledge.harness-flashcards/${text.card_id}`] = { step: 1, due_on: yesterday, version: 1 };
   }
}

/** The double's "today", the server's own way: the date in the profile's timezone, UTC when the profile
    carries none — the written due days and the due reads share one frame, exactly as the server computes them. */
function prepToday() {
   const zone = prepProfileState?.timezone;
   if (zone) {
      try {
         const parts = new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
         const get = (type) => parts.find((part) => part.type === type)?.value ?? "";
         return `${get("year")}-${get("month")}-${get("day")}`;
      } catch {
         // An unknown zone falls back to the UTC answer, like the server's own fallback.
      }
   }
   return new Date().toISOString().slice(0, 10);
}

function flashcardDueDate(from, days) {
   const [year, month, day] = from.split("-").map(Number);
   return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

function preparationApi(req, res, path, body, query) {
   itemStateLog.push(`${req.method} ${path}`);
   itemStateCallers.push(req.headers["x-e2e-caller"] ?? "untagged");
   const user = identityOf(req)?.user.id;
   if (!user) return respond(res, 401, { code: "unauthenticated" });
   if (preparationMode === "unavailable") return respond(res, 503, { code: "preparation_unavailable" });
   const empty = preparationMode === "empty";
   const route = path.slice("/me/prep/preparation".length).split("?")[0];

   // The flashcard surface (the expanded-preparation flashcards contract): harness cards over imaginary
   // sections, never pilot content; the fixed ladder 1, 3, 7, 14, 30 computed exactly as the contract rules.
   if (route === "/flashcards/due" && req.method === "GET") {
      const limit = Math.min(Number(query.get("limit") ?? 25) || 25, 100);
      const offset = Number(query.get("offset") ?? 0) || 0;
      // Production consistency: a scheduling row is the only way a card is ever due — a fresh card enters
      // rotation through the deck, never the due read — and the read honours the requested date, due first.
      const target = query.get("date") ?? prepToday();
      const all = empty ? [] : HARNESS_FLASHCARD_TEXTS.map((text) => {
         const key = `knowledge.harness-flashcards/${text.card_id}`;
         const row = flashcardRows[key];
         if (!row || row.due_on > target) return null;
         return { item_id: "knowledge.harness-flashcards", ...text, step: row.step, due_on: row.due_on, version: row.version };
      }).filter(Boolean).sort((a, b) => (a.due_on === b.due_on ? a.card_id.localeCompare(b.card_id) : a.due_on < b.due_on ? -1 : 1));
      return respond(res, 200, { schema_version: "in.prep-flashcard-due/1", items: all.slice(offset, offset + limit), total: all.length });
   }
   const deckMatch = route.match(/^\/flashcards\/items\/(.+)$/);
   if (deckMatch && req.method === "GET") {
      const itemId = decodeURIComponent(deckMatch[1]);
      const cards = empty
         ? []
         : HARNESS_FLASHCARD_TEXTS.map((text) => {
              const key = `${itemId}/${text.card_id}`;
              const row = flashcardRows[key];
              return { ...text, state: row ? { step: row.step, due_on: row.due_on, version: row.version } : null };
           });
      return respond(res, 200, { schema_version: "in.prep-flashcard-deck/1", item_id: itemId, total: cards.length, locked_card_count: empty ? 0 : 2, items: cards });
   }
   const reviewMatch = route.match(/^\/flashcards\/items\/(.+)\/cards\/(.+)\/reviews$/);
   if (reviewMatch && req.method === "POST") {
      const itemId = decodeURIComponent(reviewMatch[1]);
      const cardId = decodeURIComponent(reviewMatch[2]);
      const outcome = body?.outcome;
      const expected = body?.expected_version;
      if (!["again", "almost", "knew_it"].includes(outcome) || typeof expected !== "number") return respond(res, 400, { code: "bad_request" });
      const key = `${itemId}/${cardId}`;
      const existing = flashcardRows[key];
      if ((existing?.version ?? 0) !== expected) return respond(res, 409, { code: "version_conflict" });
      const idempotencyKey = req.headers["idempotency-key"];
      if (typeof idempotencyKey !== "string" || !/^[A-Za-z0-9_-]{16,64}$/.test(idempotencyKey)) return respond(res, 422, { code: "invalid_idempotency_key" });
      const step = outcome === "again" ? 1 : (existing?.step ?? 0) === 0 ? (outcome === "knew_it" ? 2 : 1) : outcome === "almost" ? existing.step : Math.min(existing.step + 1, 5);
      flashcardRows[key] = { step, due_on: flashcardDueDate(prepToday(), [1, 3, 7, 14, 30][step - 1]), version: (existing?.version ?? 0) + 1 };
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }

   if (route === "/profile" && req.method === "PATCH") {
      if (typeof body?.version !== "number" || body.version !== prepProfileState.version) return respond(res, 409, { code: "version_conflict", current_version: prepProfileState.version });
      for (const key of ["target_role", "interview_on", "timezone", "daily_goal_items", "weekly_goal_items", "available_minutes_per_day", "preferred_categories"]) {
         if (key in body) prepProfileState[key] = body[key];
      }
      if ("daily_goal_items" in body) prepGoalState.day.goal_items = body.daily_goal_items;
      if ("weekly_goal_items" in body) prepGoalState.week.goal_items = body.weekly_goal_items;
      prepProfileState.version += 1;
      return respond(res, 200, prepProfileState);
   }

   if (route === "/confidence" && req.method === "GET") {
      const topicKey = query.get("topic_key");
      const resourceKind = query.get("resource_kind");
      const resourceId = query.get("resource_id");
      const filtered = prepConfidenceRows.filter((row) => {
         if (topicKey !== null) return row.topic_key === topicKey.trim().toLowerCase();
         if (resourceKind !== null && resourceId !== null) return row.resource?.kind === resourceKind && row.resource.id === resourceId;
         return true;
      });
      const limit = Math.min(Number(query.get("limit") ?? 25) || 25, 100);
      const offset = Number(query.get("offset") ?? 0) || 0;
      return respond(res, 200, { items: filtered.slice(offset, offset + limit), total: filtered.length });
   }
   if (route === "/confidence" && req.method === "POST") {
      if (!validWriteKey(req)) return respond(res, 422, { code: "invalid_idempotency_key" });
      if (!Number.isInteger(body?.level) || body.level < 1 || body.level > 5) return respond(res, 422, { code: "validation_error", fields: [{ field: "level", reason: "invalid_value" }] });
      const replay = replayPreparationWrite(req, "POST /me/prep/preparation/confidence", body);
      if (replay?.conflict) return respond(res, 409, { code: "idempotency_conflict" });
      if (replay) return respond(res, replay.status, replay.body);
      const duplicate = prepConfidenceRows.find((row) => sameConfidenceTarget(row, body));
      if (duplicate) return respond(res, 409, { code: "confidence_target_exists", confidence_id: duplicate.id, current_version: duplicate.version });
      preparationWriteCounter += 1;
      const row = {
         id: `confidence-harness-write-${preparationWriteCounter}`,
         topic_key: typeof body.topic_key === "string" ? body.topic_key.trim().toLowerCase() : null,
         resource: body.resource && typeof body.resource === "object" ? body.resource : null,
         level: body.level,
         provenance: typeof body.provenance === "string" ? body.provenance : "manual",
         note: typeof body.note === "string" ? body.note : null,
         created_at: "2026-12-26T10:00:00Z",
         updated_at: "2026-12-26T10:00:00Z",
         version: 1,
      };
      prepConfidenceRows.push(row);
      rememberPreparationWrite(req, "POST /me/prep/preparation/confidence", body, row);
      return respond(res, 201, row);
   }
   const confidenceMatch = route.match(/^\/confidence\/([^/]+)$/);
   if (confidenceMatch && req.method === "PATCH") {
      const row = prepConfidenceRows.find((item) => item.id === decodeURIComponent(confidenceMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      if (typeof body?.version !== "number" || body.version !== row.version) return respond(res, 409, { code: "version_conflict", current_version: row.version });
      if (body.level !== undefined) {
         if (!Number.isInteger(body.level) || body.level < 1 || body.level > 5) return respond(res, 422, { code: "validation_error", fields: [{ field: "level", reason: "invalid_value" }] });
         row.level = body.level;
      }
      if ("note" in body) row.note = typeof body.note === "string" ? body.note : null;
      row.version += 1;
      row.updated_at = "2026-12-26T11:00:00Z";
      return respond(res, 200, row);
   }

   const draftMatch = route.match(/^\/drafts\/([^/]+)$/);
   if (draftMatch && req.method === "GET") {
      const row = prepDraftRows.get(decodeURIComponent(draftMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      return respond(res, 200, row);
   }
   if (draftMatch && req.method === "PUT") {
      const key = decodeURIComponent(draftMatch[1]);
      if (preparationPre051 && key.startsWith("mistake:")) return respond(res, 422, { detail: "Check the fields.", code: "validation_error", fields: [{ field: "draft_key", reason: "invalid_format" }] });
      if (!validMistakeDraftKey(key) || body?.schema_version !== "in.prep-mistake-draft/1" || typeof body.version !== "number" || !body.payload || typeof body.payload !== "object" || !("base_version" in body.payload)) {
         return respond(res, 422, { code: "validation_error", fields: [{ field: "payload", reason: "invalid_value" }] });
      }
      const existing = prepDraftRows.get(key);
      if ((existing?.version ?? 0) !== body.version) return respond(res, existing ? 409 : 404, existing ? { code: "version_conflict", current_version: existing.version } : { code: "not_found" });
      prepDraftClock += 1;
      const row = {
         draft_key: key,
         schema_version: body.schema_version,
         payload: clone(body.payload),
         display_metadata: body.display_metadata ?? null,
         recovery_metadata: body.recovery_metadata ?? null,
         client_created_at: body.client_created_at ?? null,
         client_updated_at: body.client_updated_at ?? null,
         created_at: existing?.created_at ?? "2026-12-26T10:00:00Z",
         updated_at: "2026-12-26T10:00:00Z",
         expires_at: "2027-01-25T10:00:00Z",
         version: 1000 + prepDraftClock,
      };
      prepDraftRows.set(key, row);
      return respond(res, existing ? 200 : 201, row);
   }
   if (draftMatch && req.method === "DELETE") {
      const key = decodeURIComponent(draftMatch[1]);
      const version = Number(query.get("version"));
      if (prepDraftRows.get(key)?.version !== version) return respond(res, 409, { code: "version_conflict" });
      prepDraftRows.delete(key);
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }

   if (route === "/mistakes" && req.method === "POST") {
      if (!validWriteKey(req)) return respond(res, 422, { code: "invalid_idempotency_key" });
      if (typeof body?.title !== "string" || body.title.trim() === "") return respond(res, 400, { code: "bad_request" });
      const topicKeys = Array.isArray(body.topic_keys) ? [...new Set(body.topic_keys.filter((topic) => typeof topic === "string").map((topic) => topic.trim().toLowerCase()).filter(Boolean))] : [];
      const active = body.status !== "resolved";
      const writeBody = {
         title: body.title.trim(),
         detail: typeof body.detail === "string" ? body.detail : "",
         topic_keys: topicKeys,
         resource: body.resource && typeof body.resource === "object" ? body.resource : null,
         source_kind: typeof body.source_kind === "string" ? body.source_kind : "manual",
         status: active ? "active" : "resolved",
      };
      const requestFingerprint = typeof body.source_draft_version === "number" ? { ...writeBody, source_draft_version: body.source_draft_version } : writeBody;
      const replay = replayPreparationWrite(req, "POST /me/prep/preparation/mistakes", requestFingerprint);
      if (replay?.conflict) return respond(res, 409, { code: "idempotency_conflict" });
      if (replay) return respond(res, replay.status, replay.body);
      preparationWriteCounter += 1;
      const mistake = {
         id: `00000000-0000-4000-8000-${String(preparationWriteCounter).padStart(12, "0")}`,
         ...writeBody,
         revision_step: 0,
         next_revision_due_at: active ? "2026-12-27T10:00:00Z" : null,
         resolved_at: active ? null : "2026-12-26T10:00:00Z",
         created_at: "2026-12-26T10:00:00Z",
         updated_at: "2026-12-26T10:00:00Z",
         version: 1,
      };
      prepMistakeRows.unshift(mistake);
      removeMatchingMistakeDraft("mistake:new", body.source_draft_version);
      rememberPreparationWrite(req, "POST /me/prep/preparation/mistakes", requestFingerprint, mistake);
      return respond(res, 201, mistake);
   }

   const mistakeMatch = route.match(/^\/mistakes\/([^/]+)$/);
   if (mistakeMatch && req.method === "GET") {
      const mistake = prepMistakeRows.find((row) => row.id === decodeURIComponent(mistakeMatch[1]));
      if (!mistake) return respond(res, 404, { code: "not_found" });
      return respond(res, 200, mistake);
   }
   if (mistakeMatch && req.method === "PATCH") {
      const mistake = prepMistakeRows.find((row) => row.id === decodeURIComponent(mistakeMatch[1]));
      if (!mistake) return respond(res, 404, { code: "not_found" });
      if (typeof body?.version !== "number" || body.version !== mistake.version) return respond(res, 409, { code: "version_conflict", current_version: mistake.version });
      if (typeof body.title === "string" && body.title.trim()) mistake.title = body.title.trim();
      if (typeof body.detail === "string") mistake.detail = body.detail;
      if (Array.isArray(body.topic_keys)) mistake.topic_keys = [...new Set(body.topic_keys.filter((topic) => typeof topic === "string").map((topic) => topic.trim().toLowerCase()).filter(Boolean))];
      if ("resource" in body) mistake.resource = body.resource && typeof body.resource === "object" ? body.resource : null;
      if (typeof body.source_kind === "string") mistake.source_kind = body.source_kind;
      if ("status" in body && body.status !== mistake.status) {
         mistake.status = body.status;
         if (body.status === "resolved") {
            mistake.next_revision_due_at = null;
            mistake.resolved_at = "2026-12-26T11:00:00Z";
         } else {
            mistake.revision_step = 0;
            mistake.next_revision_due_at = "2026-12-27T11:00:00Z";
            mistake.resolved_at = null;
         }
      }
      mistake.version += 1;
      mistake.updated_at = "2026-12-26T11:00:00Z";
      removeMatchingMistakeDraft(`mistake:${mistake.id}`, body.source_draft_version);
      return respond(res, 200, mistake);
   }
   if (mistakeMatch && req.method === "DELETE") {
      const index = prepMistakeRows.findIndex((row) => row.id === decodeURIComponent(mistakeMatch[1]));
      if (index < 0) return respond(res, 404, { code: "not_found" });
      const version = Number(query.get("version"));
      if (!Number.isInteger(version) || version !== prepMistakeRows[index].version) return respond(res, 409, { code: "version_conflict", current_version: prepMistakeRows[index].version });
      prepMistakeRows.splice(index, 1);
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }

   const completionMatch = route.match(/^\/mistakes\/([^/]+)\/revision-completions$/);
   if (completionMatch && req.method === "POST") {
      if (!validWriteKey(req)) return respond(res, 422, { code: "invalid_idempotency_key" });
      if (!["successful", "unsuccessful"].includes(body?.outcome)) return respond(res, 400, { code: "bad_request" });
      if (body.confidence !== undefined && (!Number.isInteger(body.confidence) || body.confidence < 1 || body.confidence > 5)) return respond(res, 400, { code: "bad_request" });
      const writeBody = { outcome: body.outcome, confidence: typeof body.confidence === "number" ? body.confidence : null };
      const replay = replayPreparationWrite(req, `POST /me/prep/preparation/mistakes/${decodeURIComponent(completionMatch[1])}/revision-completions`, writeBody);
      if (replay?.conflict) return respond(res, 409, { code: "idempotency_conflict" });
      if (replay) return respond(res, replay.status, replay.body);
      const mistake = prepMistakeRows.find((row) => row.id === decodeURIComponent(completionMatch[1]) && row.status === "active");
      if (!mistake) return respond(res, 404, { code: "not_found" });
      const confidence = writeBody.confidence;
      const nextStep = body.outcome === "unsuccessful" || confidence === 1 || confidence === 2 ? 0 : confidence === 4 || confidence === 5 ? Math.min(mistake.revision_step + 1, 4) : mistake.revision_step;
      const intervalDays = [1, 3, 7, 14, 30][nextStep];
      const nextDue = nextStep === 0 ? "2026-12-27T12:00:00Z" : nextStep === 1 ? "2026-12-29T12:00:00Z" : nextStep === 2 ? "2027-01-02T12:00:00Z" : nextStep === 3 ? "2027-01-09T12:00:00Z" : "2027-01-25T12:00:00Z";
      mistake.revision_step = nextStep;
      mistake.next_revision_due_at = nextDue;
      mistake.version += 1;
      mistake.updated_at = "2026-12-26T12:00:00Z";
      preparationWriteCounter += 1;
      const completion = { id: `revision-harness-write-${preparationWriteCounter}`, mistake_id: mistake.id, outcome: body.outcome, confidence, completed_at: "2026-12-26T12:00:00Z", interval_days: intervalDays, next_revision_due_at: nextDue, mistake_version: mistake.version };
      rememberPreparationWrite(req, `POST /me/prep/preparation/mistakes/${decodeURIComponent(completionMatch[1])}/revision-completions`, writeBody, completion);
      return respond(res, 201, completion);
   }

   // The mock-interview reads and writes (the mock-rounds contract amendment): the unified list derives
   // from the same rows the detail and the writes mutate, so a test never watches the screen disagree
   // with the seam. The legacy `/mock-sessions` table route stays the static read the older screen used.
   if (route === "/mock-interviews" && req.method === "GET") {
      if (prepUnifiedAbsent === "feature_off") return respond(res, 403, { code: "preparation_feature_disabled" });
      if (prepUnifiedAbsent === "missing") return respond(res, 404, { code: "not_found" });
      const caller = identityOf(req)?.user.id;
      const items = prepUnifiedItems(prepMixedRows.filter((row) => !row.owner || row.owner === caller), prepMockSessionRows);
      const limit = Math.min(Number(query.get("limit") ?? 25) || 25, 100);
      const offset = Number(query.get("offset") ?? 0) || 0;
      return respond(res, 200, { items: items.slice(offset, offset + limit), total: items.length, options: PREP_MOCKS.options });
   }
   if (route === "/mock-interview-content" && req.method === "GET") {
      if (empty) return respond(res, 200, { ...PREP_MOCK_CONTENT, ready_mocks: [], round_type_guidance: [] });
      return respond(res, 200, PREP_MOCK_CONTENT);
   }
   if (route === "/mixed-mocks" && req.method === "POST") {
      // The atomic create (contract §3): validate everything first, write parent and children in one piece
      // or nothing at all, start no clock. The harness models validation, not the choose-for-me resolution.
      if (!validWriteKey(req)) return respond(res, 422, { code: "invalid_idempotency_key" });
      const rounds = body?.rounds;
      if (!Array.isArray(rounds) || rounds.length < 1 || rounds.length > 8) return respond(res, 422, { code: "validation_error" });
      for (const round of rounds) {
         if (!["coding", "system_design", "low_level_design", "behavioral"].includes(round?.category)) return respond(res, 422, { code: "validation_error" });
         if (typeof round.duration_minutes !== "number" || round.duration_minutes < 5 || round.duration_minutes > 240) return respond(res, 422, { code: "validation_error" });
      }
      const replay = replayPreparationWrite(req, "POST /me/prep/preparation/mixed-mocks", body);
      if (replay?.conflict) return respond(res, 409, { code: "idempotency_conflict" });
      if (replay) return respond(res, replay.status, replay.body);
      preparationWriteCounter += 1;
      const id = `mixed-harness-write-${preparationWriteCounter}`;
      const row = {
         id,
         title: typeof body.title === "string" && body.title.trim() ? body.title.trim().slice(0, 80) : null,
         state: "configured",
         current_position: null,
         rounds: rounds.map((round, index) => ({ position: index + 1, mock_session_id: `${id}-r${index + 1}`, category: round.category, duration_minutes: round.duration_minutes, state: "pending", available: true, skipped_at: null })),
         created_at: "2026-12-25T12:00:00Z",
         updated_at: "2026-12-25T12:00:00Z",
         abandoned_at: null,
         version: 1,
      };
      prepMixedRows.push(row);
      const out = prepMixedOut(row);
      rememberPreparationWrite(req, "POST /me/prep/preparation/mixed-mocks", body, out);
      return respond(res, 201, out);
   }

   const mixedMatch = route.match(/^\/mixed-mocks\/([^/]+)$/);
   if (mixedMatch && req.method === "GET") {
      const row = prepMixedRows.find((candidate) => candidate.id === decodeURIComponent(mixedMatch[1]));
      if (!row || (row.owner && row.owner !== identityOf(req)?.user.id)) return respond(res, 404, { code: "not_found" });
      return respond(res, 200, prepMixedOut(row));
   }
   if (mixedMatch && req.method === "DELETE") {
      const row = prepMixedRows.find((candidate) => candidate.id === decodeURIComponent(mixedMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      if (Number(query.get("version")) !== row.version) return respond(res, 409, { code: "version_conflict", current_version: row.version });
      prepMixedRows.splice(prepMixedRows.indexOf(row), 1);
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }
   const mixedAbandonMatch = route.match(/^\/mixed-mocks\/([^/]+)\/abandon$/);
   if (mixedAbandonMatch && req.method === "POST") {
      const row = prepMixedRows.find((candidate) => candidate.id === decodeURIComponent(mixedAbandonMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      // Ending is idempotent in effect: re-ending an ended mock answers the same ended mock.
      if (row.state !== "abandoned") {
         row.state = "abandoned";
         row.abandoned_at = "2026-12-25T12:00:00Z";
         row.updated_at = "2026-12-25T12:00:00Z";
         row.current_position = null;
         for (const round of row.rounds) round.state = prepRoundStateForEnd(round.state);
         row.version += 1;
      }
      return respond(res, 200, prepMixedOut(row));
   }
   if (route === "/mock-lookback-lines" && req.method === "GET") {
      let rows = [...prepLookbackRows];
      const mixedId = query.get("mixed_mock_id");
      if (mixedId) rows = rows.filter((row) => row.mixed_mock_id === mixedId);
      const sessionId = query.get("mock_session_id");
      if (sessionId) rows = rows.filter((row) => row.mock_session_id === sessionId);
      const kind = query.get("kind");
      if (kind) rows = rows.filter((row) => row.kind === kind);
      rows.sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
      return respond(res, 200, { items: rows, total: rows.length });
   }
   if (route === "/mock-lookback-lines" && req.method === "POST") {
      // Writable only for a round that ran: completed, or stopped after starting.
      const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === body.mock_session_id));
      const round = parent?.rounds.find((candidate) => candidate.mock_session_id === body.mock_session_id);
      const ran = round ? round.state === "completed" || round.state === "abandoned" : false;
      if (!ran) return respond(res, 409, { code: "invalid_transition" });
      if (!body.text || !String(body.text).trim() || String(body.text).length > 200) return respond(res, 422, { code: "validation_error" });
      if (!["went_well", "to_fix", "try_next_time"].includes(body.kind)) return respond(res, 422, { code: "validation_error" });
      if (prepLookbackRows.filter((row) => row.mock_session_id === body.mock_session_id).length >= 50) return respond(res, 409, { code: "bound_reached" });
      const row = {
         id: `lookback-harness-${prepLookbackRows.length + 1}`,
         mock_session_id: body.mock_session_id,
         mixed_mock_id: parent.id,
         round_position: round.position,
         kind: body.kind,
         text: String(body.text).trim(),
         ticked: false,
         created_at: "2026-12-25T12:30:00Z",
         updated_at: "2026-12-25T12:30:00Z",
         version: 1,
      };
      prepLookbackRows.push(row);
      return respond(res, 200, { ...row });
   }
   const lookbackMatch = route.match(/^\/mock-lookback-lines\/([^/]+)$/);
   if (lookbackMatch && req.method === "PATCH") {
      const row = prepLookbackRows.find((candidate) => candidate.id === decodeURIComponent(lookbackMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      if (Number(body.version) !== row.version) return respond(res, 409, { code: "version_conflict", current_version: row.version });
      // The tick is the only patchable field — the words themselves are immutable once written.
      if (typeof body.ticked === "boolean") row.ticked = body.ticked;
      row.version += 1;
      row.updated_at = "2026-12-25T12:35:00Z";
      return respond(res, 200, { ...row });
   }
   if (lookbackMatch && req.method === "DELETE") {
      const row = prepLookbackRows.find((candidate) => candidate.id === decodeURIComponent(lookbackMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      if (Number(query.get("version")) !== row.version) return respond(res, 409, { code: "version_conflict", current_version: row.version });
      prepLookbackRows.splice(prepLookbackRows.indexOf(row), 1);
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }
   const roundSkipMatch = route.match(/^\/mixed-mocks\/([^/]+)\/rounds\/([0-9]+)\/skip$/);
   if (roundSkipMatch && req.method === "POST") {
      const row = prepMixedRows.find((candidate) => candidate.id === decodeURIComponent(roundSkipMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      const position = Number(roundSkipMatch[2]);
      const round = row.rounds.find((candidate) => candidate.position === position);
      if (!round) return respond(res, 404, { code: "not_found" });
      // The skip is idempotent in effect and otherwise only for the current pending round of an open mock.
      if (round.state === "skipped") return respond(res, 200, prepMixedOut(row));
      if (row.state === "abandoned" || row.current_position !== position || round.state !== "pending") return respond(res, 409, { code: "invalid_transition" });
      round.state = "skipped";
      round.skipped_at = "2026-12-25T12:00:00Z";
      // Nothing starts by itself: the next round becomes the current one only as a pending round.
      const next = row.rounds.find((candidate) => candidate.position > position && candidate.state === "pending");
      row.current_position = next ? next.position : null;
      if (!next) row.state = "completed";
      row.version += 1;
      row.updated_at = "2026-12-25T12:00:00Z";
      return respond(res, 200, prepMixedOut(row));
   }
   const sessionCompleteMatch = route.match(/^\/mock-sessions\/([^/]+)\/complete$/);
   if (sessionCompleteMatch && req.method === "POST") {
      const id = decodeURIComponent(sessionCompleteMatch[1]);
      const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === id));
      const round = parent?.rounds.find((candidate) => candidate.mock_session_id === id);
      const session = prepMockSessionRows.find((candidate) => candidate.id === id);
      if (!round && !session) return respond(res, 404, { code: "not_found" });
      const category = round?.category ?? session.category;
      if (category !== "coding" && category !== "behavioral") return respond(res, 409, { code: "invalid_transition" });
      if (round) {
         if (round.state === "completed") return respond(res, 200, { ...prepSessionForRound(round) });
         if (round.state !== "active") return respond(res, 409, { code: "invalid_transition" });
         round.state = "completed";
         // The next pending round becomes the current one — pending, never started by itself.
         const next = parent.rounds.find((candidate) => candidate.position > round.position && candidate.state === "pending");
         parent.current_position = next ? next.position : null;
         if (!next) parent.state = "completed";
         parent.version += 1;
         parent.updated_at = "2026-12-25T12:00:00Z";
         return respond(res, 200, { ...prepSessionForRound(round) });
      }
      if (session.status === "completed") return respond(res, 200, session);
      if (session.status !== "active") return respond(res, 409, { code: "invalid_transition" });
      session.status = "completed";
      session.completed_at = "2026-12-25T12:00:00Z";
      session.version += 1;
      return respond(res, 200, session);
   }
   const sessionAbandonMatch = route.match(/^\/mock-sessions\/([^/]+)\/abandon$/);
   if (sessionAbandonMatch && req.method === "POST") {
      const id = decodeURIComponent(sessionAbandonMatch[1]);
      const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === id));
      const round = parent?.rounds.find((candidate) => candidate.mock_session_id === id);
      const session = prepMockSessionRows.find((candidate) => candidate.id === id);
      if (!round && !session) return respond(res, 404, { code: "not_found" });
      if (round) {
         if (round.state !== "completed") {
            round.state = "abandoned";
            // Ending the round moves the current position to the next pending round, exactly as finishing does —
            // pending, never started by itself.
            const next = parent.rounds.find((candidate) => candidate.position > round.position && candidate.state === "pending");
            parent.current_position = next ? next.position : null;
            if (!next) parent.state = "completed";
            parent.version += 1;
            parent.updated_at = "2026-12-25T12:00:00Z";
         }
         return respond(res, 200, { ...prepSessionForRound(round) });
      }
      if (session.status === "completed") return respond(res, 409, { code: "invalid_transition" });
      if (session.status !== "abandoned") {
         session.status = "abandoned";
         session.abandoned_at = "2026-12-25T12:00:00Z";
         session.version += 1;
      }
      return respond(res, 200, session);
   }
   const sessionMatch = route.match(/^\/mock-sessions\/([^/]+)$/);
   if (sessionMatch && req.method === "GET") {
      const id = decodeURIComponent(sessionMatch[1]);
      const row = prepMockSessionRows.find((candidate) => candidate.id === id);
      if (row) return respond(res, 200, row);
      const round = prepMixedRows.flatMap((candidate) => candidate.rounds).find((candidate) => candidate.mock_session_id === id);
      if (!round) return respond(res, 404, { code: "not_found" });
      return respond(res, 200, prepSessionForRound(round));
   }
   if (sessionMatch && req.method === "DELETE") {
      const row = prepMockSessionRows.find((candidate) => candidate.id === decodeURIComponent(sessionMatch[1]));
      if (!row) return respond(res, 404, { code: "not_found" });
      if (Number(query.get("version")) !== row.version) return respond(res, 409, { code: "version_conflict", current_version: row.version });
      prepMockSessionRows.splice(prepMockSessionRows.indexOf(row), 1);
      res.writeHead(204, CORS);
      res.end();
      return undefined;
   }

   /* The round activation write seam (the mock-rounds contract amendment §4): the start calls activate the
      wrapper inside their own transaction. The harness mirrors the wire shape, not the server's reference
      validation: a pending wrapper goes active, the parent clock starts, and the refusal shapes are pinned —
      402 `subscription_required` on the question start (harness question IN-DSA-402) and on the behavioral
      create (harness wrapper id "mixed-harness-refusal"); the 422 field error belongs to the attempt create. */
   const activate = (sessionId) => {
      const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === sessionId));
      const round = parent?.rounds.find((candidate) => candidate.mock_session_id === sessionId);
      if (!round) return { error: [404, { code: "not_found" }] };
      if (round.state !== "pending") return { error: [409, { code: "invalid_transition" }] };
      round.state = "active";
      round.activated = true;
      if (parent.state === "configured") {
         parent.state = "active";
         parent.started = true;
      }
      parent.version += 1;
      parent.updated_at = "2026-12-25T12:30:00Z";
      return { parent, round };
   };
   const dsaStartMatch = route.match(/^\/dsa\/questions\/([^/]+)\/start$/);
   if (dsaStartMatch && req.method === "POST") {
      const questionId = decodeURIComponent(dsaStartMatch[1]);
      if (questionId === "IN-DSA-402") return respond(res, 402, { code: "subscription_required" });
      if (questionId === "IN-DSA-888" && !body.decision) {
         return respond(res, 200, { outcome: "choice_required", row: null, candidates: [{ row_id: "harness-row-1", url: "https://tracker.invalid/harness", title: "Harness tracker row", status: "solved", created_at: "2026-12-20T09:00:00Z" }] });
      }
      const sessionId = body.preparation_mock_session_id;
      if (sessionId) {
         const activated = activate(sessionId);
         if (activated.error) return respond(res, ...activated.error);
         return respond(res, 200, { outcome: body.decision === "link" ? "linked" : "created", row: { id: "harness-row-1", question_id: questionId, status: "attempted" }, candidates: [] });
      }
      return respond(res, 200, { outcome: "created", row: { id: "harness-row-1", question_id: questionId, status: "attempted" }, candidates: [] });
   }

   const table = {
      "/profile": prepProfileState,
      "/progress/goals": prepGoalState,
      "/progress": empty ? PREP_PROGRESS_EMPTY : PREP_PROGRESS,
      "/progress/skill-evidence": empty ? PREP_SKILL_EVIDENCE_EMPTY : PREP_SKILL_EVIDENCE,
      "/recommendations/next-problems": prepNextFor(identityOf(req), empty),
      "/plan": empty ? PREP_PLAN_EMPTY : PREP_PLAN,
      "/recent-resources": empty ? PREP_RECENT_EMPTY : PREP_RECENT,
      "/mistakes": mistakeList(query),
      "/revision-schedule": revisionList(),
      "/external-coding/problems": empty ? PREP_EXTERNAL_EMPTY : PREP_EXTERNAL,
      "/mock-sessions": empty ? PREP_MOCKS_EMPTY : PREP_MOCKS,
   };
   if (req.method !== "GET" || !(route in table)) return respond(res, 404, { code: "not_found" });
   return respond(res, 200, table[route]);
}

/** Test double of api-contract §15.3, §15.4 and §15.9: version 0 for no row, 409 on a mismatch, a visit that never bumps the version. */
function itemStateApi(req, res, path, body, query) {
   const [head, contentId, tail] = path.slice("/me/prep/".length).split("/");
   if (head === "practice-sessions" && req.method === "POST") {
      const sessionId = body.preparation_mock_session_id;
      // The behavioral refusal is the status-based one — the field-error shape belongs to the technical attempt route alone.
      if (sessionId === "mixed-harness-refusal") return respond(res, 402, { code: "subscription_required" });
      if (sessionId) {
         const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === sessionId));
         const round = parent?.rounds.find((candidate) => candidate.mock_session_id === sessionId);
         if (!round) return respond(res, 404, { code: "not_found" });
         if (round.state !== "pending") return respond(res, 409, { code: "invalid_transition" });
         round.state = "active";
         round.activated = true;
         if (parent.state === "configured") {
            parent.state = "active";
            parent.started = true;
         }
         parent.version += 1;
      }
      return respond(res, 200, { id: `harness-ps-${Date.now()}`, mission_id: null, mode: body.mode ?? "text", turns: [], debrief: null, version: 1, created_at: "2026-12-25T12:30:00Z", updated_at: "2026-12-25T12:30:00Z" });
   }
   if (head === "preparation") return preparationApi(req, res, path, body, query);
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
   // The recent list (api-contract §15.5, backend `list_recent`): the caller's rows with a last visit, newest
   // first, the same page shape as completed. The next-step reads need it exactly as the backend serves it.
   if (contentId === "recent" && req.method === "GET" && !tail) {
      const items = [...itemRows]
         .filter(([key, row]) => key.startsWith(`${user}|`) && row.last_visited_at)
         .map(([, row]) => row)
         .sort((a, b) => (b.last_visited_at < a.last_visited_at ? -1 : 1));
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


/* Synthetic B1 compare fixture: no real learner data. It lets the private compare screen render in a browser. */
const B1_EARLIER = "11111111-1111-4111-8111-111111111111";
const B1_LATER = "22222222-2222-4222-8222-222222222222";
const B1_FB1 = "44444444-4444-4444-8444-444444444444";
const B1_FB2 = "55555555-5555-4555-8555-555555555555";
const B1_ASSISTANCE = { authored_hints: 1, model_nudges: 0, interviewer_replies: 1, stage_checks: 0, clarification_reveals: 0, adaptive_followups: 0 };
const B1_REASONING = {
   states_choice: "present",
   links_to_requirement_or_assumption: "present",
   names_alternative: "partial",
   states_trade_off_cost: "partial",
   addresses_failure_or_operation: "not_applicable",
   adapts_to_changed_constraint: "not_applicable",
};
const b1Evaluation = (feedbackId, comment) => ({
   feedback_id: feedbackId,
   generation: 1,
   completeness: "complete",
   rubric_version: "harness-rubric-1",
   created_at: "2026-12-20T10:00:00Z",
   superseded: false,
   dimensions: [{ dimension_id: "rubric-architecture", display_label: "Splitting the harness system", dimension: "architecture", status: "assessed", level: "partly_shown", reasoning: B1_REASONING, evidence: [], support: "both", open_questions: [], comment }],
   overall: { strengths: [], next_steps: [] },
   ordered_next_steps: [],
   level_counts: { clearly_shown: 0, partly_shown: 1, not_yet_shown: 0, ambiguous: 0, unassessable: 0 },
   seniority_expectation: null,
   read_next: [],
   practice_next: [],
   assistance: B1_ASSISTANCE,
   evidence_provenance: { learner_sources: [], excluded_assistance_sources: [], excluded_non_evidence_sources: [], clarification_answers: [] },
   finished_over_time: false,
});
const b1Context = (id, submitted, feedbackId) => ({
   id,
   content_id: "problem.catalog-e2e-interaction",
   problem_title: "Harness problem: interaction fixture",
   category: "system_design",
   mode: "ai",
   practice_format: "guided",
   status: "evaluated",
   created_at: submitted,
   submitted_at: submitted,
   finished_over_time: false,
   final_evaluation: { feedback_id: feedbackId, generation: 1, completeness: "complete", created_at: submitted, assistance: B1_ASSISTANCE },
   self_review_updated_at: submitted,
});
const B1_COMPARISON = {
   schema: "in.practice-attempt-comparison/1",
   target_seniority: "senior",
   rubric_version: "harness-rubric-1",
   earlier_attempt: b1Context(B1_EARLIER, "2026-12-09T09:20:00Z", B1_FB1),
   later_attempt: b1Context(B1_LATER, "2026-12-21T09:20:00Z", B1_FB2),
   prior_exposure_recorded: true,
   skills: [{
      skill_label: "architecture",
      final_evaluation: { state: "not_comparable", reason: "evaluator_changed", counts: { stronger: 0, same: 0, weaker: 0, unclear: 0, not_comparable: 0 }, units: [] },
      self_review: { state: "stronger", reason: null, counts: { stronger: 1, same: 0, weaker: 0, unclear: 0, not_comparable: 0 }, units: [{ dimension_id: "rubric-architecture", display_label: "Splitting the harness system", earlier: { mark: "partly", present: true }, later: { mark: "met", present: true }, transition: "stronger" }] },
   }],
};
const B1_ATTEMPT_LIST = {
   items: [B1_COMPARISON.earlier_attempt, B1_COMPARISON.later_attempt].map((attempt) => ({ id: attempt.id, content_id: attempt.content_id, mode: attempt.mode, target_seniority: "senior", status: attempt.status, stages_done: 6, stages_total: 6, updated_at: attempt.submitted_at, submitted_at: attempt.submitted_at, rubric_version: "harness-rubric-1" })),
   next_cursor: null,
};
const B1_EVALUATION_RESULT = b1Evaluation(B1_FB2, "Later harness feedback comment.");
const b1AttemptDetail = (id, submitted, feedbackId) => ({
   id,
   content_id: "problem.catalog-e2e-interaction",
   category: "system_design",
   mode: "ai",
   target_seniority: "senior",
   status: "evaluated",
   spine: [],
   stages: [],
   diagram_version: 1,
   counters: { turns_used: 1, checks_used: 0, nudges_used: 0 },
   limits: { ai_attempts_remaining: null, window: null, resets_at: null, checks_max: null, turns_max: null, nudges_max: null },
   newer_content_available: false,
   evaluation: { state: "completed", completeness: "complete", feedback_id: feedbackId, error_code: null, retry: { allowed: false, remaining: 0 }, poll_after_seconds: null, updated_at: submitted },
   evaluation_waived: false,
   version: 4,
   created_at: submitted,
   updated_at: submitted,
   submitted_at: submitted,
   stage_work: [],
   challenge: null,
   revealed_clarifications: [],
   history: [{ event_id: "66666666-6666-4666-8666-666666666666", seq: 1, position: "design", kind: "hint_authored", text: "Synthetic authored hint", created_at: "2026-12-21T09:10:00Z" }],
   history_total: 1,
});
const B1_EARLIER_DETAIL = b1AttemptDetail(B1_EARLIER, "2026-12-09T09:20:00Z", B1_FB1);
const B1_LATER_DETAIL = b1AttemptDetail(B1_LATER, "2026-12-21T09:20:00Z", B1_FB2);
const B1_REFERENCE = {
   sections: [{
      kind: "reference_design",
      title: "Harness reference",
      body: [{
         type: "markdown",
         text: `### Harness sources\n\nA synthetic unbroken token exercises narrow widths: ${"alpha/".repeat(80)}\n\n[Harness guide](https://example.com/harness-reference-guide)\n\n| First column | Second column | Third column | Fourth column |\n| --- | --- | --- | --- |\n| alphabetically ordinary | benchmarking ordinary | configuration ordinary | deterministically ordinary |\n| estimation ordinary | factorization ordinary | granularity ordinary | \`codealphabet\` ordinary |`,
      }],
   }],
   plan: "premium",
   rubric: [{
      dimension_id: "rubric-architecture",
      title: "Splitting the harness system",
      stage: "design",
      bar: [],
      strong_evidence: [],
      weak_evidence: [],
      self_review: { dimension_id: "rubric-architecture", mark: "met", note: null, version: 1 },
   }],
};
const B1_DIAGRAM = { version: 1, graph: { schema: "in.arch-graph/1", nodes: [], edges: [], boundaries: [] }, layout: null, graph_hash: "synthetic-graph", topology_hash: "synthetic-topology", structure_findings: [], tombstones: [] };
const practiceBodies = new WeakMap();
function practiceBodyOf(req) {
   return practiceBodies.get(req) ?? {};
}
function practiceApi(req, res, path) {
   if (!identityOf(req)) return respond(res, 401, { detail: "Not authenticated", code: "unauthenticated" });
   if (req.method === "POST" && !practiceBodies.has(req)) {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      return void req.on("end", () => {
         try {
            practiceBodies.set(req, raw ? JSON.parse(raw) : {});
         } catch {
            practiceBodies.set(req, {});
         }
         practiceApi(req, res, path);
      });
   }
   if (req.method === "GET" && path === "/me/practice/capability") return respond(res, 200, { practice_available: true, practice_ready: true, ai_available: true, voice_available: false, plan: "premium", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null, seniorities: ["junior", "mid", "senior"] });
   if (req.method === "GET" && path === "/me/practice/consent") return respond(res, 200, { practice_data: { state: "accepted", required_version: "2026-11-26", accepted_version: "2026-11-26", accepted_at: "2026-12-25T09:00:00Z", withdrawn_at: null }, practice_ai: { state: "accepted", required_version: "practice-ai-v1", accepted_version: "practice-ai-v1", accepted_at: "2026-12-25T09:00:00Z", withdrawn_at: null } });
   if (req.method === "GET" && path === "/me/practice/preference") return respond(res, 200, { default_seniority: "mid", version: 1 });
   if (req.method === "POST" && path === "/me/practice/attempts") {
      const sessionId = practiceBodyOf(req)?.preparation_mock_session_id;
      if (sessionId === "mixed-harness-refusal") return respond(res, 422, { code: "validation_error", detail: "validation", fields: [{ field: "preparation_mock_session_id", reason: "subscription_required" }] });
      if (sessionId) {
         const parent = prepMixedRows.find((candidate) => candidate.rounds.some((round) => round.mock_session_id === sessionId));
         const round = parent?.rounds.find((candidate) => candidate.mock_session_id === sessionId);
         if (round && round.state === "pending") {
            round.state = "active";
            round.activated = true;
            if (parent.state === "configured") {
               parent.state = "active";
               parent.started = true;
            }
            parent.version += 1;
         }
      }
      return respond(res, 200, { id: "harness-attempt-1", content_id: practiceBodyOf(req)?.content_id ?? "", category: "system_design", mode: "self", target_seniority: practiceBodyOf(req)?.target_seniority ?? "mid", status: "active", spine: [], stages: [], diagram_version: 0, counters: { turns_used: 0, checks_used: 0, nudges_used: 0, hints_used: 0 }, limits: { ai_attempts_remaining: null, window: null, resets_at: null, checks_max: null, turns_max: null, nudges_max: null }, newer_content_available: false, evaluation: null, evaluation_waived: false, version: 1, created_at: "2026-12-25T12:30:00Z", updated_at: "2026-12-25T12:30:00Z", submitted_at: null });
   }
   // The stopped-drawing capture of the harness source attempt (§12): a synthetic two-node drawing, never
   // a real problem's content. Continuation copies it into a separate new attempt under one idempotent write.
   if (req.method === "GET" && path === "/me/practice/attempts/harness-attempt-source/mock-round-drawing") {
      return respond(res, 200, {
         attempt_id: "harness-attempt-source",
         captured_at: "2026-12-25T09:45:00Z",
         capture_reason: "mock_round_end",
         graph: {
            schema: "in.arch-graph/1",
            nodes: [
               { id: "n_0000000000000000000000000A", type: "service", subtype: null, label: "Harness service", explanation: "", boundary: null },
               { id: "n_0000000000000000000000000C", type: "database", subtype: null, label: "Harness store", explanation: "", boundary: null },
            ],
            edges: [{ id: "e_0000000000000000000000000B", from: "n_0000000000000000000000000A", to: "n_0000000000000000000000000C", kind: "request", tag: "", explanation: "" }],
            boundaries: [],
         },
         layout: { schema: "in.arch-layout/1", nodes: { n_0000000000000000000000000A: { x: 40, y: 60, w: 140, h: 56 }, n_0000000000000000000000000C: { x: 320, y: 60, w: 124, h: 72 } }, edges: {} },
         tombstones: [],
         graph_hash: "harness-graph-hash",
         topology_hash: "harness-topology-hash",
      });
   }
   if (req.method === "POST" && path === "/me/practice/attempts/harness-attempt-source/mock-round-drawing/continue") {
      return respond(res, 201, {
         copied_from_attempt_id: "harness-attempt-source",
         attempt: { id: "harness-attempt-copy", content_id: "harness-content", category: "system_design", mode: "self", target_seniority: "mid", status: "active", spine: [], stages: [], diagram_version: 0, counters: { turns_used: 0, checks_used: 0, nudges_used: 0, hints_used: 0 }, limits: { ai_attempts_remaining: null, window: null, resets_at: null, checks_max: null, turns_max: null, nudges_max: null }, newer_content_available: false, evaluation: null, evaluation_waived: false, version: 1, created_at: "2026-12-25T12:30:00Z", updated_at: "2026-12-25T12:30:00Z", submitted_at: null },
      });
   }
   if (req.method === "GET" && path === "/me/practice/attempts") return respond(res, 200, B1_ATTEMPT_LIST);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_EARLIER}`) return respond(res, 200, B1_EARLIER_DETAIL);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}`) return respond(res, 200, B1_LATER_DETAIL);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}/reference`) return respond(res, 200, B1_REFERENCE);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}/evaluation/result`) return respond(res, 200, B1_EVALUATION_RESULT);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}/diagram`) return respond(res, 200, B1_DIAGRAM);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_EARLIER}/comparisons/${B1_LATER}`) return respond(res, 200, B1_COMPARISON);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}/comparisons/${B1_EARLIER}`) return respond(res, 200, B1_COMPARISON);
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_EARLIER}/evaluations/${B1_FB1}`) return respond(res, 200, b1Evaluation(B1_FB1, "Earlier harness feedback comment."));
   if (req.method === "GET" && path === `/me/practice/attempts/${B1_LATER}/evaluations/${B1_FB2}`) return respond(res, 200, b1Evaluation(B1_FB2, "Later harness feedback comment."));
   return respond(res, 404, { detail: "Not found", code: "not_found" });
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
   if (path === "/__prep-activation" && req.method === "PUT") {
      // The activation journeys' own reseed: only the owner-scoped rows return to their seed state, nothing else.
      for (const seedRow of PREP_MIXED_ACTIVATION) {
         const index = prepMixedRows.findIndex((row) => row.id === seedRow.id);
         if (index >= 0) prepMixedRows[index] = clone(seedRow);
         else prepMixedRows.push(clone(seedRow));
      }
      return respond(res, 200, { reseeded: PREP_MIXED_ACTIVATION.length });
   }
   if (path === "/__preparation" && req.method === "PUT") {
      preparationMode = ["ok", "empty", "unavailable", "unified-off", "unified-missing"].includes(query.get("mode")) ? query.get("mode") : "ok";
      // unified-off / unified-missing script the deployments where the unified list cannot exist:
      // the gate answers preparation_feature_disabled, or the tables are absent and the route 404s.
      // Everything else reads as mode ok — the legacy single-mock table keeps answering either way.
      prepUnifiedAbsent = preparationMode === "unified-off" ? "feature_off" : preparationMode === "unified-missing" ? "missing" : null;
      if (preparationMode === "unified-off" || preparationMode === "unified-missing") preparationMode = "ok";
      preparationPre051 = query.get("drafts") === "pre051";
      seedFlashcardRows();
      resetPreparationState();
      return respond(res, 200, { mode: preparationMode, drafts: preparationPre051 ? "pre051" : "current" });
   }
   if (path.startsWith("/me/practice/")) return practiceApi(req, res, path);
   if (path.startsWith("/me/prep/")) {
      let raw = "";
      req.on("data", (chunk) => (raw += chunk));
      return void req.on("end", () => itemStateApi(req, res, path, raw ? JSON.parse(raw) : {}, query));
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

// Startup seeds the same rows the mode reset does, so a harness never depends on a PUT to be production-shaped.
seedFlashcardRows();
api.listen(apiPort, HOST);
if (authPort) auth.listen(authPort, HOST);
