// @vitest-environment node
import { describe, expect, it, vi } from "vitest";

const { getCatalogItemMeta, getCatalogTrack } = vi.hoisted(() => ({ getCatalogItemMeta: vi.fn(), getCatalogTrack: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItemMeta, getCatalogTrack }));

import { GET } from "./route";

const get = (type: string, slug: string) => GET(new Request("http://test"), { params: Promise.resolve({ type, slug }) });

describe("link-preview card", () => {
   it("draws a PNG for a published item", async () => {
      getCatalogItemMeta.mockResolvedValue({ status: "ok", data: { title: "Dynamic batching" } });
      const response = await get("lesson", "dynamic-batching");

      expect(response.headers.get("content-type")).toBe("image/png");
      expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(1000);
      expect(getCatalogItemMeta).toHaveBeenCalledWith("lesson", "dynamic-batching");
   });

   it("never offers a preview deployment's card to shared caches", async () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "");
      getCatalogItemMeta.mockResolvedValue({ status: "ok", data: { title: "Dynamic batching" } });
      expect((await get("lesson", "dynamic-batching")).headers.get("cache-control")).toContain("public");

      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "a-preview-secret-of-at-least-32-chars");
      const previewResponse = await get("lesson", "dynamic-batching");
      expect(previewResponse.headers.get("cache-control")).not.toContain("public");
      vi.unstubAllEnvs();
   });

   it.each([["course", "x"], ["toString", "x"], ["lesson", "Not A Slug"]])("is not found for %s/%s, without reading the catalog", async (type, slug) => {
      getCatalogItemMeta.mockClear();
      expect((await get(type, slug)).status).toBe(404);
      expect(getCatalogItemMeta).not.toHaveBeenCalled();
   });

   it("is not found for an unpublished Track, and falls back to the default card when the API cannot answer", async () => {
      getCatalogTrack.mockResolvedValueOnce({ status: "notFound" }).mockResolvedValueOnce({ status: "unavailable" });
      expect((await get("track", "gone")).status).toBe(404);

      const fallback = await get("track", "genai");
      expect(fallback.status).toBe(307);
      expect(fallback.headers.get("location")).toBe("/og-image.png");
   });
});
