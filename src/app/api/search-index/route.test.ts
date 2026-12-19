import { beforeEach, describe, expect, it, vi } from "vitest";

const catalog = vi.hoisted(() => ({ listCatalogTracks: vi.fn(), getCatalogTrack: vi.fn(), listCatalogItems: vi.fn() }));
vi.mock("@/lib/catalog/client", () => catalog);

import { GET } from "./route";

const ok = <T,>(data: T) => ({ status: "ok" as const, data });
const item = (slug: string) => ({ id: `lesson.${slug}`, type: "lesson", slug, title: slug, summary: "", tags: [], access: "free" });
const track = (slug: string) => ({ id: `track.${slug}`, slug, title: slug, summary: "", modules: [{ key: "m", title: "M", position: 0, items: [] }] });

beforeEach(() => {
   catalog.listCatalogTracks.mockReset().mockResolvedValue(ok({ tracks: [{ slug: "a" }, { slug: "b" }] }));
   catalog.getCatalogTrack.mockReset().mockImplementation(async (slug: string) => ok(track(slug)));
   catalog.listCatalogItems.mockReset().mockImplementation(async ({ cursor }: { cursor?: string }) =>
      ok(cursor ? { items: [item("two")], next_cursor: null } : { items: [item("one")], next_cursor: "c1" })
   );
});

describe("GET /api/search-index", () => {
   it("reads every page and every outline, and answers the public projection, stored nowhere", async () => {
      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("cache-control")).toBe("no-store");
      const body = await response.json();
      expect(body.items.map((row: { content_id: string }) => row.content_id)).toEqual(["lesson.one", "lesson.two"]);
      expect(body.tracks.map((t: { slug: string }) => t.slug)).toEqual(["a", "b"]);
      expect(catalog.listCatalogItems.mock.calls).toEqual([[{ limit: 100, cursor: undefined }], [{ limit: 100, cursor: "c1" }]]);
   });

   it("leaves out a Track retired since the list was read", async () => {
      catalog.getCatalogTrack.mockImplementation(async (slug: string) => (slug === "a" ? { status: "notFound" } : ok(track(slug))));
      expect((await (await GET()).json()).tracks.map((t: { slug: string }) => t.slug)).toEqual(["b"]);
   });

   it.each([
      ["the Track list", () => catalog.listCatalogTracks.mockResolvedValue({ status: "unavailable" })],
      ["an outline", () => catalog.getCatalogTrack.mockResolvedValue({ status: "unavailable" })],
      ["an item page", () => catalog.listCatalogItems.mockResolvedValue({ status: "unavailable" })],
      ["a cursor that never ends", () => catalog.listCatalogItems.mockResolvedValue(ok({ items: [], next_cursor: "again" }))],
   ])("answers 503 with no partial index when %s fails", async (_, fail) => {
      fail();
      const response = await GET();
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ code: "unavailable" });
   });
});
