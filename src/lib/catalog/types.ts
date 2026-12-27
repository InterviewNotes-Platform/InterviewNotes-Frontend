/** Wire types for the backend `/catalog` item endpoints (backend `app/routers/catalog.py`). */

export type CatalogItemType = "knowledge" | "lesson" | "problem";
export type CatalogAccess = "free" | "premium";
/** Git-owned classification within a type: Knowledge or Problem values, `null` for a Lesson. */
export type CatalogCategory =
   | "concept"
   | "term"
   | "technology"
   | "research"
   | "pattern"
   | "quick_reference"
   | "system_design"
   | "ml_system_design"
   | "low_level_design";

export interface CatalogMeta {
   id: string;
   type: CatalogItemType;
   slug: string;
   title: string;
   summary: string;
   tags: string[];
   category: CatalogCategory | null;
   difficulty: "easy" | "medium" | "hard" | null;
   level: "foundational" | "intermediate" | "advanced" | null;
   access: CatalogAccess;
}

/** A Track item's public outline entry; `primary` is true when this Track is the item's home. Newer backends include its public summary. */
export interface CatalogOutlineEntry {
   id: string;
   type: CatalogItemType;
   slug: string;
   title: string;
   /** Public summary in the bounded Track outline; absent from an older backend. */
   summary?: string;
   access: CatalogAccess;
   primary: boolean;
}

export interface CatalogModule {
   key: string;
   title: string;
   position: number;
   items: CatalogOutlineEntry[];
}

/** A Track and its outline: modules, then their items, in the order the API returns them. */
export interface CatalogTrack {
   id: string;
   slug: string;
   title: string;
   summary: string;
   modules: CatalogModule[];
}

/** A Track as `GET /catalog/tracks` lists it: no outline, so no module or item counts. */
export interface CatalogTrackSummary {
   id: string;
   slug: string;
   title: string;
   summary: string;
}

/** Every published Track, ordered by id. The list is not paginated. */
export interface CatalogTrackList {
   tracks: CatalogTrackSummary[];
}

/** The filters this client sends. The backend also accepts `category=` (P1-T27); not exposed here, as the Knowledge explorer groups by `CatalogMeta.category` instead. */
export interface CatalogItemListParams {
   type?: CatalogItemType;
   tag?: string;
   difficulty?: NonNullable<CatalogMeta["difficulty"]>;
   level?: NonNullable<CatalogMeta["level"]>;
   access?: CatalogAccess;
   /** A Track slug; `module` narrows it to one of that Track's module keys. */
   track?: string;
   module?: string;
   limit?: number;
   /** The `next_cursor` of the previous page, passed back untouched. */
   cursor?: string;
}

/** One page of public metadata ordered by id; `next_cursor` is null on the last page. */
export interface CatalogItemPage {
   items: CatalogMeta[];
   next_cursor: string | null;
}

/** Where an item sits in one Track; `primary` marks its home Track. */
export interface CatalogPlacement {
   track: string;
   module: string;
   position: number;
   primary: boolean;
}

/** An item's graph neighbours as public metadata, grouped by relation name, plus its placements. */
export interface CatalogRelated {
   id: string;
   relations: Record<string, CatalogMeta[]>;
   placements: CatalogPlacement[];
   /** The placed Tracks' public outlines in newer backends; absent from an older backend, which the client reads one Track at a time from. */
   tracks?: CatalogTrack[];
}

export interface CatalogBody {
   format: "markdown@1";
   text: string;
}

export interface CatalogHeading {
   id: string;
   level: number;
   text: string;
   /** True when `id` is an identifier the author wrote as a trailing `{#id}`; `text` excludes it. Absent from an older backend: treat as false. */
   authored?: boolean;
}

/** A Problem section's link to another section: `target` is null exactly when it is withheld from this caller. */
export interface CatalogSectionLink {
   target: string | null;
   withheld: boolean;
}

export interface CatalogSection {
   id: string;
   type: string;
   title: string | null;
   body: CatalogBody;
   /** A spine position id, or null. Absent from an older backend: treat as null. Unknown ids are legal. */
   spine_position?: string | null;
   /** Absent from an older backend: treat as null. */
   link?: CatalogSectionLink | null;
   /** Absent from an older backend: treat as null. Unknown values are legal. */
   dimension?: string | null;
   /** Reading-depth amendment §3: `essentials`, `depth` or `reference`, absent on an older backend or where the
       type default applies. Presentation metadata only — an unknown future value is ignored, never malformed. */
   depth?: string | null;
}

/**
 * One X-3 locked-part disclosure entry (reading-depth amendment §2.2): presence, titles and an approximate size of
 * the sections withheld from this caller at one spine position — never their text, type or exact count of words.
 * `section_titles` elements are the authored titles exactly as written, or null where a section has none.
 */
export interface CatalogLockedParts {
   spine_position: string | null;
   section_count: number;
   approx_words: number;
   section_titles: (string | null)[];
}

/**
 * One entry of a Problem's spine, in the order the backend sent it. `withheld` is a boolean for an
 * interview stage and null for a review surface.
 */
export interface CatalogSpineEntry {
   position: string;
   kind: "interview_stage" | "review_surface";
   withheld: boolean | null;
}

/** Metadata plus what this caller may read: a Lesson's body, or a Knowledge/Problem's sections. */
export interface CatalogItem extends CatalogMeta {
   body: CatalogBody | null;
   headings: CatalogHeading[];
   sections: CatalogSection[];
   /** True when premium sections were left out for this caller. */
   sections_withheld: boolean;
   /** The X-3 disclosure of what was withheld, grouped by spine position. Absent from an older backend: treat as an
       empty array — the plain withheld note renders exactly as before. */
   locked_parts?: CatalogLockedParts[];
   /** A Problem's spine. Null for a Lesson or Knowledge item; absent from an older backend: treat as no spine. */
   spine?: CatalogSpineEntry[] | null;
   /** Present only in the bundled reader-page response of a newer backend; absent from the ordinary item endpoint. */
   related?: CatalogRelated;
   /**
    * The served interaction payloads of the shared learning contract v0, when a newer backend publishes them:
    * an ARRAY, one element per figure — at most one for a Problem, up to four for a Lesson/Knowledge item,
    * ordered by fallback-anchor document order with interaction_id as tie-breaker. Absence or an empty array
    * means static Markdown only. Untrusted input: read only through the defensive narrowing in
    * `components/learning/architectureView`, which treats anything unrecognized as absent.
    */
   educational_interactions?: unknown;
}

/**
 * - `unauthenticated` premium, no session (401)
 * - `unentitled`      premium, signed in without entitlement (402)
 * - `notFound`        unknown, unpublished, or catalog disabled (404)
 * - `retired`         the item was retired (410)
 * - `unavailable`     `transport`: API unreachable or unconfigured; `upstream`: API 5xx or an
 *                     unexpected status; `malformed`: a 2xx body this client cannot safely render
 */
export type CatalogResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "unentitled" }
   | { status: "notFound" }
   | { status: "retired" }
   | { status: "unavailable"; cause: "transport" | "upstream" | "malformed" };
