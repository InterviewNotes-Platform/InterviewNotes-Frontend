import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }));
vi.mock("next/navigation", () => ({ notFound }));

import Page, { metadata } from "./page";

describe("the practice-done-elsewhere tracker page", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
   });
   afterEach(() => {
      vi.unstubAllEnvs();
   });

   it("is indistinguishable from absent unless the preparation experience flag is on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "false");
      expect(() => Page()).toThrow("NEXT_NOT_FOUND");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "");
      expect(() => Page()).toThrow("NEXT_NOT_FOUND");
   });

   it("renders when both flags are on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      expect(() => Page()).not.toThrow();
   });

   it("is never indexed", () => {
      expect(metadata.robots).toMatchObject({ index: false, follow: false });
   });
});
