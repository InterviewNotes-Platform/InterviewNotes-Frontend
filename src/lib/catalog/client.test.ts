import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getSession = vi.fn();
vi.mock("@/lib/supabase/server", () => ({
   createClient: async () => ({ auth: { getSession } }),
}));

const revalidateTag = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ revalidateTag }));

import { CATALOG_READ_TIMEOUT_MS, forgetLastGoodPublicCopies, getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogItems, listCatalogTracks } from "./client";
import { snapshotStore } from "./snapshot";

const META = {
   id: "lesson.dynamic-batching",
   type: "lesson",
   slug: "dynamic-batching",
   title: "Synthetic Lesson",
   summary: "Synthetic test fixture",
   tags: [],
   category: null,
   difficulty: "medium",
   level: null,
   access: "premium",
};

const LESSON = {
   ...META,
   body: { format: "markdown@1", text: "Synthetic prose." },
   headings: [],
   sections: [],
   sections_withheld: false,
};

const KNOWLEDGE = {
   ...META,
   id: "knowledge.rag",
   type: "knowledge",
   slug: "rag",
   access: "free",
   category: "concept",
   body: null,
   headings: [],
   sections: [
      { id: "definition", type: "definition", title: null, body: { format: "markdown@1", text: "Synthetic definition." } },
   ],
   sections_withheld: true,
};

function reply(status: number, body: unknown = {}) {
   return new Response(JSON.stringify(body), { status });
}

const fetchMock = vi.fn();

beforeEach(() => {
   revalidateTag.mockReset();
   process.env.API_URL = "https://api.test/";
   getSession.mockResolvedValue({ data: { session: null } });
   fetchMock.mockResolvedValue(reply(200, LESSON));
   vi.stubGlobal("fetch", fetchMock);
   vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
   vi.unstubAllGlobals();
   vi.restoreAllMocks();
   fetchMock.mockReset();
   getSession.mockReset();
   forgetLastGoodPublicCopies();
});

describe("getCatalogItem success", () => {
   it("returns a lesson body as ok", async () => {
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "ok", data: LESSON });
   });

   it("returns sections and the withheld flag for a Knowledge item", async () => {
      fetchMock.mockResolvedValue(reply(200, KNOWLEDGE));
      const result = await getCatalogItem("knowledge", "rag");
      expect(result).toEqual({ status: "ok", data: KNOWLEDGE });
   });
});

describe("getCatalogItem bundled reader-page read", () => {
   const RELATED = { id: META.id, relations: {}, placements: [], tracks: [] };

   it("accepts the X-3 locked_parts field, treats its absence as empty and refuses a wrong shape", async () => {
      const locked = { spine_position: "reference_solution", section_count: 2, approx_words: 700, section_titles: ["Reference design", null] };
      // A well-formed field survives exactly.
      fetchMock.mockResolvedValueOnce(reply(200, { ...LESSON, sections_withheld: true, locked_parts: [locked] }));
      const first = await getCatalogItem("lesson", "dynamic-batching");
      expect(first).toMatchObject({ status: "ok", data: { locked_parts: [locked] } });
      // Absence is an older backend: the item parses and the field stays undefined.
      fetchMock.mockResolvedValueOnce(reply(200, LESSON));
      const second = await getCatalogItem("lesson", "dynamic-batching");
      expect(second.status).toBe("ok");
      expect(second.status === "ok" && "locked_parts" in second.data).toBe(false);
      // A titles array shorter than the count, a small approx_words or a body-carrying extra field shape refuse the item.
      // The well-formed reads above stored their copies; the malformed readings are about what the API answered,
      // so the store is emptied first — a malformed answer with a copy held is exactly the serve-on-failure case.
      await forgetLastGoodPublicCopies();
      for (const bad of [
         { ...locked, section_titles: ["Reference design"] },
         { ...locked, approx_words: 40 },
         { ...locked, section_titles: [42] },
      ]) {
         fetchMock.mockResolvedValueOnce(reply(200, { ...LESSON, sections_withheld: true, locked_parts: [bad] }));
         const result = await getCatalogItem("lesson", "dynamic-batching");
         expect(result.status).toBe("unavailable");
      }
   });

   it("uses `/page` once when the backend returns the authorized item and related payload", async () => {
      const bundled = { ...LESSON, related: RELATED };
      fetchMock.mockResolvedValue(reply(200, bundled));

      expect(await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true })).toEqual({ status: "ok", data: bundled });
      expect(fetchMock).toHaveBeenCalledTimes(1);
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/catalog/items/lesson/dynamic-batching/page");
      expect(fetchMock.mock.calls[0][1].cache).toBe("no-store");
   });

   it("falls back to the ordinary item read only after `/page` itself is missing", async () => {
      fetchMock.mockResolvedValueOnce(reply(404)).mockResolvedValueOnce(reply(200, LESSON));

      expect(await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true })).toEqual({ status: "ok", data: LESSON });
      expect(fetchMock.mock.calls.map(([url]) => url)).toEqual([
         "https://api.test/catalog/items/lesson/dynamic-batching/page",
         "https://api.test/catalog/items/lesson/dynamic-batching",
      ]);
   });

   it.each([401, 402, 410])("does not retry the item after the bundled read's access/publication answer %i", async (code) => {
      fetchMock.mockResolvedValue(reply(code));

      await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true });

      expect(fetchMock).toHaveBeenCalledTimes(1);
   });

   it("fails closed rather than falling back when the bundled related payload is malformed", async () => {
      fetchMock.mockResolvedValue(reply(200, { ...LESSON, related: { id: 3 } }));

      expect(await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true })).toEqual({
         status: "unavailable",
         cause: "malformed",
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
   });
});

describe("getCatalogItem request", () => {
   it("calls only the item endpoint, with no query string or Git selector", async () => {
      await getCatalogItem("lesson", "dynamic-batching");
      const [url] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/lesson/dynamic-batching");
      expect(url).not.toContain("?");
   });

   it("encodes the slug so it cannot change the path", async () => {
      await getCatalogItem("lesson", "../tracks?branch=main");
      const [url] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/lesson/..%2Ftracks%3Fbranch%3Dmain");
   });

   it("sends the session token and never caches a signed-in read", async () => {
      getSession.mockResolvedValue({ data: { session: { access_token: "tok" } } });
      await getCatalogItem("lesson", "dynamic-batching");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers).toEqual({ Authorization: "Bearer tok" });
      expect(init.cache).toBe("no-store");
      expect(init.next).toBeUndefined();
   });

   it("sends no credentials and never caches the item body when signed out (F-1)", async () => {
      await getCatalogItem("lesson", "dynamic-batching");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers).toEqual({});
      expect(init.cache).toBe("no-store");
      expect(init.next).toBeUndefined();
   });

   it("treats an unreadable session as signed out", async () => {
      getSession.mockRejectedValue(new Error("supabase down"));
      await getCatalogItem("lesson", "dynamic-batching");
      expect(fetchMock.mock.calls[0][1].headers).toEqual({});
   });
});

describe("getCatalogItem backend states", () => {
   it.each([
      [401, { status: "unauthenticated" }],
      [402, { status: "unentitled" }],
      [404, { status: "notFound" }],
      [410, { status: "retired" }],
   ])("maps HTTP %i", async (code, expected) => {
      fetchMock.mockResolvedValue(reply(code, { detail: { id: "lesson.x", status: "retired" } }));
      expect(await getCatalogItem("lesson", "x")).toEqual(expected);
   });

   it.each([500, 502, 503])("maps HTTP %i to unavailable/upstream without leaking the body", async (code) => {
      fetchMock.mockResolvedValue(reply(code, { detail: "postgres://secret@internal" }));
      const result = await getCatalogItem("lesson", "x");
      expect(result).toEqual({ status: "unavailable", cause: "upstream" });
      expect(JSON.stringify(result)).not.toContain("secret");
   });

   it("maps a network failure to unavailable/transport", async () => {
      fetchMock.mockRejectedValue(new TypeError("fetch failed"));
      expect(await getCatalogItem("lesson", "x")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("maps a missing API_URL to unavailable/transport without calling out", async () => {
      delete process.env.API_URL;
      expect(await getCatalogItem("lesson", "x")).toEqual({ status: "unavailable", cause: "transport" });
      expect(fetchMock).not.toHaveBeenCalled();
   });

   it("refuses a 2xx body that is not JSON", async () => {
      fetchMock.mockResolvedValue(new Response("<html>", { status: 200 }));
      expect(await getCatalogItem("lesson", "x")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("refuses a 2xx body of the wrong shape", async () => {
      fetchMock.mockResolvedValue(reply(200, { id: "lesson.x" }));
      expect(await getCatalogItem("lesson", "x")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("refuses a body format it cannot render instead of showing it raw", async () => {
      fetchMock.mockResolvedValue(reply(200, { ...LESSON, body: { format: "blocks@1", text: "x" } }));
      expect(await getCatalogItem("lesson", "x")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it("refuses a section body format it cannot render", async () => {
      const section = { ...KNOWLEDGE.sections[0], body: { format: "blocks@1", text: "x" } };
      fetchMock.mockResolvedValue(reply(200, { ...KNOWLEDGE, sections: [section] }));
      expect(await getCatalogItem("knowledge", "rag")).toEqual({ status: "unavailable", cause: "malformed" });
   });
});

const MALFORMED = { status: "unavailable", cause: "malformed" };
function without(value: object, key: string) {
   return Object.fromEntries(Object.entries(value).filter(([name]) => name !== key));
}

const NO_TYPE = without(LESSON, "type");
const NO_SUMMARY = without(LESSON, "summary");
const NO_WITHHELD = without(LESSON, "sections_withheld");
const SECTION = KNOWLEDGE.sections[0];

describe("malformed 2xx payloads are rejected", () => {
   it.each<[string, unknown]>([
      ["missing type", NO_TYPE],
      ["unknown type", { ...LESSON, type: "track" }],
      ["missing summary", NO_SUMMARY],
      ["non-string tag", { ...LESSON, tags: ["ok", 1] }],
      ["tags not an array", { ...LESSON, tags: "ok" }],
      ["invalid difficulty", { ...LESSON, difficulty: "impossible" }],
      ["invalid level", { ...LESSON, level: "expert" }],
      ["missing category", without(LESSON, "category")],
      ["non-string category", { ...LESSON, category: 3 }],
      ["category outside the vocabulary", { ...LESSON, category: "gadget" }],
      ["a type name is not a category", { ...LESSON, category: "knowledge" }],
      ["missing sections_withheld", NO_WITHHELD],
      ["non-boolean sections_withheld", { ...LESSON, sections_withheld: "no" }],
      ["heading without id", { ...LESSON, headings: [{ level: 2, text: "T" }] }],
      ["heading with string level", { ...LESSON, headings: [{ id: "t", level: "2", text: "T" }] }],
      ["heading without text", { ...LESSON, headings: [{ id: "t", level: 2 }] }],
      ["heading that is not an object", { ...LESSON, headings: ["t"] }],
      ["section without id", { ...KNOWLEDGE, sections: [{ ...SECTION, id: undefined }] }],
      ["section without type", { ...KNOWLEDGE, sections: [{ ...SECTION, type: undefined }] }],
      ["section with non-string title", { ...KNOWLEDGE, sections: [{ ...SECTION, title: 5 }] }],
      ["section with missing title", { ...KNOWLEDGE, sections: [without(SECTION, "title")] }],
      ["section without body", { ...KNOWLEDGE, sections: [{ ...SECTION, body: undefined }] }],
      ["section that is not an object", { ...KNOWLEDGE, sections: [null] }],
      ["lesson body with unsupported format", { ...LESSON, body: { format: "blocks@1", text: "x" } }],
      ["lesson body without text", { ...LESSON, body: { format: "markdown@1" } }],
      ["section body with unsupported format", { ...KNOWLEDGE, sections: [{ ...SECTION, body: { format: "html", text: "x" } }] }],
      ["an array", []],
      ["null", null],
   ])("item: %s", async (_name, payload) => {
      fetchMock.mockResolvedValue(reply(200, payload));
      expect(await getCatalogItem("lesson", "x")).toEqual(MALFORMED);
   });

   it.each<[string, unknown]>([
      ["missing type", NO_TYPE],
      ["missing summary", NO_SUMMARY],
      ["invalid tags element", { ...META, tags: [null] }],
      ["invalid difficulty", { ...META, difficulty: "trivial" }],
      ["invalid level", { ...META, level: "guru" }],
      ["invalid access", { ...META, access: "gold" }],
   ])("meta: %s", async (_name, payload) => {
      fetchMock.mockResolvedValue(reply(200, payload));
      expect(await getCatalogItemMeta("lesson", "x")).toEqual(MALFORMED);
   });

   it("still accepts every valid enum value and null difficulty/level", async () => {
      for (const difficulty of ["easy", "medium", "hard", null]) {
         for (const level of ["foundational", "intermediate", "advanced", null]) {
            fetchMock.mockResolvedValueOnce(reply(200, { ...LESSON, difficulty, level }));
            expect((await getCatalogItem("lesson", "x")).status).toBe("ok");
         }
      }
   });
});

describe("getCatalogItemMeta", () => {
   it("returns public metadata without reading the session", async () => {
      fetchMock.mockResolvedValue(reply(200, META));
      expect(await getCatalogItemMeta("lesson", "dynamic-batching")).toEqual({ status: "ok", data: META });
      expect(getSession).not.toHaveBeenCalled();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/lesson/dynamic-batching/meta");
      expect(init.headers).toEqual({});
   });

   it("carries a Knowledge category in the metadata", async () => {
      const meta = { ...META, id: "knowledge.rag", type: "knowledge", slug: "rag", category: "technology" };
      fetchMock.mockResolvedValue(reply(200, meta));
      expect(await getCatalogItemMeta("knowledge", "rag")).toEqual({ status: "ok", data: meta });
   });

   it("maps not found and retired", async () => {
      fetchMock.mockResolvedValueOnce(reply(404)).mockResolvedValueOnce(reply(410));
      expect(await getCatalogItemMeta("lesson", "x")).toEqual({ status: "notFound" });
      expect(await getCatalogItemMeta("lesson", "x")).toEqual({ status: "retired" });
   });
});

describe("getCatalogTrack", () => {
   const TRACK = { id: "track.llm-platform", slug: "llm-platform", title: "Synthetic Track", summary: "Synthetic summary", modules: [] };

   it("calls the public track endpoint without reading the session", async () => {
      fetchMock.mockResolvedValue(reply(200, TRACK));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      expect(getSession).not.toHaveBeenCalled();
      const [url, init] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/tracks/llm-platform");
      expect(init.headers).toEqual({});
   });

   it("maps not found, retired and an unusable body", async () => {
      fetchMock
         .mockResolvedValueOnce(reply(404))
         .mockResolvedValueOnce(reply(410))
         .mockResolvedValueOnce(reply(200, { id: "track.x" }));
      expect(await getCatalogTrack("x")).toEqual({ status: "notFound" });
      expect(await getCatalogTrack("x")).toEqual({ status: "retired" });
      expect(await getCatalogTrack("x")).toEqual({ status: "unavailable", cause: "malformed" });
   });
});

describe("getCatalogTrack outline", () => {
   const ENTRY = { id: "lesson.a", type: "lesson", slug: "a", title: "A", access: "free", primary: true };
   const TRACK = {
      id: "track.t",
      slug: "t",
      title: "T",
      summary: "",
      modules: [{ key: "m2", title: "Second", position: 1, items: [ENTRY] }, { key: "m1", title: "First", position: 0, items: [] }],
   };

   it("returns modules and entries in the order the API sent them", async () => {
      fetchMock.mockResolvedValue(reply(200, TRACK));
      const result = await getCatalogTrack("t");
      expect(result).toEqual({ status: "ok", data: TRACK });
      expect(result.status === "ok" && result.data.modules.map((m) => m.key)).toEqual(["m2", "m1"]);
   });

   it("accepts an outline entry summary, and a malformed one is answered by the fresh copy the success stored", async () => {
      fetchMock
         .mockResolvedValueOnce(reply(200, { ...TRACK, modules: [{ key: "m", title: "M", position: 0, items: [{ ...ENTRY, summary: "Embedded." }] }] }))
         .mockResolvedValueOnce(reply(200, { ...TRACK, modules: [{ key: "m", title: "M", position: 0, items: [{ ...ENTRY, summary: 3 }] }] }));
      expect((await getCatalogTrack("t")).status).toBe("ok");
      // The malformed answer is upstream-broken: the stored copy is served for up to an hour rather than nothing (N8).
      expect((await getCatalogTrack("t")).status).toBe("ok");
   });

   it("refuses a malformed outline entry when no copy is held", async () => {
      fetchMock.mockResolvedValue(reply(200, { ...TRACK, modules: [{ key: "m", title: "M", position: 0, items: [{ ...ENTRY, summary: 3 }] }] }));
      expect(await getCatalogTrack("t")).toEqual({ status: "unavailable", cause: "malformed" });
   });

   it.each<[string, unknown]>([
      ["no modules array", { ...TRACK, modules: undefined }],
      ["a module without a key", { ...TRACK, modules: [{ title: "x", position: 0, items: [] }] }],
      ["a module with non-array items", { ...TRACK, modules: [{ key: "m", title: "x", position: 0, items: {} }] }],
      ["an entry with an unknown type", { ...TRACK, modules: [{ key: "m", title: "x", position: 0, items: [{ ...ENTRY, type: "course" }] }] }],
      ["an entry with an unknown access value", { ...TRACK, modules: [{ key: "m", title: "x", position: 0, items: [{ ...ENTRY, access: "gold" }] }] }],
      ["an entry without a primary flag", { ...TRACK, modules: [{ key: "m", title: "x", position: 0, items: [{ ...ENTRY, primary: "yes" }] }] }],
   ])("refuses %s", async (_name, payload) => {
      fetchMock.mockResolvedValue(reply(200, payload));
      expect(await getCatalogTrack("t")).toEqual({ status: "unavailable", cause: "malformed" });
   });
});

describe("getCatalogRelated", () => {
   const RELATED = {
      id: "lesson.dynamic-batching",
      relations: { prerequisite: [{ ...META, id: "knowledge.rag", type: "knowledge", slug: "rag", access: "free" }], related: [] },
      placements: [{ track: "synthetic-track", module: "m1", position: 0, primary: true }],
   };

   it("calls only the related endpoint, with no query string or Git selector", async () => {
      fetchMock.mockResolvedValue(reply(200, RELATED));
      expect(await getCatalogRelated("lesson", "dynamic-batching")).toEqual({ status: "ok", data: RELATED });
      const [url] = fetchMock.mock.calls[0];
      expect(url).toBe("https://api.test/catalog/items/lesson/dynamic-batching/related");
   });

   it("encodes the slug so it cannot change the path", async () => {
      fetchMock.mockResolvedValue(reply(200, RELATED));
      await getCatalogRelated("lesson", "a/../b?commit=x");
      expect(fetchMock.mock.calls[0][0]).toBe("https://api.test/catalog/items/lesson/a%2F..%2Fb%3Fcommit%3Dx/related");
   });

   it("sends the session token and never caches a signed-in read", async () => {
      getSession.mockResolvedValue({ data: { session: { access_token: "synthetic-token" } } });
      fetchMock.mockResolvedValue(reply(200, RELATED));
      await getCatalogRelated("lesson", "dynamic-batching");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers).toEqual({ Authorization: "Bearer synthetic-token" });
      expect(init.cache).toBe("no-store");
   });

   it("never caches a signed-out read (F-1)", async () => {
      fetchMock.mockResolvedValue(reply(200, RELATED));
      await getCatalogRelated("lesson", "dynamic-batching");
      const [, init] = fetchMock.mock.calls[0];
      expect(init.headers).toEqual({});
      expect(init.cache).toBe("no-store");
      expect(init.next).toBeUndefined();
   });

   it("maps the premium gate and removal states without exposing detail", async () => {
      fetchMock
         .mockResolvedValueOnce(reply(401))
         .mockResolvedValueOnce(reply(402))
         .mockResolvedValueOnce(reply(404))
         .mockResolvedValueOnce(reply(410));
      expect(await getCatalogRelated("lesson", "x")).toEqual({ status: "unauthenticated" });
      expect(await getCatalogRelated("lesson", "x")).toEqual({ status: "unentitled" });
      expect(await getCatalogRelated("lesson", "x")).toEqual({ status: "notFound" });
      expect(await getCatalogRelated("lesson", "x")).toEqual({ status: "retired" });
   });

   it.each<[string, unknown]>([
      ["a missing id", { ...RELATED, id: undefined }],
      ["relations as an array", { ...RELATED, relations: [] }],
      ["a relation group that is not a list", { ...RELATED, relations: { related: "x" } }],
      ["a related target with an unknown type", { ...RELATED, relations: { related: [{ ...META, type: "track" }] } }],
      ["a placement without a primary flag", { ...RELATED, placements: [{ track: "t", module: "m", position: 0 }] }],
      ["placements that are not a list", { ...RELATED, placements: {} }],
   ])("refuses %s", async (_name, payload) => {
      fetchMock.mockResolvedValue(reply(200, payload));
      expect(await getCatalogRelated("lesson", "x")).toEqual({ status: "unavailable", cause: "malformed" });
   });
});

describe("P4 section and spine fields (S-API-8)", () => {
   const hint = {
      id: "hint-design-1",
      type: "hint",
      title: null,
      spine_position: "design",
      link: { target: "high-level-design", withheld: false },
      dimension: null,
      body: { format: "markdown@1", text: "Who reads these features?" },
   };
   const SPINE = [
      { position: "frame", kind: "interview_stage", withheld: false },
      { position: "design", kind: "interview_stage", withheld: true },
      { position: "self_review", kind: "review_surface", withheld: null },
   ];
   const problem = (sections: unknown[], spine: unknown = SPINE) => ({
      ...META,
      id: "problem.x",
      type: "problem",
      access: "free",
      category: "system_design",
      body: null,
      headings: [],
      sections,
      sections_withheld: false,
      spine,
   });
   const get = async (payload: unknown) => {
      fetchMock.mockResolvedValue(reply(200, payload));
      return getCatalogItem("problem", "x");
   };

   it("returns the P4 fields exactly as sent, including a withheld link and a stage flag", async () => {
      const withheldLink = { ...hint, id: "hint-design-2", link: { target: null, withheld: true } };
      const payload = problem([hint, withheldLink]);
      expect(await get(payload)).toEqual({ status: "ok", data: payload });
   });

   it("accepts sections without the fields and an item without a spine, as an older backend sends them", async () => {
      const bare = { id: "prompt", type: "prompt", title: null, body: { format: "markdown@1", text: "x" } };
      const payload = without(problem([bare]), "spine");
      const result = await get(payload);
      expect(result).toEqual({ status: "ok", data: payload });
      expect(result.status === "ok" && result.data.spine).toBeUndefined();
      expect(result.status === "ok" && result.data.sections[0].spine_position).toBeUndefined();
   });

   it("accepts null for every field, as the backend sends them for a Knowledge section and a section without a link", async () => {
      const nulls = { ...hint, spine_position: null, link: null, dimension: null };
      expect((await get({ ...problem([nulls], null) })).status).toBe("ok");
      expect((await get({ ...KNOWLEDGE, spine: null, sections: [nulls] })).status).toBe("ok");
   });

   it("accepts a position, a spine position, a dimension and a type it has never seen", async () => {
      const unknown = { ...hint, type: "p4_future_unit", spine_position: "p4_future_zone", dimension: "p4_future_dimension" };
      const future = [...SPINE, { position: "p4_future_zone", kind: "interview_stage", withheld: false }];
      expect((await get(problem([unknown], future))).status).toBe("ok");
   });

   it.each<[string, Record<string, unknown>]>([
      ["a non-string spine_position", { spine_position: 3 }],
      ["a link that is a string", { link: "high-level-design" }],
      ["a link without withheld", { link: { target: "x" } }],
      ["a link with a non-boolean withheld", { link: { target: "x", withheld: "no" } }],
      ["a link with a non-string target", { link: { target: 3, withheld: false } }],
      ["a link missing its target", { link: { withheld: false } }],
      ["a withheld link that names a target", { link: { target: "high-level-design", withheld: true } }],
      ["a released link without a target", { link: { target: null, withheld: false } }],
      ["a non-string dimension", { dimension: ["architecture"] }],
   ])("refuses %s", async (_name, patch) => {
      expect(await get(problem([{ ...hint, ...patch }]))).toEqual(MALFORMED);
   });

   it.each<[string, unknown]>([
      ["a spine that is not an array", { position: "frame" }],
      ["an entry that is not an object", ["frame"]],
      ["an entry without a position", [{ kind: "interview_stage", withheld: false }]],
      ["an entry with a non-string position", [{ position: 1, kind: "interview_stage", withheld: false }]],
      ["an entry without a kind", [{ position: "frame", withheld: false }]],
      ["an entry with a kind it cannot classify", [{ position: "frame", kind: "bonus_stage", withheld: false }]],
      ["an interview stage without withheld", [{ position: "frame", kind: "interview_stage" }]],
      ["an interview stage with a null withheld", [{ position: "frame", kind: "interview_stage", withheld: null }]],
      ["a review surface with a boolean withheld", [{ position: "self_review", kind: "review_surface", withheld: false }]],
      ["a review surface without withheld", [{ position: "self_review", kind: "review_surface" }]],
   ])("refuses %s", async (_name, spine) => {
      expect(await get(problem([hint], spine))).toEqual(MALFORMED);
   });
});

describe("the server read budget and the last good public copy (N8)", () => {
   const TRACK = { id: "track.llm-platform", slug: "llm-platform", title: "Synthetic Track", summary: "Synthetic summary", modules: [] };

   it("bounds every read below the host's own limit without an abort signal on the fetch, so render deduplication survives", async () => {
      fetchMock.mockResolvedValue(reply(200, TRACK));
      await getCatalogTrack("llm-platform");
      // An abort signal on the fetch itself disables the deduplication that keeps a page's repeated need
      // for the same read to one server request; the budget is enforced by racing the read instead.
      expect(fetchMock.mock.calls[0][1].signal).toBeUndefined();
      expect(CATALOG_READ_TIMEOUT_MS).toBeLessThan(10000);
   });

   it("a read that never answers fails as the ordinary transport failure once its budget is spent", async () => {
      vi.useFakeTimers();
      try {
         fetchMock.mockImplementation(() => new Promise(() => {}));
         const outcome = getCatalogTrack("llm-platform");
         await vi.advanceTimersByTimeAsync(CATALOG_READ_TIMEOUT_MS + 1);
         await expect(outcome).resolves.toEqual({ status: "unavailable", cause: "transport" });
      } finally {
         vi.useRealTimers();
      }
   });

   it("a failure of a read the race already abandoned never goes unhandled", async () => {
      vi.useFakeTimers();
      try {
         let rejectRead: (error: Error) => void = () => {};
         fetchMock.mockImplementation(
            () =>
               new Promise((_, reject) => {
                  rejectRead = reject;
               })
         );
         const outcome = getCatalogTrack("llm-platform");
         const assertion = expect(outcome).resolves.toEqual({ status: "unavailable", cause: "transport" });
         await vi.advanceTimersByTimeAsync(CATALOG_READ_TIMEOUT_MS + 1);
         await assertion;
         // The abandoned read fails afterwards: observed by the client, so vitest sees no unhandled rejection.
         rejectRead(new Error("the backend answered after the budget, badly"));
         await vi.advanceTimersByTimeAsync(1);
      } finally {
         vi.useRealTimers();
      }
   });

   it("a stalled body is the same failure as a stalled connection once the shared budget is spent", async () => {
      vi.useFakeTimers();
      try {
         fetchMock.mockImplementation(() =>
            Promise.resolve({
               status: 200,
               ok: true,
               json: () => new Promise(() => {}),
            } as unknown as Response)
         );
         const outcome = getCatalogTrack("llm-platform");
         const assertion = expect(outcome).resolves.toEqual({ status: "unavailable", cause: "malformed" });
         await vi.advanceTimersByTimeAsync(CATALOG_READ_TIMEOUT_MS + 1);
         await assertion;
      } finally {
         vi.useRealTimers();
      }
   });

   it("a rejected public read with nothing held is the ordinary transport failure the pages already render", async () => {
      fetchMock.mockRejectedValue(new Error("socket hang up"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("serves the last good copy of a public read when a later read fails or times out", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
   });

   it("serves the last good copy when the waking backend answers through its platform's error pages", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      for (const status of [500, 502, 503]) {
         fetchMock.mockResolvedValueOnce(reply(status));
         expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      }
   });

   it.each([401, 402, 404, 410])("never papers over the authoritative access or publication answer %i", async (code) => {
      fetchMock.mockResolvedValueOnce(reply(200, { ...META, access: "free" }));
      expect((await getCatalogItemMeta("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockResolvedValueOnce(reply(code));
      const result = await getCatalogItemMeta("lesson", "dynamic-batching");
      expect(result.status).not.toBe("ok");
      expect(result.status).not.toBe("unavailable");
   });

   it("never stores or serves a session-carrying read, so one person's answer is never another's", async () => {
      getSession.mockResolvedValue({ data: { session: { access_token: "synthetic-token" } } });
      fetchMock.mockResolvedValueOnce(reply(200, LESSON));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("never holds the catalog answer for the snapshot write: a store that never answers costs the reader nothing", async () => {
      const writeSpy = vi.spyOn(snapshotStore(), "write").mockImplementation(() => new Promise<void>(() => {}));
      try {
         fetchMock.mockResolvedValueOnce(reply(200, LESSON));
         expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "ok", data: LESSON });
         expect(writeSpy).toHaveBeenCalled();
      } finally {
         writeSpy.mockRestore();
      }
   });

   it("serves the copy without waiting for the backend at all: a read that never answers cannot hold the page", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      // The backend hangs. The copy is in hand, so the visitor is served now; the hanging read is the refresh behind.
      fetchMock.mockImplementationOnce(() => new Promise(() => {}));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      fetchMock.mockImplementation(() => Promise.reject(new Error("unused")));
   });

   it("fires the fresh read behind every serve, and a successful refresh rewrites the copy", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      expect(fetchMock).toHaveBeenCalledTimes(1);
      const fresher = { ...TRACK, title: "Republished track title" };
      fetchMock.mockResolvedValueOnce(reply(200, fresher));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      // The serve fired exactly one refresh behind it — the serve itself never touched the backend.
      await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
      // …and the refresh reads the backend itself, never the edge cache: it exists to learn the answer now.
      expect(fetchMock.mock.calls[1][1].cache).toBe("no-store");
      await settle();
      // The rewrite landed: a backend now unreachable serves the fresher copy, not the first one.
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: fresher });
   });

   it("expires the framework cache tag when a negative answer retires the copy: the next read is never the stale cache", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      await settle();
      revalidateTag.mockClear();
      // The cached copy serves once; the refresh behind it meets the withdrawal.
      fetchMock.mockResolvedValueOnce(reply(404, {}));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      await settle();
      expect(revalidateTag).toHaveBeenCalledWith("catalog-shareable-public", { expire: 0 });
   });

   it("expires the framework cache tag when the scan rejects a newly-withheld answer", async () => {
      // An item read: the withholding scan is the item belt. First a fully-public answer stores the copy;
      // then the refresh behind a serve meets the republished answer whose sections are withheld now.
      fetchMock.mockResolvedValueOnce(reply(200, LESSON));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      await settle();
      revalidateTag.mockClear();
      const withheld = { ...LESSON, sections_withheld: true };
      fetchMock.mockResolvedValueOnce(reply(200, withheld));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      await settle();
      expect(revalidateTag).toHaveBeenCalledWith("catalog-shareable-public", { expire: 0 });
   });

   it("a copyable read never touches the framework cache: no hit can write or renew a copy", async () => {
      // The copy's promise is the backend's own answer. A framework cache hit is a hit by age, and the cache
      // writes behind — an entry landing after the purge's expiry would rewrite what the purge invalidated.
      // So exactly the copyable paths answer no-store: the snapshot store is their cache. Track outline here,
      // the list and the items page below — and the meta lane, which copies never cover, keeps tag and window.
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      await getCatalogTrack("llm-platform");
      const init = fetchMock.mock.calls[0][1] as { next?: { tags?: string[] }; cache?: string };
      expect(init.cache).toBe("no-store");
      expect(init.next?.tags).toBeUndefined();
   });

   it("the metadata lane, which no copy covers, keeps the cache tag and the window", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, META));
      await getCatalogItemMeta("lesson", "llm-platform");
      const init = fetchMock.mock.calls[0][1] as { next?: { tags?: string[]; revalidate?: number }; cache?: string };
      expect(init.next?.tags).toEqual(["catalog-shareable-public"]);
      expect(init.next?.revalidate).toBe(60);
      expect(init.cache).toBeUndefined();
   });

   it("the tracks list and the unfiltered items page, both copyable, are no-store like the outline", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, { tracks: [] }));
      await listCatalogTracks();
      expect((fetchMock.mock.calls[0][1] as { cache?: string }).cache).toBe("no-store");
      fetchMock.mockResolvedValueOnce(reply(200, { items: [], total: 0 }));
      await listCatalogItems();
      expect((fetchMock.mock.calls[1][1] as { cache?: string }).cache).toBe("no-store");
   });

   it("a 403 purges the whole store, not one entry: a dead credential ends every copy at once", async () => {
      // Two copies stand. The refusal answers for the deployment, so both must go — or the second would serve
      // once more against the rotation that was meant to end them all.
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("ml-system-design")).status).toBe("ok");
      await settle();
      // The serve-first order is the point: the visitor still gets the standing copy once, and the refresh
      // behind that serve is what meets the refusal — the purge lands behind the page, exactly as in production.
      fetchMock.mockResolvedValueOnce(reply(403, {}));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      await settle();
      // Neither copy stands now: a failure meets no fallback for either.
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("ml-system-design")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("a purge while the read is in flight keeps the answer but drops the write: nothing resurrected", async () => {
      // The first read establishes nothing — the store starts empty here. A slow successful read begins, the
      // operator purge lands mid-flight, and the answer still reaches its reader; but the copy is never written,
      // so a failure that follows meets no resurrected entry.
      let release: ((response: Response) => void) | undefined;
      fetchMock.mockImplementationOnce(() => new Promise((resolve) => { release = resolve; }));
      const reading = getCatalogTrack("llm-platform");
      const { purgeSnapshotStore } = await import("./snapshot");
      await purgeSnapshotStore();
      release!(reply(200, TRACK));
      expect((await reading).status).toBe("ok");
      await settle();
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("a write that lands after the purge from a read that began before it never serves: the entry carries its read's start", async () => {
      // The generation guard covers the write's initiation, but on a network binding the write completes
      // whenever the network answers — potentially after the purge's clear. The entry therefore carries the
      // read's start, and a copy whose read began before the purge is dead on arrival, whenever it landed.
      const { purgeSnapshotStore, snapshotStore, snapshotKey } = await import("./snapshot");
      const startedBeforePurge = Date.now() - 1000;
      await purgeSnapshotStore();
      const key = snapshotKey("https://api.test", "/catalog/tracks/llm-platform");
      await snapshotStore().write(key, { body: TRACK, storedAt: Date.now(), verifiedAt: startedBeforePurge });
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
      // …while a copy whose read began after the purge is as live as any other.
      await snapshotStore().write(key, { body: TRACK, storedAt: Date.now(), verifiedAt: Date.now() });
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
   });

   it("a read that starts after the purge writes again: the guard invalidates only what the purge predates", async () => {
      const { purgeSnapshotStore } = await import("./snapshot");
      await purgeSnapshotStore();
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      await settle();
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
   });

   it("serves nothing first when the copy aged out: the ordinary read answers, exactly as before the inversion", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + 72 * 3_600_000 + 1);
      // The copy is past the serve-on-failure age: the read waits on the backend as if none existed.
      fetchMock.mockImplementationOnce(() => new Promise(() => {}));
      const pending = getCatalogTrack("llm-platform");
      let settled = false;
      void pending.then(() => { settled = true; });
      await settle();
      expect(settled).toBe(false);
      vi.restoreAllMocks();
   });

   it("stores and serves a tokenless item read: the signed-out body is every visitor's answer (contract §2 extended set)", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, LESSON));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "ok", data: LESSON });
   });

   it("stores and serves the bundled page read exactly as the reader makes it", async () => {
      const bundled = { ...LESSON, related: { id: LESSON.id, relations: {}, placements: [] } };
      fetchMock.mockResolvedValueOnce(reply(200, bundled));
      expect((await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true })).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching", { includeRelated: true })).toEqual({ status: "ok", data: bundled });
   });

   it("never serves the stored item copy to a read carrying a session, even though the copy exists (M1)", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, LESSON));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      getSession.mockResolvedValue({ data: { session: { access_token: "synthetic-token" } } });
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it.each(["withheld", "sections_withheld"])("never stores an item answer carrying a truthy %s marker: a caller-shaped answer is not every visitor's (M2)", async (marker) => {
      const shaped = { ...LESSON, access: "free", [marker]: true };
      fetchMock.mockResolvedValueOnce(reply(200, shaped));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
   });

   // The background refresh of a served copy is a floating promise outside a request; one macrotask drains the
   // already-resolved mock chain and every store operation it kicked off.
   const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

   it("a scan rejection retires the older copy behind one serve: the fuller answer is served once and never again", async () => {
      const open = { ...LESSON, access: "free", sections_withheld: false };
      fetchMock.mockResolvedValueOnce(reply(200, open));
      expect((await getCatalogItem("lesson", "dynamic-batching")).status).toBe("ok");
      // The item is republished with sections now withheld from signed-out readers. The amendment's accepted exposure
      // (§3): the first read still serves the older copy once — and the fresh read behind it is scan-rejected, which
      // retires the entry exactly like a withdrawal.
      fetchMock.mockResolvedValueOnce(reply(200, { ...open, sections_withheld: true }));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "ok", data: open });
      await settle();
      // A later failure must not serve the older, fuller copy.
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogItem("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("keeps no copy of the metadata lanes: neither the meta read nor the related read is snapshotted in this step", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, META));
      expect((await getCatalogItemMeta("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockResolvedValueOnce(reply(200, { id: META.id, relations: {}, placements: [] }));
      expect((await getCatalogRelated("lesson", "dynamic-batching")).status).toBe("ok");
      fetchMock.mockRejectedValue(new Error("timeout"));
      expect(await getCatalogItemMeta("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
      expect(await getCatalogRelated("lesson", "dynamic-batching")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("holds no copy across the test seam's reset", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      forgetLastGoodPublicCopies();
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it.each([401, 402, 404, 410])("a %i retires the stored copy behind one serve, so a withdrawn item never comes back", async (code) => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      // The amendment's accepted exposure: the first read after the withdrawal serves the copy once; the fresh
      // read behind it meets the authoritative negative and deletes the entry.
      fetchMock.mockResolvedValueOnce(reply(code));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      await settle();
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("never serves the stored copy over a 403 once the refresh has met it: a refusal of the server itself is authoritative", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      // One serve stands while the refusal propagates behind it; the copy retired, the next read meets the refusal itself.
      fetchMock.mockResolvedValueOnce(reply(403));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      await settle();
      fetchMock.mockResolvedValueOnce(reply(403));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "upstream" });
   });

   it("a 403 retires the stored copy with the refusal, so a rotated credential never leaves the old answers standing", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      fetchMock.mockResolvedValueOnce(reply(403));
      await getCatalogTrack("llm-platform");
      await settle();
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("serves a copy aged past an hour: the serve-on-failure age, not warm freshness, bounds a sleeping-backend answer (contract §4.2)", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + 3_600_001);
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      vi.restoreAllMocks();
   });

   it("lets a copy age out after the 72-hour serve-on-failure age, so an ancient answer never stands in", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + 72 * 3_600_000 + 1);
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
      vi.restoreAllMocks();
   });

   it("never stores a response carrying body-content keys, whatever shape guard it passed (M2 canary scan)", async () => {
      const dirty = { ...TRACK, modules: [], content: "the Premium body text that must never be stored" };
      fetchMock.mockResolvedValueOnce(reply(200, dirty));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("serves a copy aged under an hour", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      const now = Date.now();
      vi.spyOn(Date, "now").mockReturnValue(now + 3_599_000);
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
      vi.restoreAllMocks();
   });

   it("keeps no copy of a filtered or cursor list read, so a crafted URL cannot grow the store", async () => {
      fetchMock.mockImplementation(async () => reply(200, { items: [], next_cursor: null }));
      expect((await listCatalogItems({ type: "lesson", track: "t" })).status).toBe("ok");
      expect((await listCatalogItems({ cursor: "abc" })).status).toBe("ok");
      fetchMock.mockRejectedValue(new Error("timeout"));
      expect(await listCatalogItems({ type: "lesson", track: "t" })).toEqual({ status: "unavailable", cause: "transport" });
      expect(await listCatalogItems({ cursor: "abc" })).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("keeps a copy of the unfiltered first page, limit or no limit", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, { items: [], next_cursor: null }));
      expect((await listCatalogItems({ limit: 100 })).status).toBe("ok");
      fetchMock.mockRejectedValueOnce(new Error("timeout"));
      expect((await listCatalogItems({ limit: 100 })).status).toBe("ok");
   });

   it("answers a stalled body with the copy, exactly like a stalled connection", async () => {
      fetchMock.mockResolvedValueOnce(reply(200, TRACK));
      expect((await getCatalogTrack("llm-platform")).status).toBe("ok");
      const stalled = new Response("{}", { status: 200 });
      Object.defineProperty(stalled, "json", { value: () => Promise.reject(new DOMException("The operation timed out.", "TimeoutError")) });
      fetchMock.mockResolvedValueOnce(stalled);
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "ok", data: TRACK });
   });

   it("without a copy a stalled body is malformed, as before", async () => {
      const stalled = new Response("{}", { status: 200 });
      Object.defineProperty(stalled, "json", { value: () => Promise.reject(new Error("aborted")) });
      fetchMock.mockResolvedValueOnce(stalled);
      expect(await getCatalogTrack("llm-platform")).toEqual({ status: "unavailable", cause: "malformed" });
   });


});
