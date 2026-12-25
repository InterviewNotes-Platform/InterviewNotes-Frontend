import { render, screen } from "@testing-library/react";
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

import PrepPage, { metadata } from "./page";

describe("the preparation page", () => {
   beforeEach(() => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
   });
   afterEach(() => {
      vi.unstubAllEnvs();
   });

   it("is indistinguishable from absent unless the preparation experience flag is on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "false");
      expect(() => PrepPage()).toThrow("NEXT_NOT_FOUND");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "");
      expect(() => PrepPage()).toThrow("NEXT_NOT_FOUND");
   });

   it("is also absent when PREP_ENABLED itself is off, however the second flag is set", () => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "false");
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      expect(() => PrepPage()).toThrow("NEXT_NOT_FOUND");
   });

   it("says the preparation space is not available right now until the real client exists", () => {
      vi.stubEnv("NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED", "true");
      render(PrepPage());
      expect(screen.getByText("The preparation space is not available right now.")).toBeInTheDocument();
   });

   it("is never indexed", () => {
      expect(metadata.robots).toEqual({ index: false, follow: false });
   });
});
