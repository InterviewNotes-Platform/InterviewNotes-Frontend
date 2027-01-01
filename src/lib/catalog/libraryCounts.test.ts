import { beforeEach, describe, expect, it, vi } from "vitest";
import { countItemsByType, scanLibraryItems } from "./libraryCounts";

const { listCatalogItems } = vi.hoisted(() => ({ listCatalogItems: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ listCatalogItems }));

import type { CatalogMeta } from "./types";

const meta = (id: string, type: "problem" | "lesson" | "knowledge"): CatalogMeta => ({
   id,
   type,
   slug: id,
   title: id,
   summary: "s",
   tags: [],
   category: null,
   difficulty: null,
   level: null,
   access: "free",
});

const page = (items: ReturnType<typeof meta>[], next_cursor: string | null) => ({ items, next_cursor });
const ok = (data: unknown) => ({ status: "ok", data });

beforeEach(() => vi.clearAllMocks());

describe("countItemsByType", () => {
   it("counts per type over every page and nothing else", () => {
      const counts = countItemsByType([
         page([meta("problem.a", "problem"), meta("lesson.a", "lesson")], null),
         page([meta("problem.b", "problem"), meta("knowledge.a", "knowledge")], null),
      ]);
      expect(counts).toEqual({ problem: 2, lesson: 1, knowledge: 1 });
   });

   it("counts an empty scan as zero, never as missing", () => {
      expect(countItemsByType([page([], null)])).toEqual({ problem: 0, lesson: 0, knowledge: 0 });
   });
});

describe("scanLibraryItems", () => {
   it("reads one page when the cursor is out and hands that page back for the role strip", async () => {
      const first = page([meta("problem.a", "problem")], null);
      listCatalogItems.mockResolvedValue(ok(first));
      const scan = await scanLibraryItems().scan;
      expect(listCatalogItems).toHaveBeenCalledTimes(1);
      expect(listCatalogItems).toHaveBeenCalledWith({ limit: 100 });
      expect(scan.firstPage).toEqual(ok(first));
      expect(scan.counts).toEqual({ problem: 1, lesson: 0, knowledge: 0 });
   });

   it("follows the cursor until it runs out and counts every page", async () => {
      listCatalogItems
         .mockResolvedValueOnce(ok(page([meta("problem.a", "problem")], "problem.a")))
         .mockResolvedValueOnce(ok(page([meta("lesson.a", "lesson"), meta("knowledge.a", "knowledge")], null)));
      const scan = await scanLibraryItems().scan;
      expect(listCatalogItems).toHaveBeenCalledTimes(2);
      expect(listCatalogItems).toHaveBeenNthCalledWith(2, { limit: 100, cursor: "problem.a" });
      expect(scan.counts).toEqual({ problem: 1, lesson: 1, knowledge: 1 });
   });

   it("leaves the counts null when a later page fails, but keeps the first page for the role strip", async () => {
      const first = page([meta("problem.a", "problem")], "problem.a");
      listCatalogItems.mockResolvedValueOnce(ok(first)).mockResolvedValueOnce({ status: "unavailable", cause: "transport" });
      const scan = await scanLibraryItems().scan;
      expect(scan.firstPage).toEqual(ok(first));
      expect(scan.counts).toBeNull();
   });

   it("leaves both empty when the first page fails", async () => {
      listCatalogItems.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      const scan = await scanLibraryItems().scan;
      expect(scan.counts).toBeNull();
      expect(scan.firstPage).toEqual({ status: "unavailable", cause: "upstream" });
   });

   it("stops rather than looping forever on a cursor that never runs out", async () => {
      listCatalogItems.mockImplementation(async () => ok(page([meta("problem.a", "problem")], "problem.a")));
      const scan = await scanLibraryItems().scan;
      expect(listCatalogItems.mock.calls.length).toBeLessThanOrEqual(50);
      expect(scan.counts).toBeNull();
   });

   it("settles the first page for the role strip without waiting for the continuation", async () => {
      const first = page([meta("problem.a", "problem")], "problem.a");
      let release: (value: unknown) => void = () => undefined;
      listCatalogItems
         .mockResolvedValueOnce(ok(first))
         .mockImplementationOnce(async () => new Promise((resolve) => { release = resolve; }));
      const read = scanLibraryItems();
      await expect(read.firstPage).resolves.toEqual(ok(first));
      let scanSettled = false;
      void read.scan.then(() => { scanSettled = true; });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(scanSettled).toBe(false);
      release(ok(page([], null)));
      await expect(read.scan).resolves.toMatchObject({ counts: { problem: 1, lesson: 0, knowledge: 0 } });
   });
});
