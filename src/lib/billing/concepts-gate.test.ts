import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { premiumConceptsEnabled } from "./concepts-gate";

afterEach(() => {
   vi.unstubAllEnvs();
});

describe("premiumConceptsEnabled", () => {
   it("is false by default in production when neither preview token nor explicit gate is set", () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "");
      vi.stubEnv("PREMIUM_CONCEPTS_ENABLED", "");
      expect(premiumConceptsEnabled()).toBe(false);
   });

   it("is true when PREMIUM_CONCEPTS_ENABLED is exactly 'true'", () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "");
      vi.stubEnv("PREMIUM_CONCEPTS_ENABLED", "true");
      expect(premiumConceptsEnabled()).toBe(true);
   });

   it("ignores non-exact values for PREMIUM_CONCEPTS_ENABLED", () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "");
      vi.stubEnv("PREMIUM_CONCEPTS_ENABLED", "1");
      expect(premiumConceptsEnabled()).toBe(false);
   });

   it("is true in preview deployments carrying CATALOG_PREVIEW_TOKEN", () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "preview-token-for-review-deployment");
      vi.stubEnv("PREMIUM_CONCEPTS_ENABLED", "");
      expect(premiumConceptsEnabled()).toBe(true);
   });
});
