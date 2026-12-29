import { describe, expect, it, vi } from "vitest";

const { listCatalogTracks } = vi.hoisted(() => ({ listCatalogTracks: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ listCatalogTracks, publicReadsAreCached: () => true }));

import { generateMetadata } from "./page";

describe("the home page metadata (N8)", () => {
   it("never reads the catalog and never carries noindex, however the reads behind the page answer", () => {
      // A failed Track read must not cost the home page its index entry: the hero, copy and links are still
      // correct, and a crawler that once reads noindex can drop the page until its next crawl — worse than a
      // degraded list. The metadata is the same for every visitor and every backend mood.
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "transport" });
      const metadata = generateMetadata();
      expect(metadata.robots).toBeUndefined();
      expect(listCatalogTracks).not.toHaveBeenCalled();
   });
});
