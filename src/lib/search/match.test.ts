import { describe, expect, it } from "vitest";
import { highlight, searchRows } from "./match";
import type { SearchRow } from "./searchIndex";

const row = (title: string, over: Partial<SearchRow> = {}): SearchRow => ({
   content_id: `lesson.${title}`,
   type: "lesson",
   slug: title,
   title,
   summary: "",
   tags: [],
   access: "free",
   href: "/lessons/x",
   placements: [],
   ...over,
});
const titles = (query: string, rows: SearchRow[]) => searchRows(rows, query).map((r) => r.title);

describe("searchRows", () => {
   const rows = [
      row("Serving a model", { summary: "about cache reuse" }),
      row("Prompt caching", { tags: ["serving"] }),
      row("Observability", { summary: "nothing" }),
      row("Cache design"),
      row("Précis of évaluation"),
   ];

   it("ranks a title start, then a word start, then tags and summaries", () => {
      expect(titles("cach", rows)).toEqual(["Cache design", "Prompt caching", "Serving a model"]);
      expect(titles("serv", rows)).toEqual(["Serving a model", "Observability", "Prompt caching"]);
   });

   it("ignores case and accents, and needs every word", () => {
      expect(titles("PRECIS Evaluation", rows)).toEqual(["Précis of évaluation"]);
      expect(titles("cach serving", rows)).toEqual(["Prompt caching", "Serving a model"]);
      expect(titles("cache zebra", rows)).toEqual([]);
      expect(titles("   ", rows)).toEqual([]);
   });

   it("never matches on the internal practice tags, which are not topics a reader can search", () => {
      const tagged = [row("Feed ranking", { tags: ["practice-ready", "practice-ai-ready", "serving"] })];
      expect(titles("practice", tagged)).toEqual([]);
      expect(titles("practice ready", tagged)).toEqual([]);
      expect(titles("serving", tagged)).toEqual(["Feed ranking"]);
   });
});

describe("highlight", () => {
   it("marks each match in the title as written", () => {
      expect(highlight("Évaluation of evals", "eval")).toEqual([
         { text: "Éval", match: true },
         { text: "uation of ", match: false },
         { text: "eval", match: true },
         { text: "s", match: false },
      ]);
      expect(highlight("Plain", "")).toEqual([{ text: "Plain", match: false }]);
   });
});
