import { describe, expect, it, vi } from "vitest";

const { getCatalogTrack, listCatalogItems, listCatalogTracks, publishedLegalDocuments } = vi.hoisted(() => ({ getCatalogTrack: vi.fn(), listCatalogItems: vi.fn(), listCatalogTracks: vi.fn(), publishedLegalDocuments: vi.fn(() => [] as { id: string }[]) }));
vi.mock("@/lib/legal/legalDocuments", () => ({ publishedLegalDocuments }));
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

import { GET } from "./sitemap.xml/route";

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

const urlsOf = (body: string) => [...body.matchAll(/<loc>([^<]+)<\/loc>/g)].map((match) => match[1]);

describe("the sitemap route", () => {
   it("lists public routes, every catalog page and canonical tracks without duplicates", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai-system-design", title: "GenAI", summary: "" }] } });
      getCatalogTrack.mockResolvedValue(trackDetail("genai-system-design", ["foundations", "scaling"]));
      listCatalogItems
         .mockResolvedValueOnce(page([item("lesson", "one"), item("problem", "two", "premium")], "lesson.one"))
         .mockResolvedValueOnce(page([item("knowledge", "three")]));

      const response = await GET();
      expect(response.status).toBe(200);
      expect(response.headers.get("Content-Type")).toContain("application/xml");
      const urls = urlsOf(await response.text());

      // A premium item is a locked teaser to a crawler: noindex on the page, and absent here.
      expect(urls).toEqual([
         "https://interviewnotes.io/",
         "https://interviewnotes.io/tracks",
         "https://interviewnotes.io/tracks/all",
         "https://interviewnotes.io/knowledge",
         "https://interviewnotes.io/practice",
         "https://interviewnotes.io/problems",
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

   it("answers 503 with Retry-After when the item list cannot be read completely, never a shorter list with status 200", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai-system-design", title: "GenAI", summary: "" }] } });
      getCatalogTrack.mockResolvedValue(trackDetail("genai-system-design"));
      listCatalogItems.mockResolvedValue({ status: "unavailable", cause: "upstream" });

      const response = await GET();
      expect(response.status).toBe(503);
      expect(response.headers.get("Retry-After")).toBe("60");
   });

   it("answers 503 when the track list cannot be read", async () => {
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "transport" });
      listCatalogItems.mockResolvedValue(page([item("lesson", "one")]));
      expect((await GET()).status).toBe(503);
   });

   it("answers 503 when any track outline cannot be read", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: "track.genai", slug: "genai-system-design", title: "GenAI", summary: "" }] } });
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      listCatalogItems.mockResolvedValue(page([item("lesson", "one")]));
      expect((await GET()).status).toBe(503);
   });

   it("is absent on a preview deployment rather than publishing production URLs", async () => {
      vi.clearAllMocks();
      process.env.CATALOG_PREVIEW_TOKEN = "preview-token-with-enough-length";
      try {
         expect((await GET()).status).toBe(404);
         expect(listCatalogTracks).not.toHaveBeenCalled();
         expect(getCatalogTrack).not.toHaveBeenCalled();
         expect(listCatalogItems).not.toHaveBeenCalled();
      } finally {
         delete process.env.CATALOG_PREVIEW_TOKEN;
      }
   });

   it("lists a published legal document and no other", async () => {
      publishedLegalDocuments.mockReturnValueOnce([{ id: "terms" }]);
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
      listCatalogItems.mockResolvedValueOnce(page([]));

      const urls = urlsOf(await (await GET()).text());
      expect(urls.filter((url) => url.includes("/legal/"))).toEqual(["https://interviewnotes.io/legal/terms"]);
   });
});
