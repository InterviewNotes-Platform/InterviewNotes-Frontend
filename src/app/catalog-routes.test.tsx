import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogTracks } = vi.hoisted(() => ({
   getCatalogItem: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
   getCatalogTrack: vi.fn(),
   listCatalogTracks: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogTracks }));
vi.mock("next/navigation", () => ({
   notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
   },
   usePathname: () => "/tracks",
}));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined }) }));
vi.mock("@/components/mdx/Mermaid", () => ({ Mermaid: () => null }));

import KnowledgePage, * as knowledgeModule from "./knowledge/[slug]/page";
import LessonPage, * as lessonModule from "./lessons/[slug]/page";
import ProblemPage, * as problemModule from "./problems/[slug]/page";
import TrackPage, * as trackModule from "./tracks/[slug]/page";
import TracksPage, * as tracksModule from "./tracks/page";
import AllTracksPage from "./tracks/all/page";
import TrackMapPage from "./tracks/[slug]/map/page";
import ModulePage from "./tracks/[slug]/modules/[moduleKey]/page";
import { itemImage } from "@/lib/seo";

const params = (slug: string) => ({ params: Promise.resolve({ slug }) });
const ITEM = {
   id: "lesson.foo",
   type: "lesson",
   slug: "foo",
   title: "Synthetic Title",
   summary: "Synthetic summary",
   tags: [],
   difficulty: null,
   level: null,
   access: "free",
   category: null,
   body: { format: "markdown@1", text: "Synthetic body." },
   headings: [],
   sections: [],
   sections_withheld: false,
};
const TRACK = { id: "track.foo", slug: "foo", title: "Synthetic Track", summary: "Track summary", modules: [] };

beforeEach(() => {
   vi.clearAllMocks();
   getCatalogItem.mockResolvedValue({ status: "ok", data: ITEM });
   getCatalogItemMeta.mockResolvedValue({ status: "ok", data: ITEM });
   getCatalogTrack.mockResolvedValue({ status: "ok", data: TRACK });
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
   getCatalogRelated.mockResolvedValue({ status: "unavailable", cause: "upstream" });
});

describe("type-based route mapping", () => {
   it.each([
      ["/lessons/{slug}", LessonPage, lessonModule, "lesson"],
      ["/problems/{slug}", ProblemPage, problemModule, "problem"],
      ["/knowledge/{slug}", KnowledgePage, knowledgeModule, "knowledge"],
   ] as const)("%s renders and titles only its own catalog type", async (_route, Page, module, type) => {
      const element = await Page(params("foo"));
      render(await element.type(element.props));
      expect(screen.getByText("Synthetic body.")).toBeInTheDocument();
      expect(getCatalogItem).toHaveBeenCalledExactlyOnceWith(type, "foo", { includeRelated: true });

      expect(await module.generateMetadata(params("foo"))).toEqual({
         title: "Synthetic Title | InterviewNotes",
         description: "Synthetic summary",
         alternates: { canonical: `https://interviewnotes.io${_route.replace("{slug}", "foo")}` },
         openGraph: { title: "Synthetic Title | InterviewNotes", description: "Synthetic summary", url: `https://interviewnotes.io${_route.replace("{slug}", "foo")}`, siteName: "InterviewNotes", type: "website", images: [itemImage(type, "foo", "Synthetic Title")] },
         twitter: { card: "summary_large_image", title: "Synthetic Title | InterviewNotes", description: "Synthetic summary", images: [itemImage(type, "foo", "Synthetic Title").url] },
      });
      expect(getCatalogItemMeta).toHaveBeenCalledExactlyOnceWith(type, "foo");
      expect(getCatalogTrack).not.toHaveBeenCalled();
   });

   it("/tracks/{slug} looks up a Track and never an item", async () => {
      render(await TrackPage(params("foo")));
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Track" })).toBeInTheDocument();
      expect(getCatalogTrack).toHaveBeenCalledExactlyOnceWith("foo");
      expect(getCatalogItem).not.toHaveBeenCalled();
      expect(await trackModule.generateMetadata(params("foo"))).toEqual({
         title: "Synthetic Track | InterviewNotes",
         description: "Track summary",
         alternates: { canonical: `https://interviewnotes.io/tracks/foo` },
         openGraph: { title: "Synthetic Track | InterviewNotes", description: "Track summary", url: `https://interviewnotes.io/tracks/foo`, siteName: "InterviewNotes", type: "website", images: [itemImage("track", "foo", "Synthetic Track")] },
         twitter: { card: "summary_large_image", title: "Synthetic Track | InterviewNotes", description: "Track summary", images: [itemImage("track", "foo", "Synthetic Track").url] },
      });
   });
});

describe("/tracks and /tracks/all (P8-NAV-01, split by integrator 8120822891)", () => {
   const summary = (slug: string) => ({ id: `track.${slug}`, slug, title: `Track ${slug}`, summary: `About ${slug}` });
   const outlineEntry = (type: string, slug: string, access = "free") => ({ id: `${type}.${slug}`, type, slug, title: `Item ${slug}`, access, primary: true });

   it("lists every published Track with concise scope, access summary, and Track links, reading only public Track metadata", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [summary("one"), summary("two")] } });
      getCatalogTrack.mockImplementation(async (slug: string) => ({
         status: "ok",
         data: {
            ...summary(slug),
            modules: [{ key: "m", title: `Module of ${slug}`, position: 1, items: [outlineEntry("lesson", `${slug}-a`), outlineEntry("problem", `${slug}-b`, "premium")] }],
         },
      }));
      render(await AllTracksPage());
      expect(screen.getByRole("heading", { level: 1 })).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Track one", "Track two"]);
      expect(screen.getByRole("link", { name: "Open Track one" })).toHaveAttribute("href", "/tracks/one");
      expect(screen.getByRole("link", { name: "Open Track two" })).toHaveAttribute("href", "/tracks/two");
      expect(screen.getAllByText("1 module · 2 items")).toHaveLength(2);
      expect(screen.getAllByText("1 free · 1 Premium")).toHaveLength(2);
      expect(screen.queryByRole("list", { name: /modules/i })).not.toBeInTheDocument();
      expect(listCatalogTracks).toHaveBeenCalledExactlyOnceWith();
      expect(getCatalogTrack.mock.calls).toEqual([["one"], ["two"]]);
      expect(getCatalogItem).not.toHaveBeenCalled();
      expect(getCatalogItemMeta).not.toHaveBeenCalled();
   });

   it("leaves out a Track that is no longer published and shows no Track the list did not return", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [summary("gone"), summary("live")] } });
      getCatalogTrack.mockImplementation(async (slug: string) => (slug === "gone" ? { status: "notFound" } : { status: "ok", data: { ...summary(slug), modules: [] } }));
      render(await AllTracksPage());
      expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Track live"]);
      expect(screen.queryByText(/Track gone/)).not.toBeInTheDocument();
   });

   it("says unavailable or empty truthfully, without inventing a Track", async () => {
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      render(await AllTracksPage());
      expect(screen.getByText(/temporarily unavailable/)).toBeInTheDocument();
      expect(getCatalogTrack).not.toHaveBeenCalled();
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
      render(await AllTracksPage());
      expect(screen.getAllByRole("status").at(-1)).toHaveTextContent("No Tracks are published yet.");
   });

   it("is rendered per request, never statically", () => {
      expect(tracksModule.dynamic).toBe("force-dynamic");
   });
});

describe("track result states", () => {
   it("shows not-found for an unknown Track", async () => {
      getCatalogTrack.mockResolvedValue({ status: "notFound" });
      await expect(TrackPage(params("nope"))).rejects.toThrow("NEXT_NOT_FOUND");
   });

   it("says retired and unavailable distinctly from not found", async () => {
      getCatalogTrack.mockResolvedValue({ status: "retired" });
      render(await TrackPage(params("old")));
      expect(screen.getByRole("status")).toHaveTextContent("retired");
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      render(await TrackPage(params("old")));
      expect(screen.getAllByRole("status").at(-1)).toHaveTextContent("temporarily unavailable");
   });
});

describe("item routes are never statically built or cached", () => {
   it.each([lessonModule, problemModule, knowledgeModule])("forces dynamic rendering", (module) => {
      expect(module.dynamic).toBe("force-dynamic");
   });
});

const APP = __dirname;
const files = (dir: string): string[] =>
   readdirSync(dir).flatMap((name) => {
      const path = join(dir, name);
      return statSync(path).isDirectory() ? files(path) : /\.(ts|tsx)$/.test(name) && !/\.test\./.test(name) ? [path] : [];
   });
const ROUTE_DIRS = ["lessons", "problems", "knowledge", "practice", "tracks", "_catalog"];
// The private practice workspace routes (P9: attempts, history) are not catalog routes: they read the learner's own attempts in the browser with the
// user's token, so they necessarily name the public API origin and an `[id]` segment. They have their own boundary tests (`src/lib/practice-workspace/boundary.test.ts`,
// `src/app/practice/attempts`, `src/app/practice/history`); this guard keeps covering every other file under `practice`, the Problem index.
// The journal is the same kind of route: the learner's own private entries and plans, read in the browser through the preparation repository.
// The mock interviews are the same kind again: the learner's own mocks, their rounds and their looking-back lines, all private and read in the browser.
const PRIVATE_PRACTICE = ["practice/attempts/", "practice/history/", "practice/journal/", "practice/mocks/"];
const guarded = (dir: string) => files(join(APP, dir)).filter((file) => !PRIVATE_PRACTICE.some((prefix) => relative(APP, file).startsWith(prefix)));
const routeFiles = ROUTE_DIRS.flatMap(guarded);
const read = (path: string) => readFileSync(path, "utf8");

describe("catalog route security boundary", () => {
   it("finds exactly the route files it guards", () => {
      expect(routeFiles.map((f) => relative(APP, f)).sort()).toEqual([
         "_catalog/CatalogItemPage.tsx",
         "_catalog/CatalogRouteError.tsx",
         "_catalog/CatalogRouteGuard.tsx",
         "_catalog/CatalogStateNotice.tsx",
         "_catalog/ItemContent.tsx",
         "_catalog/KnowledgePage.tsx",
         "_catalog/LessonPage.tsx",
         "_catalog/PreviewMarker.tsx",
         "_catalog/ProblemPage.tsx",
         "knowledge/[slug]/error.tsx",
         "knowledge/[slug]/layout.tsx",
         "knowledge/[slug]/page.tsx",
         "knowledge/page.tsx",
         "lessons/[slug]/error.tsx",
         "lessons/[slug]/layout.tsx",
         "lessons/[slug]/page.tsx",
         "practice/coding/page.tsx",
         "practice/page.tsx",
         "problems/[slug]/error.tsx",
         "problems/[slug]/layout.tsx",
         "problems/[slug]/page.tsx",
         "problems/page.tsx",
         "tracks/[slug]/error.tsx",
         "tracks/[slug]/layout.tsx",
         "tracks/[slug]/map/page.tsx",
         "tracks/[slug]/modules/[moduleKey]/layout.tsx",
         "tracks/[slug]/modules/[moduleKey]/page.tsx",
         "tracks/[slug]/page.tsx",
         "tracks/all/page.tsx",
         "tracks/page.tsx",
      ]);
   });

   // Next requires an error boundary to be a client component. Theirs take no catalog data, only `retry`, and may not fetch.
   const ERROR_BOUNDARIES = ["_catalog/CatalogRouteError.tsx", ...["tracks", "lessons", "problems", "knowledge"].map((dir) => `${dir}/[slug]/error.tsx`)];
   it("runs on the server only: no client component and no browser fetch", () => {
      for (const file of routeFiles) {
         const boundary = ERROR_BOUNDARIES.includes(relative(APP, file));
         expect(read(file), file).not.toMatch(boundary ? /\bfetch\(|useEffect/ : /["']use client["']|\bfetch\(|useEffect/);
      }
   });

   it("has no Git access, public env var or credential", () => {
      for (const file of routeFiles) expect(read(file), file).not.toMatch(/github|gitlab|\.git\b|GIT_|NEXT_PUBLIC|process\.env/i);
   });

   // The Knowledge explorer and Practice are the routes with URL state, so they alone may name Next's `searchParams` prop.
   const URL_STATE = { "knowledge/page.tsx": "parseExplorerQuery", "practice/page.tsx": "practiceRedirectQuery", "problems/page.tsx": "parsePracticeQuery" };
   it("accepts no branch, commit or other selector from the URL", () => {
      for (const file of routeFiles) {
         const banned = relative(APP, file) in URL_STATE ? /useSearchParams|branch|commit|[?&](sha|rev|release|ref)=/i : /searchParams|useSearchParams|branch|commit|[?&](sha|rev|release|ref)=/i;
         expect(read(file), file).not.toMatch(banned);
      }
   });

   it.each(Object.entries(URL_STATE))("lets %s read its URL state only through %s, never by key", (route, parser) => {
      const text = read(join(APP, route));
      expect(text).toContain(`${parser}(await searchParams)`);
      expect(text).not.toMatch(/searchParams\s*(\.|\[)/);
   });

   it("never materializes content at build time or opts into shared caching", () => {
      for (const file of routeFiles) {
         expect(read(file), file).not.toMatch(/generateStaticParams|export const (revalidate|fetchCache)|dynamicParams|force-static/);
      }
   });

   it("keeps Track and module context out of the canonical route tree", () => {
      // The one Module route (FE-3 §6.4) lives under its Track; no item route takes Track or Module context.
      const routes = ROUTE_DIRS.flatMap(guarded).map((f) => relative(APP, f)).filter((route) => !route.startsWith("tracks/[slug]/modules/"));
      expect(routes.filter((route) => /\/\[(?!slug\])[^/]+\]/.test(route))).toEqual([]);
   });
});

describe("the retired /learn routes (P8-NAV-01, restored by the design check of 2026-12-27)", () => {
   it("serves exactly the Track, module and curriculum-map pages — no /learn page or legacy chapter route returns", () => {
      // The design check of 2026-12-27 removed the one-day /learn landing and restored its redirect to
      // /tracks: nothing under /learn serves at all. The pin lists everything served, so a resurrected
      // landing or chapter page fails it either way.
      const served = [...files(join(APP, "learn")), ...files(join(APP, "tracks"))]
         .map((f) => relative(APP, f))
         .filter((f) => /(^|\/)(page|route)\.tsx?$/.test(f));
      expect(served.sort()).toEqual(["tracks/[slug]/map/page.tsx", "tracks/[slug]/modules/[moduleKey]/page.tsx", "tracks/[slug]/page.tsx", "tracks/all/page.tsx", "tracks/page.tsx"]);
   });

   it("keeps the legacy components and data, which are retired from serving but not deleted", () => {
      const learn = files(join(APP, "learn")).map((f) => relative(join(APP, "learn"), f)).sort();
      expect(learn).toEqual(["[course]/CourseDetail.tsx", "[course]/story-bank/StoryBankContent.tsx"]);
   });
});

describe("unavailable never becomes not found (N8)", () => {
   beforeEach(() => {
      // Every catalog read fails: the pages render their unavailable shells, and none may answer 404 —
      // a search engine reads 404 as "this page does not exist" and can drop a real page from its results.
      getCatalogItem.mockResolvedValue({ status: "unavailable", cause: "transport" });
      getCatalogItemMeta.mockResolvedValue({ status: "unavailable", cause: "transport" });
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "transport" });
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "transport" });
      getCatalogRelated.mockResolvedValue({ status: "unavailable", cause: "transport" });
   });

   it.each([
      ["Lesson", () => LessonPage(params("foo"))],
      ["Problem", () => ProblemPage(params("foo"))],
      ["Knowledge", () => KnowledgePage(params("foo"))],
      ["Track", () => TrackPage(params("foo"))],
      ["Module", () => ModulePage({ params: Promise.resolve({ slug: "foo", moduleKey: "m1" }) })],
      ["map", () => TrackMapPage(params("foo"))],
   ])("%s renders its shell rather than answering 404", async (_name, page) => {
      // The notFound mock throws NEXT_NOT_FOUND; a page that answered 404 would surface it here.
      const rendered = (await page()) as Parameters<typeof render>[0];
      render(rendered);
   });
});
