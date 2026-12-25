import { describe, expect, it, vi, beforeEach } from "vitest";

const { getCatalogItemMeta, listCatalogItems, listCatalogTracks, headersList } = vi.hoisted(() => ({
   getCatalogItemMeta: vi.fn(),
   listCatalogItems: vi.fn(),
   listCatalogTracks: vi.fn(),
   headersList: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItemMeta, listCatalogItems, listCatalogTracks, publicReadsAreCached: () => true }));
vi.mock("next/headers", () => ({ headers: headersList }));
vi.mock("next/server", () => ({ userAgent: ({ headers }: { headers: Headers }) => ({ isBot: headers.get("user-agent")?.includes("bot") ?? false }) }));

import { generateMetadata } from "./page";

const asHeaders = (entries: Record<string, string>) => new Headers(entries);

describe("the home page metadata (N8)", () => {
   beforeEach(() => {
      vi.clearAllMocks();
      process.env.API_URL = "https://api.test";
   });

   const okTracks = { status: "ok" as const, data: { tracks: [] } };

   it("a browser's metadata never waits on the catalog reads at all", async () => {
      headersList.mockResolvedValue(asHeaders({ "user-agent": "Mozilla/5.0", "sec-fetch-mode": "navigate" }));
      const metadata = await generateMetadata();
      expect(metadata.robots).toBeUndefined();
      expect(listCatalogTracks).not.toHaveBeenCalled();
   });

   it("a crawler's metadata is indexable when the tracks read answers", async () => {
      headersList.mockResolvedValue(asHeaders({ "user-agent": "Googlebot" }));
      listCatalogTracks.mockResolvedValue(okTracks);
      const metadata = await generateMetadata();
      expect(metadata.robots).not.toEqual({ index: false, follow: true });
   });

   it("a crawler's metadata is noindex when the tracks read fails, so the shell is never indexed", async () => {
      headersList.mockResolvedValue(asHeaders({ "user-agent": "Googlebot" }));
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "transport" });
      const metadata = await generateMetadata();
      expect(metadata.robots).toEqual({ index: false, follow: true });
   });
});
