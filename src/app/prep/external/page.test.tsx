import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const notFound = vi.hoisted(() => vi.fn(() => { throw new Error("NEXT_NOT_FOUND"); }));
vi.mock("next/navigation", () => ({ notFound }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import PrepExternalPage, { metadata } from "./page";

describe("the external-practice page", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
   });
   afterEach(() => {
      vi.unstubAllEnvs();
   });

   it("is indistinguishable from absent unless the preparation experience flag is on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "false");
      expect(() => PrepExternalPage()).toThrow("NEXT_NOT_FOUND");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "");
      expect(() => PrepExternalPage()).toThrow("NEXT_NOT_FOUND");
   });

   it("renders the tracker when both flags are on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      expect(() => PrepExternalPage()).not.toThrow();
   });

   it("is never indexed", () => {
      expect(metadata.robots).toMatchObject({ index: false, follow: false });
   });
});
