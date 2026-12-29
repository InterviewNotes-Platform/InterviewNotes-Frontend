import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import fixture from "../../../tests/e2e/catalog/fixture.json";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogModule, CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";

// Expose Link's `prefetch` so the test can see which targets are never prefetched.
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
      useLinkStatus: () => ({ pending: false }),
   };
});

import { curriculumSummary, TrackCurriculum, TrackHeader } from "./TrackCurriculum";

const entry = (id: string, over: Partial<CatalogOutlineEntry> = {}): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const mod = (key: string, items: CatalogOutlineEntry[]): CatalogModule => ({ key, title: `Part ${key}`, position: 0, items });
const track = (modules: CatalogModule[], over: Partial<CatalogTrack> = {}): CatalogTrack => ({
   id: "track.home",
   slug: "home",
   title: "Home Track",
   summary: "What this Track covers.",
   modules,
   ...over,
});

const TRACK = track([
   mod("basics", [entry("lesson.alpha"), entry("problem.beta")]),
   mod("depth", [entry("lesson.gamma", { access: "premium" }), entry("lesson.delta")]),
   mod("later", []),
]);

const view = (t: CatalogTrack = TRACK, summaries?: ReadonlyMap<string, string> | null) => {
   const curriculum = curriculumOf(t);
   return render(
      <main>
         <TrackHeader track={t} curriculum={curriculum} summaries={summaries} />
         <TrackCurriculum track={t} curriculum={curriculum} />
      </main>
   );
};
const column = (key: string) => screen.getByRole("group", { name: `Part ${key}` });
const rows = (key: string) => within(column(key)).queryAllByRole("listitem");
const steps = (key: string) => rows(key).map((row) => within(row).getByRole("link").getAttribute("href"));

beforeAll(() => {
   Element.prototype.scrollIntoView = vi.fn();
});

describe("TrackHeader", () => {
   it("shows one h1 with the title, the summary and counts derived from the outline", () => {
      view();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1, name: "Home Track" })).toBeInTheDocument();
      expect(screen.getByText("What this Track covers.")).toBeInTheDocument();
      expect(document.querySelector('[data-slot="curriculum-summary"]')).toHaveTextContent(
         "3 modules · 3 lessons · 1 practice problem"
      );
   });

   it("omits a summary the Track does not have instead of inventing one", () => {
      view(track(TRACK.modules, { summary: "" }));
      expect(screen.getByRole("heading", { level: 1 }).parentElement?.querySelectorAll("p")).toHaveLength(2);
   });

   it("invents no outcomes, hours, ratings, learner counts or progress", () => {
      view();
      expect(document.body.textContent).not.toMatch(/\d+\s*(hours?|min|learners?|students?|reviews?|ratings?)|%|★|complete/i);
   });
});

describe("curriculumSummary", () => {
   it("counts only what exists and pluralizes", () => {
      expect(curriculumSummary(curriculumOf(track([mod("a", [entry("lesson.one")])])))).toBe("1 module · 1 lesson");
      expect(curriculumSummary(curriculumOf(track([mod("a", []), mod("b", [])])))).toBe("2 modules");
      expect(curriculumSummary(curriculumOf(track([])))).toBe("");
   });
});

describe("Start action", () => {
   const start = () => screen.getByRole("link", { name: "Start the Track" });

   it("is one link to the first Lesson, with that Lesson named as its description", () => {
      view();
      expect(start()).toHaveAttribute("href", "/lessons/alpha");
      expect(screen.getAllByRole("link", { name: /^Start/ })).toHaveLength(1);
      expect(start()).toHaveAccessibleDescription("Title alpha");
      expect(screen.getByText("Recommended starting point")).toBeInTheDocument();
   });

   it("starts at the first Lesson when a Problem is placed first, in its Module or an earlier one", () => {
      view(track([mod("m", [entry("problem.warmup"), entry("lesson.first")])]));
      expect(start()).toHaveAttribute("href", "/lessons/first");
      document.body.innerHTML = "";
      view(track([mod("drills", [entry("problem.a")]), mod("real", [entry("lesson.next")])]));
      expect(start()).toHaveAttribute("href", "/lessons/next");
   });

   it("skips empty modules and unlinkable entries", () => {
      const bad = entry("lesson.bad", { type: "problem" });
      view(track([mod("empty", []), mod("broken", [bad]), mod("real", [entry("lesson.first")])]));
      expect(start()).toHaveAttribute("href", "/lessons/first");
   });

   it("says a premium first Lesson is Premium before it is followed, and never calls a free one Premium", () => {
      view(track([mod("m", [entry("lesson.paid", { access: "premium" }), entry("lesson.free")])]));
      expect(start()).toHaveAttribute("href", "/lessons/paid");
      expect(start()).toHaveAccessibleDescription(/Premium.*Title paid/);
      document.body.innerHTML = "";
      view(track([mod("m", [entry("lesson.free"), entry("lesson.paid", { access: "premium" })])]));
      expect(start()).not.toHaveAccessibleDescription(/Premium/);
   });

   it("uses no progress or learner-state wording signed out", () => {
      view();
      expect(document.body.textContent).not.toMatch(/continue|resume|progress|where you left|not started|complete/i);
   });

   it("is a calm empty state, with no destination invented, when nothing is linkable", () => {
      view(track([mod("empty", []), mod("broken", [entry("lesson.bad", { type: "problem" })])]));
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      expect(screen.getByText("Nothing is published in this Track yet.")).toBeInTheDocument();
   });

   it("has no Start and no placeholder for a Track that places only Problems (S-TRK-6)", () => {
      view(track([mod("drills", [entry("problem.a"), entry("problem.b")])]));
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      expect(screen.queryByText(/Recommended starting point|Nothing is published/)).not.toBeInTheDocument();
      expect(steps("drills")).toEqual(["/problems/a", "/problems/b"]);
   });
});

describe("the board (FE-3 §6.2)", () => {
   it("has one column per Module in the API's order, named by its title, inside the Track's outline", () => {
      view();
      const outline = screen.getByRole("navigation", { name: "Home Track outline" });
      expect(within(outline).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Part basics", "Part depth", "Part later"]);
      expect(column("basics")).toHaveTextContent("Module 1");
      expect(column("basics")).toHaveTextContent("1 Lesson · 1 Problem");
      expect(column("depth")).toHaveTextContent("2 Lessons");
      expect(outline.querySelector("button")).toBeNull();
   });

   it("lists each Module's steps in order and says so when it has none", () => {
      view();
      expect(steps("basics")).toEqual(["/lessons/alpha", "/problems/beta"]);
      expect(steps("depth")).toEqual(["/lessons/gamma", "/lessons/delta"]);
      expect(rows("later")).toEqual([]);
      expect(column("later")).toHaveTextContent("No published steps yet");
   });

   it("numbers a module by its place among all modules, empty ones included, and leaves a zero count out", () => {
      view(track([mod("empty", []), mod("real", [entry("lesson.one")])]));
      expect(column("real")).toHaveTextContent("Module 2");
      expect(document.body.textContent).not.toMatch(/\b0 (lessons?|problems?)/i);
      expect(document.body.textContent).not.toMatch(/\d+ items?/);
   });

   it("labels a Problem and marks premium entries, which stay links", () => {
      view();
      const [lesson, problem] = rows("basics");
      expect(problem).toHaveTextContent("Problem");
      expect(lesson).not.toHaveTextContent(/Problem|Premium/);
      const premium = within(column("depth")).getByRole("link", { name: /Title gamma/ });
      expect(premium).toHaveAttribute("href", "/lessons/gamma");
      expect(premium).toHaveTextContent("Premium");
   });

   it("links each Module to its own page", () => {
      view();
      expect(within(column("depth")).getByRole("link", { name: "Open Module 2: Part depth" })).toHaveAttribute("href", "/tracks/home/modules/depth");
   });

   it("never prefetches a link, free or premium: only following one reads the next page", () => {
      view();
      const links = screen.getAllByRole("link");
      expect(links.length).toBeGreaterThan(4);
      for (const link of links) expect(link, link.outerHTML).toHaveAttribute("data-prefetch", "false");
   });

   it("shows a Knowledge entry nowhere: a Track places Lessons and Problems only", () => {
      view(track([mod("m", [entry("lesson.one"), entry("knowledge.stray")])]));
      expect(screen.queryByText("Title stray")).not.toBeInTheDocument();
      expect(document.body.textContent).not.toMatch(/knowledge/i);
      expect(column("m")).toHaveTextContent("1 Lesson");
   });

   it("drops an entry that cannot map to a canonical route, and counts only what it shows", () => {
      view(track([mod("m", [entry("lesson.ok"), entry("lesson.bad", { type: "problem", title: "Unsafe" })])]));
      expect(screen.queryByText("Unsafe")).not.toBeInTheDocument();
      expect(rows("m")).toHaveLength(1);
   });

   it("hides decorative marks from assistive technology until there is a state to name", () => {
      view();
      for (const slot of document.querySelectorAll('[data-slot="entry-leading"]')) {
         expect(slot.firstElementChild).toHaveAttribute("aria-hidden", "true");
         expect(slot).toHaveTextContent("");
      }
   });

   it("renders no outline for a Track with no modules, leaving the header to say nothing is published", () => {
      view(track([]));
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
      expect(screen.getByText("Nothing is published in this Track yet.")).toBeInTheDocument();
   });

   it("has no interactive element inside another", () => {
      view();
      const interactive = "a[href], button, input, select, textarea, [tabindex]";
      for (const element of document.querySelectorAll(interactive)) {
         expect(element.parentElement?.closest(interactive), element.outerHTML).toBeNull();
      }
   });
});

describe("Module fragments (S-MOD-4)", () => {
   it("gives each Module column its key as id, so a fragment link still lands on it", () => {
      view();
      for (const key of ["basics", "depth", "later"]) expect(column(key)).toHaveAttribute("id", key);
   });

   it("gives a Module keyed like a shell id no fragment", () => {
      view(track([mod("main-content", [entry("lesson.a")]), mod("depth", [entry("lesson.b")])]));
      expect(document.getElementById("main-content")).toBeNull();
      expect(document.getElementById("depth")).not.toBeNull();
   });

   it("renames the Track page's own ids out of the key grammar, so a Module can be keyed track-start-note", () => {
      view(track([mod("track-start-note", [entry("lesson.a")]), mod("track-support-heading", [entry("problem.p")])]));
      expect([...document.querySelectorAll("#track-start-note, #track-support-heading")]).toHaveLength(2);
      expect(document.getElementById("track_start_note")).not.toBeNull();
      expect(screen.getByRole("link", { name: "Start the Track" })).toHaveAccessibleDescription("Title a");
   });

   it("keeps every id on every fixture Track page unique, a Module key being the only id a slug could be", () => {
      const items = new Map(fixture.items.map((item) => [item.id, item]));
      for (const raw of fixture.tracks) {
         const modules = raw.modules.map((m, position) => ({
            key: m.key,
            title: m.title,
            position,
            items: m.items.flatMap((id) => {
               const item = items.get(id);
               return item ? [{ id, type: item.type, slug: item.slug, title: item.title, access: item.access, primary: true }] : [];
            }),
         }));
         const { unmount } = view(track(modules as CatalogModule[], { id: raw.id, slug: raw.slug, title: raw.title }));
         const ids = [...document.querySelectorAll("[id]")].map((element) => element.id);
         expect(new Set(ids).size, raw.slug).toBe(ids.length);
         const keys = raw.modules.map((m) => m.key);
         for (const id of ids.filter((id) => !keys.includes(id))) expect(id, raw.slug).not.toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
         expect(document.getElementById("main-content"), raw.slug).toBeNull();
         unmount();
      }
   });
});
