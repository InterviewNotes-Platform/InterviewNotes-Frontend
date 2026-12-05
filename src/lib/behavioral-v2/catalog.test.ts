import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem: vi.fn() }));

import type { Collection } from "@/lib/prep/collections";
import { behavioralCatalog } from "./catalog";

const question = (content_id: string, question_id: string, text: string) => ({ content_id, question_id, level: null, text, snapshot_fallback: false });

describe("behavioralCatalog", () => {
   it("stores the exact catalog question text as the snapshot, under the stable competency ID", async () => {
      const load = vi.fn(async (c: Collection) =>
         c.id === "amazon"
            ? { status: "ok" as const, data: [question("lesson.amazon-leadership-principles", "alp-ownership-01", "Tell me about a time you took on something outside your role.")] }
            : { status: "ok" as const, data: [] },
      );
      const catalog = await behavioralCatalog(load);
      expect(load).toHaveBeenCalledTimes(2);
      expect(catalog.questionsReadable).toBe(true);
      expect(catalog.questions).toEqual([
         {
            framework: "amazon_lp",
            competency_id: "alp-ownership",
            content_id: "lesson.amazon-leadership-principles",
            question_id: "alp-ownership-01",
            snapshot: "Tell me about a time you took on something outside your role.",
         },
      ]);
      expect(catalog.competencies.some((c) => c.framework === "google" && c.id === "googleyness-ambiguity-clarification")).toBe(true);
   });

   it("leaves an unreadable collection's questions out instead of inventing text", async () => {
      const catalog = await behavioralCatalog(async () => ({ status: "unavailable" as const, cause: "transport" as const }));
      expect(catalog.questionsReadable).toBe(false);
      expect(catalog.questions).toEqual([]);
      expect(catalog.competencies.length).toBeGreaterThan(20);
   });
});
