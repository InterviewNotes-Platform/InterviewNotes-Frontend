import { describe, expect, it } from "vitest";
import robots from "@/app/robots";
import { isUnindexedPath, publicPageMetadata } from "@/lib/seo";
import { articleSchema, itemCrumbs } from "@/lib/structured-data";
import type { CatalogItem } from "@/lib/catalog/types";

const item = (over: Partial<CatalogItem> = {}) =>
   ({ id: "lesson.one", type: "lesson", slug: "one", title: "One", summary: "About one", access: "free", sections_withheld: false, ...over }) as CatalogItem;

describe("search discovery", () => {
   it.each(["/login", "/signup", "/account/billing", "/prepare", "/prepare/new", "/practice/attempts/1", "/practice/history", "/practice/mocks", "/practice/coding", "/pricing/return", "/api/search-index", "/auth/callback"])(
      "keeps %s out of search",
      (path) => expect(isUnindexedPath(path)).toBe(true)
   );

   it.each(["/", "/practice", "/pricing", "/privacy", "/tracks/a", "/lessons/login", "/knowledge/demo", "/problems/a", "/loginx", "/prepx", "/prep", "/prep/plan"])("leaves %s indexable", (path) =>
      expect(isUnindexedPath(path)).toBe(false)
   );

   it("allows crawling of public pages and names the sitemap", () => {
      expect(robots()).toEqual({
         rules: [
            { userAgent: "*", allow: "/", disallow: ["/api/", "/auth/"] },
            { userAgent: ["GPTBot", "ClaudeBot", "Google-Extended", "Applebot-Extended", "CCBot", "meta-externalagent", "Bytespider"], disallow: "/" },
         ],
         sitemap: "https://interviewnotes.io/sitemap.xml",
      });
   });

   it("gives a public page one canonical URL on the public origin", () => {
      expect(publicPageMetadata({ title: "T", description: "D", path: "/tracks" }).alternates).toEqual({ canonical: "https://interviewnotes.io/tracks" });
   });

   it("describes only a free, complete Lesson or Knowledge entry as a free article", () => {
      expect(articleSchema(item())).toMatchObject({ "@type": "TechArticle", isAccessibleForFree: true, url: "https://interviewnotes.io/lessons/one" });
      expect(articleSchema(item({ access: "premium" }))).toBeNull();
      expect(articleSchema(item({ sections_withheld: true }))).toBeNull();
      expect(articleSchema(item({ id: "problem.one", type: "problem" }))).toBeNull();
   });

   it("builds crumbs through the home Track, or the section of the site without one", () => {
      expect(itemCrumbs(item(), { slug: "genai", title: "GenAI" }).map(({ path }) => path)).toEqual(["/", "/tracks", "/tracks/genai", "/lessons/one"]);
      expect(itemCrumbs(item({ id: "knowledge.one", type: "knowledge" }), null).map(({ path }) => path)).toEqual(["/", "/knowledge", "/knowledge/one"]);
   });
});
