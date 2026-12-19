import { describe, expect, it, vi } from "vitest";
import type { ItemState } from "@/lib/prep/types";
import type { SearchIndex, SearchRow } from "@/lib/search/searchIndex";
import { chooseContinue } from "./continue";

const placement = (slug: string, primary = false) => ({ track_slug: slug, track_title: `${slug} title`, module_key: "m1", module_title: "One", primary });
const row = (id: string, placements = [placement("home")]): SearchRow => ({
   content_id: id,
   type: id.split(".")[0] as SearchRow["type"],
   slug: id.split(".")[1],
   title: id,
   summary: "",
   tags: [],
   access: "free",
   href: `/x/${id}`,
   placements,
});
const index: SearchIndex = {
   items: [row("lesson.a"), row("lesson.b"), row("problem.p"), row("lesson.c"), row("lesson.loose", []), row("knowledge.k")],
   tracks: [
      {
         slug: "home",
         title: "Home",
         modules: [
            { key: "m1", title: "One", items: ["lesson.a", "lesson.b", "problem.p"] },
            { key: "m2", title: "Two", items: ["knowledge.k", "lesson.gone", "lesson.c"] },
         ],
      },
   ],
};
const visited = (id: string, done = false): ItemState => ({
   content_id: id,
   completed_at: done ? "2026-01-01T00:00:00Z" : null,
   last_visited_at: "2026-01-02T00:00:00Z",
   bookmarked_at: null,
   note: null,
   version: 1,
});
const none = async () => false;

describe("chooseContinue", () => {
   it("offers the newest listed Lesson or Problem with its position, reading nothing", async () => {
      const read = vi.fn(none);
      const choice = await chooseContinue([visited("lesson.gone"), visited("knowledge.k"), visited("lesson.b"), visited("lesson.a")], index, read);
      expect(choice).toMatchObject({ eyebrow: "Continue", position: "Module 1 · Lesson 2 of 2", track: { slug: "home" } });
      expect(choice?.row?.content_id).toBe("lesson.b");
      expect(read).not.toHaveBeenCalled();
      expect((await chooseContinue([visited("problem.p")], index, none))?.position).toBe("Module 1 · Practice");
   });

   it("steps past completed items in the Track's order, skipping Knowledge and unlisted entries", async () => {
      const read = vi.fn(async (id: string) => id === "problem.p");
      const choice = await chooseContinue([visited("lesson.b", true)], index, read);
      expect(choice).toMatchObject({ eyebrow: "Up next", position: "Module 2 · Lesson 2 of 2" });
      expect(choice?.row?.content_id).toBe("lesson.c");
      expect(read.mock.calls.flat()).toEqual(["problem.p", "lesson.c"]);
   });

   it("comes back to an earlier step, and says when a Track has none left", async () => {
      expect((await chooseContinue([visited("lesson.c", true)], index, none))?.row?.content_id).toBe("lesson.a");
      const all = async () => true;
      expect(await chooseContinue([visited("lesson.c", true), visited("lesson.loose")], index, all)).toMatchObject({ eyebrow: "Track complete", row: null, track: { slug: "home" } });
   });

   it("counts the Track's listed Lessons and Problems from the completed list, reading no item", async () => {
      const read = vi.fn(none);
      const choice = await chooseContinue([visited("lesson.a", true)], index, read, new Set(["lesson.a", "lesson.b", "lesson.gone", "knowledge.k"]));
      expect(choice).toMatchObject({ eyebrow: "Up next", progress: { done: 2, total: 4 } });
      expect(choice?.row?.content_id).toBe("problem.p");
      const all = new Set(["lesson.a", "lesson.b", "problem.p", "lesson.c"]);
      expect(await chooseContinue([visited("lesson.c", true)], index, read, all)).toMatchObject({ eyebrow: "Track complete", progress: { done: 4, total: 4 } });
      expect(read).not.toHaveBeenCalled();
      expect((await chooseContinue([visited("lesson.a")], index, read))?.progress).toBeNull();
   });

   it("never follows one level with another, nor counts levels as progress", async () => {
      const behavioral = placement("behavioral-interview-preparation", true);
      const levels: SearchIndex = {
         items: [row("lesson.l1", [behavioral]), row("lesson.l2", [behavioral]), row("lesson.loose", [])],
         tracks: [{ slug: "behavioral-interview-preparation", title: "Behavioral", modules: [{ key: "m1", title: "Levels", items: ["lesson.l1", "lesson.l2"] }] }],
      };
      const read = vi.fn(none);
      expect(await chooseContinue([visited("lesson.l1", true)], levels, read, new Set(["lesson.l1"]))).toBeNull();
      const next = await chooseContinue([visited("lesson.l1", true), visited("lesson.loose")], levels, read);
      expect(next?.row?.content_id).toBe("lesson.loose");
      expect(await chooseContinue([visited("lesson.l2")], levels, read, new Set(["lesson.l1"]))).toMatchObject({ eyebrow: "Continue", progress: null });
      expect(read).not.toHaveBeenCalled();
   });

   it("passes over a completed item with no home Track, and offers nothing when a read fails", async () => {
      expect(await chooseContinue([visited("lesson.loose", true)], index, none)).toBeNull();
      expect(await chooseContinue([visited("lesson.a", true)], index, async () => null)).toBeNull();
   });
});
