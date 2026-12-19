import { describe, expect, it } from "vitest";
import type { CatalogMeta, CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { buildSearchIndex } from "./searchIndex";

const meta = (id: string, over: Record<string, unknown> = {}): CatalogMeta => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, summary: `About ${slug}`, tags: ["t"], category: null, difficulty: null, level: null, access: "free", ...over } as CatalogMeta;
};
const entry = (id: string, primary: boolean): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: slug, access: "free", primary };
};
const track = (slug: string, items: CatalogOutlineEntry[]): CatalogTrack => ({
   id: `track.${slug}`,
   slug,
   title: `Track ${slug}`,
   summary: "",
   modules: [{ key: "m1", title: "Module one", position: 0, items }],
});

describe("buildSearchIndex", () => {
   const index = buildSearchIndex(
      [track("a", [entry("lesson.shared", false)]), track("b", [entry("lesson.shared", true), entry("lesson.unlisted", true)])],
      [meta("lesson.shared", { access: "premium" }), meta("knowledge.alone"), meta("lesson.odd", { slug: "other" })]
   );

   it("lists each item once, with every placement in Track list order", () => {
      expect(index.items.map((row) => row.content_id)).toEqual(["lesson.shared", "knowledge.alone"]);
      expect(index.items[0].placements.map((p) => [p.track_slug, p.module_key, p.primary])).toEqual([
         ["a", "m1", false],
         ["b", "m1", true],
      ]);
      expect(index.items[0]).toMatchObject({ href: "/lessons/shared", access: "premium" });
      expect(index.items[1].placements).toEqual([]);
   });

   it("carries each Track's ordered outline by content id", () => {
      expect(index.tracks[1]).toEqual({ slug: "b", title: "Track b", modules: [{ key: "m1", title: "Module one", items: ["lesson.shared", "lesson.unlisted"] }] });
   });

   it("picks its fields by name, so no body, section, heading or answer can pass through", () => {
      const leaky = buildSearchIndex([], [meta("lesson.x", { body: { text: "secret" }, sections: ["secret"], headings: ["secret"], answer: "secret" })]);
      expect(Object.keys(leaky.items[0]).sort()).toEqual(["access", "content_id", "href", "placements", "slug", "summary", "tags", "title", "type"]);
      expect(JSON.stringify(leaky)).not.toContain("secret");
   });
});
