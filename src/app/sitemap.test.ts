import { describe, expect, it, vi } from "vitest";

const { getCatalogTrack, listCatalogItems, listCatalogTracks } = vi.hoisted(() => ({ getCatalogTrack: vi.fn(), listCatalogItems: vi.fn(), listCatalogTracks: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ getCatalogTrack, listCatalogItems, listCatalogTracks }));

const trackDetail = (slug: string, modules: string[] = []) => ({
   status: "ok" as const,
   data: {
      id: `track.${slug}`,
      slug,
      title: slug,
      summary: "",
      modules: modules.map((key, position) => ({ key, title: key, position, items: [] })),
   },
});

import sitemap from "./sitemap";

const item = (type: "knowledge" | "lesson" | "problem", slug: string, access: "free" | "premium" = "free") => ({
   id: `${type}.${slug}`,
   type,
   slug,
   title: slug,
   summary: "summary",
   tags: [],
   category: null,
   difficulty: null,
   level: null,
   access,
});

const page = (items: ReturnType<typeof item>[], next_cursor: string | null = null) => ({ status: "ok" as const, data: { items, next_cursor } });

describe("sitemap", () => {
   it("lists public routes, every catalog page and canonical tracks without duplicates", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai-system-design", title: "GenAI", summary: "" }] } });
      getCatalogTrack.mockResolvedValue(trackDetail("genai-system-design", ["foundations", "scaling"]));
      listCatalogItems
         .mockResolvedValueOnce(page([item("lesson", "one"), item("problem", "two", "premium")], "lesson.one"))
         .mockResolvedValueOnce(page([item("knowledge", "three")]));

      const entries = await sitemap();
      const urls = entries.map(({ url }) => url);

      // A premium item is a locked teaser to a crawler: noindex on the page, and absent here.
      expect(urls).toEqual([
         "https://interviewnotes.io/",
         "https://interviewnotes.io/tracks",
         "https://interviewnotes.io/knowledge",
         "https://interviewnotes.io/practice",
         "https://interviewnotes.io/pricing",
         "https://interviewnotes.io/privacy",
         "https://interviewnotes.io/how-ai-works",
         "https://interviewnotes.io/about",
         "https://interviewnotes.io/help",
         "https://interviewnotes.io/tracks/genai-system-design",
         "https://interviewnotes.io/tracks/genai-system-design/modules/foundations",
         "https://interviewnotes.io/tracks/genai-system-design/modules/scaling",
         "https://interviewnotes.io/lessons/one",
         "https://interviewnotes.io/knowledge/three",
      ]);
      expect(new Set(urls).size).toBe(urls.length);
      expect(listCatalogItems).toHaveBeenNthCalledWith(1, { limit: 100, cursor: undefined });
      expect(listCatalogItems).toHaveBeenNthCalledWith(2, { limit: 100, cursor: "lesson.one" });
   });

   it("keeps static and track URLs when the item list is unavailable", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai-system-design", title: "GenAI", summary: "" }] } });
      listCatalogItems.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "upstream" });

      const urls = (await sitemap()).map(({ url }) => url);
      expect(urls).toContain("https://interviewnotes.io/");
      expect(urls).toContain("https://interviewnotes.io/tracks/genai-system-design");
      expect(urls).not.toContain("https://interviewnotes.io/lessons/one");
   });

   it("is empty on a preview deployment rather than publishing production URLs", async () => {
      vi.clearAllMocks();
      process.env.CATALOG_PREVIEW_TOKEN = "preview-token-with-enough-length";
      try {
         expect(await sitemap()).toEqual([]);
         expect(listCatalogTracks).not.toHaveBeenCalled();
         expect(getCatalogTrack).not.toHaveBeenCalled();
         expect(listCatalogItems).not.toHaveBeenCalled();
      } finally {
         delete process.env.CATALOG_PREVIEW_TOKEN;
      }
   });
});
