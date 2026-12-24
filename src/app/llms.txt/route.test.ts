// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";

const { listCatalogItems, listCatalogTracks } = vi.hoisted(() => ({ listCatalogItems: vi.fn(), listCatalogTracks: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ listCatalogItems, listCatalogTracks }));

import { GET } from "./route";

const item = (type: string, slug: string, access = "free") => ({ id: `${type}.${slug}`, type, slug, title: slug, summary: "two\nlines", access });
const page = (items: unknown[], next_cursor: string | null = null) => ({ status: "ok", data: { items, next_cursor } });
const tracks = { status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai", title: "GenAI", summary: "Track." }] } };

afterEach(() => vi.unstubAllEnvs());

describe("llms.txt", () => {
   it("lists Tracks and free items from every page, with canonical links, and no Premium item", async () => {
      listCatalogTracks.mockResolvedValue(tracks);
      listCatalogItems
         .mockResolvedValueOnce(page([item("lesson", "one"), item("lesson", "locked", "premium")], "lesson.one"))
         .mockResolvedValueOnce(page([item("knowledge", "three")]));

      const response = await GET();
      const body = await response.text();

      expect(response.headers.get("content-type")).toBe("text/plain; charset=utf-8");
      expect(body).toContain("- [GenAI](https://interviewnotes.io/tracks/genai): Track.");
      expect(body).toContain("- [one](https://interviewnotes.io/lessons/one): two lines");
      expect(body).toContain("https://interviewnotes.io/knowledge/three");
      expect(body).not.toContain("locked");
      expect(body).not.toContain("## Problems");
   });

   it("asks to be retried instead of listing part of the catalog", async () => {
      listCatalogTracks.mockResolvedValue(tracks);
      listCatalogItems.mockResolvedValue({ status: "unavailable" });

      const response = await GET();

      expect(response.status).toBe(503);
      expect(response.headers.get("retry-after")).toBe("60");
   });

   it("does not exist on a preview deployment", async () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "p".repeat(32));
      expect((await GET()).status).toBe(404);
   });
});
