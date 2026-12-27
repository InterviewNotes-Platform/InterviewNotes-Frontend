import type { ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack } = vi.hoisted(() => ({
   getCatalogItem: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
   getCatalogTrack: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogTracks: () => Promise.resolve({ status: "ok", data: { tracks: [] } }) }));
vi.mock("next/navigation", () => ({
   notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
   },
}));
vi.mock("@/components/mdx/Mermaid", () => ({ Mermaid: () => null }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
      useLinkStatus: () => ({ pending: false }),
   };
});

import { resolveRsc } from "@/test/renderRsc";
import type { CatalogItem } from "@/lib/catalog/types";
import { CatalogItemPage } from "./CatalogItemPage";

const entry = (id: string, over = {}) => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const meta = (id: string, over = {}) => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, summary: `Summary ${slug}`, tags: [], difficulty: null, level: null, access: "free", ...over };
};

const BODY = "Intro prose.\n\n## First section\n\nText with [RAG](ref:knowledge.rag).\n\n### A subsection\n\nMore.\n\n## Second section\n\nEnd.";
const HEADINGS = [
   { id: "first-section", level: 2, text: "First section" },
   { id: "a-subsection", level: 3, text: "A subsection" },
   { id: "second-section", level: 2, text: "Second section" },
];
const LESSON = {
   ...meta("lesson.item", { title: "Synthetic Lesson", summary: "Synthetic summary.", level: "intermediate", difficulty: "easy" }),
   category: null,
   body: { format: "markdown@1", text: BODY },
   headings: HEADINGS,
   sections: [],
   sections_withheld: false,
} as CatalogItem;
const HOME = {
   id: "track.home",
   slug: "home",
   title: "Home Track",
   summary: "",
   modules: [{ key: "m1", title: "First Module", position: 0, items: [entry("lesson.before"), entry("lesson.item"), entry("lesson.after", { access: "premium" })] }],
};
const RELATIONS = {
   applies: [meta("knowledge.rag", { summary: "RAG summary" })],
   prerequisite: [meta("knowledge.base"), meta("lesson.first")],
   prerequisite_of: [meta("problem.one", { difficulty: "medium" }), meta("problem.two", { access: "premium" }), meta("problem.three")],
   related: [meta("knowledge.rag"), meta("problem.four"), meta("lesson.sibling")],
};
const RELATED = { id: "lesson.item", relations: RELATIONS, placements: [{ track: "home", module: "m1", position: 1, primary: true }] };

const show = async (slug = "item", type: "lesson" | "knowledge" | "problem" = "lesson") => render(await resolveRsc(await CatalogItemPage({ type, slug })));
const heading = (name: string, level?: number) => screen.getByRole("heading", { name, ...(level ? { level } : {}) });
/** Ids on body headings; the page's own group ids contain `_`, which a heading slug cannot. */
const bodyHeadingIds = () => [...document.querySelectorAll("h1[id], h2[id], h3[id], h4[id]")].map((element) => element.id).filter((id) => !id.includes("_"));
const before = (a: Element, b: Element) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

beforeEach(() => {
   vi.clearAllMocks();
   getCatalogItem.mockResolvedValue({ status: "ok", data: LESSON });
   getCatalogItemMeta.mockImplementation(async (type: string, slug: string) => ({ status: "ok", data: slug === "item" ? LESSON : meta(`${type}.${slug}`) }));
   getCatalogRelated.mockResolvedValue({ status: "ok", data: RELATED });
   getCatalogTrack.mockImplementation(async (slug: string) => (slug === "home" ? { status: "ok", data: HOME } : { status: "notFound" }));
});

describe("a readable Lesson", () => {
   it("has exactly one h1, then ordered h2/h3 headings from the body", async () => {
      await show();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(heading("Synthetic Lesson", 1)).toBeInTheDocument();
      expect(heading("First section", 2)).toHaveAttribute("id", "first-section");
      expect(heading("A subsection", 3)).toHaveAttribute("id", "a-subsection");
      expect(heading("Second section", 2)).toHaveAttribute("id", "second-section");
   });

   it("leads with where it sits, its title, its summary and one quiet metadata line", async () => {
      await show();
      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(crumbs).toHaveTextContent(/Tracks\s*\/\s*Home Track\s*\/\s*First Module/);
      expect(screen.getByText("Synthetic summary.")).toBeInTheDocument();
      // FE-3L R3: the level already derives from difficulty, so the line shows the level only.
      expect(screen.getByText("Intermediate").closest("p")).toHaveTextContent(/Level: Intermediate/);
      expect(screen.getByText("Intermediate").closest("p")).not.toHaveTextContent(/Difficulty/);
      before(crumbs, heading("Synthetic Lesson", 1));
   });

   it("lists headings in contents, linking the API's ids, for both the sticky column and the disclosure", async () => {
      await show();
      // P8-T27: the full opening contents; the docked section bar's list opens on demand.
      const opening = screen.getByRole("navigation", { name: "In this lesson" });
      expect(within(opening).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["#first-section", "#a-subsection", "#second-section"]);
      expect(within(screen.getByRole("navigation", { name: "Lesson sections" })).getByRole("button", { expanded: false })).toHaveAttribute("aria-controls", "lesson-dock-list");
   });

   it("reads in the intended order: orientation, Builds on, contents, body, Next, Knowledge, Practice, Problems, curriculum, secondary", async () => {
      await show();
      const sequence = [
         screen.getByRole("navigation", { name: "Breadcrumb" }),
         screen.getByText("Module 1 of 1 · Lesson 2 of 3"),
         heading("Synthetic Lesson", 1),
         heading("Builds on", 2),
         screen.getByRole("navigation", { name: "In this lesson" }),
         heading("First section", 2),
         screen.getByRole("navigation", { name: "Next in Home Track" }),
         heading("Related Knowledge", 2),
         heading("Practice", 2),
         heading("Related Problems", 2),
         screen.getByRole("navigation", { name: "Curriculum" }),
         heading("Related Lessons", 2),
         screen.getByText("Full outline of Home Track"),
      ];
      for (const [a, b] of sequence.slice(1).map((el, i) => [sequence[i], el] as const)) before(a, b);
   });

   // P8-T27: one centred 736 px editorial column; the contents open the page instead of a rail, and the Track sidebar is the shell's.
   it("lays out one centred reading column, the Track sidebar being the shell's (A-5, P8-T26, P8-T27)", async () => {
      const { container } = await show();
      expect(container.querySelector("main > div")).toHaveClass("mx-auto", "max-w-reading");
      expect(container.querySelector("main > div")).toHaveAttribute("data-lesson-reader");
      expect(container.querySelector("main")?.closest("[data-reader]")).toHaveAttribute("data-reader-surface", "paper");
      expect(screen.getByRole("navigation", { name: "Track contents" }).closest("main")).toBeNull();
   });

   it("renders Knowledge references quietly and canonically inside the body", async () => {
      await show();
      const ref = within(document.body).getAllByRole("link", { name: "RAG" })[0];
      expect(ref).toHaveAttribute("href", "/knowledge/rag");
      expect(ref).toHaveAttribute("data-reference", "knowledge");
   });
});

describe("a Lesson's orientation", () => {
   it("links the Module to its location on the Track page and states the position within the home Track", async () => {
      await show();
      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(within(crumbs).getByRole("link", { name: "First Module" })).toHaveAttribute("href", "/tracks/home/modules/m1");
      expect(within(crumbs).getByRole("link", { name: "First Module" })).toHaveAttribute("data-prefetch", "false");
      const position = screen.getByText("Module 1 of 1 · Lesson 2 of 3");
      expect(position).not.toHaveTextContent(/complet|continue|resume|progress/i);
      expect(position.previousElementSibling).toBe(crumbs);
      expect(document.querySelector('[data-slot="place-chip"]')).toHaveTextContent(/^Home.* · Module 1( · chapter 1 of \d+)?$/);
      expect(document.querySelector(".lesson-kicker")).toBeNull();
   });

   it("shows no Module location, position or invented metadata when the Track does not place the Lesson", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.other")] }] } });
      await show();
      expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
      expect(screen.queryByText(/Module \d+ of/)).not.toBeInTheDocument();
      expect(document.querySelector(".lesson-kicker")).toHaveTextContent(/^Lesson$/);
      expect(heading("Synthetic Lesson", 1)).toBeInTheDocument();
   });

   it("renders no Builds on when there are no prerequisites", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: {} } });
      await show();
      expect(screen.queryByRole("region", { name: "Builds on" })).not.toBeInTheDocument();
   });
});

describe("the Track sidebar (A-5, S6-RDR)", () => {
   const sidebar = () => screen.getByRole("navigation", { name: "Track contents" });

   it("lists the home Track's outline in order from the Track the page already read, marking the current Lesson", async () => {
      await show();
      expect(within(sidebar()).getByRole("link", { name: "Home Track" })).toHaveAttribute("href", "/tracks/home");
      const links = within(sidebar()).getAllByRole("link").slice(1);
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/lessons/before", "/lessons/item", "/lessons/after", "/tracks/home"]);
      expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual(["/lessons/item"]);
      expect(within(sidebar()).getByRole("link", { name: /Title after/ })).toHaveTextContent("Premium");
      expect(sidebar().querySelector("details")).toHaveAttribute("open");
      expect(getCatalogTrack).toHaveBeenCalledTimes(1);
   });

   // P8-T26: the sidebar is the shell's rail, before the page's <main>; the bottom outline gives way where the rail exists (md).
   it("sits in the shell's rail before the page, and replaces the bottom outline from md", async () => {
      await show();
      before(sidebar(), screen.getByRole("main"));
      expect(sidebar().closest("#reader-track-sidebar")).not.toBeNull();
      expect(screen.getByText("Full outline of Home Track").closest("details")).toHaveClass("lg:hidden");
   });

   // P8-T26: the drawer's control is in the shell's top bar, before the page, and shows below md.
   it("opens the same outline in a drawer from the shell's Track contents control below md", async () => {
      await show();
      const control = screen.getByRole("button", { name: "Track contents" });
      expect(control.parentElement).toHaveClass("lg:hidden");
      before(control, screen.getByRole("navigation", { name: "Breadcrumb" }));
      fireEvent.click(control);
      const drawer = screen.getByRole("dialog", { name: "Home Track" });
      expect(within(drawer).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/tracks/home", "/lessons/before", "/lessons/item", "/lessons/after", "/tracks/home"]);
      expect(getCatalogTrack).toHaveBeenCalledTimes(1);
   });

   it("is absent, with today's layout and bottom outline, when the Track does not place the Lesson", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.other")] }] } });
      await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
   });

   it("is absent when the Track outline read fails, and the bottom outline is not hidden by it", async () => {
      getCatalogTrack.mockResolvedValue({ status: "unavailable" });
      await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(heading("Synthetic Lesson", 1)).toBeInTheDocument();
   });

   it("is absent from a locked Lesson", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
   });
});

describe("a Lesson's relations", () => {
   it("shows what it builds on near the top as one inline line, naming each type, in the API's order", async () => {
      await show();
      const group = screen.getByRole("region", { name: "Builds on" });
      expect(within(group).getAllByRole("link").map((link) => [link.textContent, link.getAttribute("href")])).toEqual([
         ["Title base", "/knowledge/base"],
         ["Title first", "/lessons/first"],
      ]);
      expect(within(group).getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Title baseKnowledge", "Title firstLesson"]);
      expect(group).not.toHaveTextContent(/Summary|require|must|locked|warning/i);
      expect(screen.queryByText("Prerequisites")).not.toBeInTheDocument();
   });

   it("shows Related Knowledge from `applies` and `related`, once each, with no prerequisite repeated", async () => {
      await show();
      const group = screen.getByRole("region", { name: "Related Knowledge" });
      expect(within(group).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/knowledge/rag"]);
      // BODY references RAG, so its summary is offered at that reference instead (S-KNW-6)
      expect(within(group).queryByText("RAG summary")).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Related Lessons" })).toHaveTextContent("Title sibling");
   });

   it("keeps a Related Knowledge summary when the body offers none in context", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...LESSON, body: { format: "markdown@1", text: "Plain body." }, headings: [] } });
      await show();
      expect(within(screen.getByRole("region", { name: "Related Knowledge" })).getByText("RAG summary")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /^About / })).not.toBeInTheDocument();
   });

   it("makes one strong Practice transition of at most two `prerequisite_of` Problems, in the API's order", async () => {
      await show();
      const practice = screen.getByRole("region", { name: "Practice" });
      expect(within(practice).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/one", "/problems/two"]);
      expect(within(practice).getByText("Premium")).toBeInTheDocument();
      expect(screen.getAllByRole("heading", { name: "Practice" })).toHaveLength(1);
   });

   it("renders the Practice and Next navigation without the enrichment, degraded only in its detail (R-24)", async () => {
      // The no-JavaScript reader is owed the public navigation the close carries: every Practice link, title, access
      // mark and the placement/prerequisite relevance, and the Next Lesson's link. Only the shared-Knowledge clause,
      // metadata the relations never carried, and the Next summary wait for the enrichment.
      const { LessonClose } = await import("./LessonPage");
      const { loadItemNavigationCore } = await import("@/lib/catalog/navigation");
      const navigation = await loadItemNavigationCore("lesson", "item");
      render(<LessonClose item={LESSON} navigation={navigation!} enrichment={null} />);
      const practice = screen.getByRole("region", { name: "Practice" });
      expect(within(practice).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/one", "/problems/two"]);
      expect(within(practice).getByText("Premium")).toBeInTheDocument();
      expect(within(practice).getAllByRole("listitem")[0].textContent).toContain("Builds on this lesson");
      const next = screen.getByRole("navigation", { name: "Next in Home Track" });
      expect(within(next).getByRole("link")).toHaveAttribute("href", "/lessons/after");
   });

   it("keeps other Problems quiet, below, and never in both places", async () => {
      await show();
      const quiet = screen.getByRole("region", { name: "Related Problems" });
      expect(within(quiet).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/three", "/problems/four"]);
      const all = screen.getAllByRole("link").map((link) => link.getAttribute("href"));
      for (const href of ["/problems/one", "/problems/two", "/problems/three", "/problems/four"]) {
         expect(all.filter((candidate) => candidate === href), href).toHaveLength(1);
      }
   });

   it("states why each Practice Problem is there, from its bases, and shows nothing from inside the Problem (S-PRC-5, S-PRC-7)", async () => {
      await show();
      const [one, two] = within(screen.getByRole("region", { name: "Practice" })).getAllByRole("listitem");
      expect(one.textContent).toBe("ProblemTitle oneSummary oneMediumBuilds on this lesson");
      expect(two).toHaveTextContent("Builds on this lesson");
      expect(within(one).getByRole("link")).toHaveAccessibleName("Title one");
   });

   it("renders the Next lesson once: a Next that is also related stays in the Next block and leaves Related Lessons (S-LSN-16)", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { related: [meta("lesson.after"), meta("lesson.sibling")] } } });
      await show();
      // The docked section bar's › end is the Track's next item by design (§4.2), not a second offer of the Lesson.
      const outsideOutline = screen.getAllByRole("link").filter((link) => !link.closest("details") && !link.closest('[aria-label="Lesson sections"]'));
      expect(outsideOutline.filter((link) => link.getAttribute("href") === "/lessons/after")).toHaveLength(1);
      expect(within(screen.getByRole("navigation", { name: "Next in Home Track" })).getByRole("link")).toHaveAttribute("href", "/lessons/after");
      expect(within(screen.getByRole("region", { name: "Related Lessons" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/lessons/sibling"]);
   });

   it("drops Related Lessons entirely when the Next lesson was its only member", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { related: [meta("lesson.after")] } } });
      await show();
      expect(screen.queryByRole("heading", { name: "Related Lessons" })).not.toBeInTheDocument();
   });

   it("does not merge two different Lessons that share a title, only the same id", async () => {
      getCatalogRelated.mockResolvedValue({
         status: "ok",
         data: { ...RELATED, relations: { related: [meta("lesson.after", { title: "Same title" }), meta("lesson.twin", { title: "Same title" })] } },
      });
      await show();
      expect(within(screen.getByRole("region", { name: "Related Lessons" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/lessons/twin"]);
   });

   it("keeps a Builds on item out of Related Knowledge and Related Lessons (S-KNW-5)", async () => {
      getCatalogRelated.mockResolvedValue({
         status: "ok",
         data: { ...RELATED, relations: { prerequisite: [meta("knowledge.base"), meta("lesson.first")], related: [meta("knowledge.base"), meta("lesson.first"), meta("knowledge.other")] } },
      });
      await show();
      expect(within(screen.getByRole("region", { name: "Related Knowledge" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/knowledge/other"]);
      expect(screen.queryByRole("heading", { name: "Related Lessons" })).not.toBeInTheDocument();
   });

   it("lists a Practice overflow Problem under Related Problems once, and a Problem shown in Practice never there (S-PRC-3, S-PRC-4)", async () => {
      getCatalogRelated.mockResolvedValue({
         status: "ok",
         data: { ...RELATED, relations: { prerequisite_of: [meta("problem.one"), meta("problem.two"), meta("problem.three")], related: [meta("problem.one"), meta("problem.five")] } },
      });
      await show();
      expect(within(screen.getByRole("region", { name: "Related Problems" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/three", "/problems/five"]);
   });

   it("shows an Interposed Problem in Practice with its Placement basis, and neither repeats nor invents it under Related Problems", async () => {
      getCatalogTrack.mockResolvedValue({
         status: "ok",
         data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.item"), entry("problem.interposed"), entry("problem.second"), entry("problem.third"), entry("lesson.after")] }] },
      });
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { related: [meta("problem.other")] } } });
      await show();
      const practice = within(screen.getByRole("region", { name: "Practice" }));
      expect(practice.getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/interposed", "/problems/second"]);
      expect(practice.getAllByRole("listitem")[0]).toHaveTextContent("Practice for this part of First Module");
      expect(within(screen.getByRole("region", { name: "Related Problems" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/other"]);
   });

   it("never prefetches a catalog link outside the header, so the page reads nothing it did not render", async () => {
      await show();
      const links = within(document.querySelector("main")!).getAllByRole("link").filter((link) => link.getAttribute("href")!.startsWith("/") && !link.getAttribute("href")!.startsWith("#"));
      expect(links.length).toBeGreaterThan(10);
      for (const link of links) expect(link, link.getAttribute("href")!).toHaveAttribute("data-prefetch", "false");
   });

   it("renders no group, heading or divider for a Lesson with no relations", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: {}, placements: [] } });
      await show();
      for (const name of ["Builds on", "Related Knowledge", "Related Lessons", "Practice", "Related Problems"]) {
         expect(screen.queryByRole("heading", { name })).not.toBeInTheDocument();
      }
      expect(heading("First section", 2)).toBeInTheDocument();
      // what remains of an empty zone is a wrapper that hides itself, so no margin or divider shows
      for (const empty of document.querySelectorAll("main div:empty")) expect(empty).toHaveClass("empty:hidden");
   });

   it("renders only the groups it has", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { related: [meta("problem.only")] } } });
      await show();
      expect(heading("Related Problems", 2)).toBeInTheDocument();
      for (const name of ["Builds on", "Related Knowledge", "Practice"]) {
         expect(screen.queryByRole("heading", { name })).not.toBeInTheDocument();
      }
   });
});

describe("a Lesson's close", () => {
   it("offers one Next lesson, the home Track's canonical next, with its public summary and premium marker", async () => {
      await show();
      const nav = screen.getByRole("navigation", { name: "Next in Home Track" });
      const next = within(nav).getByRole("link", { name: "Next lesson: Title after, premium" });
      expect(within(nav).getAllByRole("link")).toEqual([next]);
      expect(next).toHaveAttribute("href", "/lessons/after");
      expect(next).toHaveAttribute("data-prefetch", "false");
      expect(next).toHaveTextContent("Next lesson");
      expect(next).toHaveTextContent("Title after");
      expect(next).toHaveTextContent("Summary after");
      expect(next).toHaveTextContent("Premium");
      expect(nav).not.toHaveTextContent(/previous/i);
   });

   it("keeps the Next summary to the public meta, so a premium Next shows nothing from its body or relations", async () => {
      await show();
      expect(getCatalogItemMeta).toHaveBeenCalledExactlyOnceWith("lesson", "after");
      expect(getCatalogItem).toHaveBeenCalledExactlyOnceWith("lesson", "item", { includeRelated: true });
   });

   it("renders Next with its title alone when the summary read fails", async () => {
      getCatalogItemMeta.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await show();
      const next = screen.getByRole("link", { name: /^Next lesson: Title after/ });
      expect(next).toHaveAttribute("href", "/lessons/after");
      expect(next).not.toHaveTextContent("Summary");
      expect(document.body).not.toHaveTextContent(/upstream|unavailable/i);
   });

   it("makes Next the only primary-styled action of the close", async () => {
      await show();
      const primary = [...document.querySelectorAll("main a")].filter((link) => link.getAttribute("data-variant") === "default");
      expect(primary.map((link) => link.getAttribute("href"))).toEqual(["/lessons/after"]);
      expect(document.querySelector("main [class*='fixed'], main [class*='sticky'][class*='bottom']")).toBeNull();
   });

   it("never makes a Problem the Next lesson: Lesson, Problem, Lesson reads Lesson to Lesson", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.item"), entry("problem.between"), entry("lesson.after")] }] } });
      await show();
      expect(screen.getByRole("link", { name: /^Next lesson: Title after/ })).toHaveAttribute("href", "/lessons/after");
      expect(within(screen.getByRole("navigation", { name: "Next in Home Track" })).queryByRole("link", { name: /between/ })).not.toBeInTheDocument();
   });

   it("replaces Next with End of Track for the last Lesson: position, not achievement, and a link to the Track", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.before"), entry("lesson.item"), entry("problem.trailing")] }] } });
      await show();
      const end = screen.getByRole("navigation", { name: "End of Home Track" });
      expect(end).toHaveTextContent("End of Home Track");
      expect(end).toHaveTextContent("This is the last lesson in this track.");
      expect(within(end).getByRole("link", { name: "Back to Home Track" })).toHaveAttribute("href", "/tracks/home");
      expect(screen.queryByRole("navigation", { name: /^Next in/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Next lesson/ })).not.toBeInTheDocument();
      expect(getCatalogItemMeta.mock.calls).toEqual([["problem", "trailing"]]); // no Next read; the trailing Problem's public meta
      expect(end.textContent).not.toMatch(/complet|finish|done|congratulat|well done|\d+\s?%|✓|✔/i);
   });

   it("ends the Track on its last Lesson even when the Track holds only that Lesson, and names no other Track", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, placements: [...RELATED.placements, { track: "other", module: "x", position: 0, primary: false }] } });
      getCatalogTrack.mockImplementation(async (slug: string) => ({ status: "ok", data: slug === "home" ? { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.item")] }] } : { ...HOME, id: "track.other", slug: "other", title: "Other Track", modules: [{ ...HOME.modules[0], key: "x", items: [entry("lesson.item"), entry("lesson.elsewhere")] }] } }));
      await show();
      expect(screen.getByRole("navigation", { name: "End of Home Track" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /elsewhere/ })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Other Track" })).toHaveAttribute("href", "/tracks/other");
   });

   it("closes with the Curriculum block: Module m of M, Back to module at its location, and a quiet Previous lesson", async () => {
      await show();
      const block = screen.getByRole("navigation", { name: "Curriculum" });
      expect(block).toHaveTextContent("Module 1 of 1");
      const back = within(block).getByRole("link", { name: "Back to module: First Module" });
      expect(back).toHaveAttribute("href", "/tracks/home/modules/m1");
      expect(back).toHaveAttribute("data-prefetch", "false");
      // P8-T27: Previous moved from this block to the "Previous in the Track" card (§4.2): type, access and Module, public outline only.
      expect(within(block).queryByRole("link", { name: /^Previous lesson/ })).not.toBeInTheDocument();
      const previous = within(screen.getByRole("navigation", { name: "Previous in Home Track" })).getByRole("link", { name: "Previous lesson: Title before" });
      expect(previous).toHaveAttribute("href", "/lessons/before");
      expect(previous).toHaveAttribute("data-prefetch", "false");
      expect(previous).toHaveAccessibleDescription("Lesson · Free · First Module");
   });

   it("leaves out Previous when there is none, and keeps Back to module", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.item"), entry("lesson.after")] }] } });
      await show();
      expect(screen.queryByRole("link", { name: /^Previous lesson/ })).not.toBeInTheDocument();
      expect(within(screen.getByRole("navigation", { name: "Curriculum" })).getByRole("link", { name: /^Back to module/ })).toBeInTheDocument();
      // At the start of the Track the card leads to its overview instead (§4.2).
      expect(within(screen.getByRole("navigation", { name: "Previous in Home Track" })).getByRole("link", { name: "Track overview: Home Track" })).toHaveAttribute("href", "/tracks/home");
   });

   it("drops the per-Module item list from the Lesson page and keeps the collapsed full outline", async () => {
      await show();
      expect(screen.queryByRole("navigation", { name: "Module: First Module" })).not.toBeInTheDocument();
      expect(screen.queryByText(/In this module/)).not.toBeInTheDocument();
      const outline = screen.getByText("Full outline of Home Track").closest("details")!;
      expect(outline).not.toHaveAttribute("open");
      expect(within(outline).getByRole("link", { name: "Title item" })).toHaveAttribute("aria-current", "page");
   });

   it("moves Related Lessons, with their summaries, into the secondary group after the Curriculum block", async () => {
      await show();
      const related = screen.getByRole("region", { name: "Related Lessons" });
      expect(related).toHaveTextContent("Summary sibling");
      before(screen.getByRole("navigation", { name: "Curriculum" }), related);
   });

   it("gives a Lesson with no home Track no Next, End of Track, Curriculum or position, and starts its close at Related Knowledge", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, placements: [] } });
      await show();
      for (const name of [/^Next in/, /^End of/, "Curriculum", "Breadcrumb"]) expect(screen.queryByRole("navigation", { name })).not.toBeInTheDocument();
      expect(screen.queryByText(/Full outline/)).not.toBeInTheDocument();
      expect(getCatalogItemMeta).not.toHaveBeenCalled();
      expect(heading("Related Knowledge", 2)).toBeInTheDocument();
      for (const empty of document.querySelectorAll("main div:empty")) expect(empty).toHaveClass("empty:hidden");
   });

   it("follows the home Track for Next, and keeps the other Track as navigation only", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, placements: [{ track: "other", module: "x", position: 0, primary: false }, ...RELATED.placements] } });
      getCatalogTrack.mockImplementation(async (slug: string) => ({
         status: "ok",
         data: slug === "home" ? HOME : { ...HOME, id: "track.other", slug: "other", title: "Other Track", modules: [{ ...HOME.modules[0], key: "x", items: [entry("lesson.item"), entry("lesson.elsewhere")] }] },
      }));
      await show();
      expect(screen.getByRole("link", { name: /^Next lesson: Title after/ })).toHaveAttribute("href", "/lessons/after");
      expect(screen.queryByRole("link", { name: /elsewhere/ })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Other Track" })).toBeInTheDocument();
   });

   it("renders the Next lesson even when the Lesson has no relations at all", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: {} } });
      await show();
      expect(screen.getByRole("link", { name: /^Next lesson: Title after/ })).toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Curriculum" })).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /Related|Practice/ })).not.toBeInTheDocument();
   });

   it("is a type-based route for every link except the Tracks index", async () => {
      await show();
      // The site footer (P8-T26) holds the header's site-wide destinations, not catalog links.
      for (const href of screen.getAllByRole("link").filter((link) => !link.closest("footer")).map((link) => link.getAttribute("href")!).filter((href) => !href.startsWith("#") && href !== "/tracks" && href !== "/tracks/home/modules/m1")) {
         expect(href).toMatch(/^\/(lessons|problems|knowledge|tracks)\/[a-z0-9]+(-[a-z0-9]+)*$/);
      }
   });

   it("fetches the item once, its relations once and Tracks only; no other item's body", async () => {
      await show();
      expect(getCatalogItem).toHaveBeenCalledExactlyOnceWith("lesson", "item", { includeRelated: true });
      // P3-T6: one relation read per shown Practice Problem (the Lesson applies Knowledge); their metas came with the relations
      expect(getCatalogRelated.mock.calls).toEqual([["lesson", "item"], ["problem", "one"], ["problem", "two"]]);
      expect(getCatalogItemMeta).toHaveBeenCalledExactlyOnceWith("lesson", "after");
      expect(getCatalogTrack.mock.calls.map(([slug]) => slug)).toEqual(["home"]);
   });

   it("still reads when relationships are unavailable: body and contents, nothing invented", async () => {
      getCatalogRelated.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await show();
      expect(heading("First section", 2)).toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
      // The phone's step bar outside `main` still steps between the body's own chapters; no neighbour is invented.
      expect(within(screen.getByRole("main")).queryByRole("link", { name: /Previous|Next/ })).not.toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(/upstream|unavailable/i);
   });
});

describe("contents are only offered when they can work", () => {
   const withHeadings = (text: string, headings: unknown[]) =>
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...LESSON, body: { format: "markdown@1", text }, headings } });

   it("is absent below two h2/h3 headings: no rail column, and a single reading column where no sidebar takes the page", async () => {
      withHeadings("## Only\n\nText.", [{ id: "only", level: 2, text: "Only" }]);
      const { container } = await show();
      expect(screen.queryByRole("navigation", { name: "In this lesson" })).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Lesson sections" })).not.toBeInTheDocument();
      expect(container.querySelector("main > div")?.className).not.toContain("12rem");
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.other")] }] } });
      const unplaced = await show();
      expect(unplaced.container.querySelector("main > div")).toHaveClass("max-w-reading");
      expect(unplaced.container.querySelector("main > div")).not.toHaveClass("lg:grid");
   });

   it("is absent when the API's headings do not match the rendered ones, so no link points nowhere", async () => {
      withHeadings("## One\n\n## Two", [{ id: "one", level: 2, text: "One" }]);
      await show();
      expect(screen.queryByRole("navigation", { name: "In this lesson" })).not.toBeInTheDocument();
      expect(bodyHeadingIds()).toEqual([]);
   });

   it("is absent for duplicate ids rather than rewriting them", async () => {
      withHeadings("## A\n\n## B", [{ id: "x", level: 2, text: "A" }, { id: "x", level: 2, text: "B" }]);
      await show();
      expect(screen.queryByRole("navigation", { name: "In this lesson" })).not.toBeInTheDocument();
      expect(bodyHeadingIds()).toEqual([]);
   });
});

// N5 (specs#479): the chapter total counts the level-2 headings themselves, never the contents list — the list is
// suppressed below two entries, but the numbering is the headings' own. Anchoring guarantees the metadata and the
// rendered headings are one set, so the total is exactly the count of headings that render.
describe("the chapter count counts the headings, not the suppressed contents list (N5)", () => {
   const readerTotal = () => {
      const frame = document.querySelector("[data-lesson-reader]");
      const style = frame?.getAttribute("style") ?? "";
      return /lesson-chapters-total\s+(\d+)/.exec(style)?.[1] ?? null;
   };

   it("a one-chapter Lesson counts 1 — the folio suppression never zeroes the total", async () => {
      getCatalogItem.mockResolvedValue({
         status: "ok",
         data: { ...LESSON, body: { format: "markdown@1", text: "Intro.\n\n## Only chapter\n\nText." }, headings: [{ id: "only-chapter", level: 2, text: "Only chapter" }] },
      });
      await show();
      // The folio is suppressed for a single entry, exactly as before.
      expect(screen.queryByRole("navigation", { name: "In this lesson" })).not.toBeInTheDocument();
      // But the chapter opens with its own number out of its own total: 1 of 1, never 1 of 0.
      expect(readerTotal()).toBe("1");
      expect(bodyHeadingIds()).toEqual(["only-chapter"]);
   });

   it("a two-chapter Lesson counts 2, and section-level headings never enter the total", async () => {
      await show();
      expect(readerTotal()).toBe("2");
   });

   it("a Lesson without chapters keeps a zero total and renders no numbered heading at all", async () => {
      getCatalogItem.mockResolvedValue({
         status: "ok",
         data: { ...LESSON, body: { format: "markdown@1", text: "Intro prose only, no headings." }, headings: [] },
      });
      await show();
      expect(readerTotal()).toBe("0");
      expect(bodyHeadingIds()).toEqual([]);
   });
});

describe("a locked Lesson", () => {
   it.each(["unauthenticated", "unentitled"] as const)("shows only public metadata and a notice to a %s reader", async (status) => {
      getCatalogItem.mockResolvedValue({ status });
      getCatalogItemMeta.mockResolvedValue({ status: "ok", data: { ...LESSON, access: "premium" } });
      await show();

      expect(heading("Synthetic Lesson", 1)).toBeInTheDocument();
      expect(screen.getByText("Synthetic summary.")).toBeInTheDocument();
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(screen.getByText("Premium")).toBeInTheDocument();

      expect(screen.queryByText(/Intro prose/)).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation")).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Lesson sections" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: /First section|Builds on|Related|Practice/ })).not.toBeInTheDocument();
      expect(document.querySelectorAll("[id]")).toHaveLength(0);
      expect(getCatalogRelated).not.toHaveBeenCalled();
      expect(getCatalogTrack).not.toHaveBeenCalled();
   });
});

describe("other item pages keep their own contract", () => {
   const KNOWLEDGE = { ...meta("knowledge.rag"), category: "concept", body: null, headings: [], sections: [{ id: "definition", type: "definition", title: "Definition", body: { format: "markdown@1", text: "A [Lesson](ref:lesson.x) ref and\n\n## Inner\n\ntext" } }], sections_withheld: false };

   const open = async (type: "knowledge" | "problem", item: typeof KNOWLEDGE) => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: item });
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { id: item.id, relations: RELATIONS, placements: RELATED.placements } });
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("lesson.before"), entry(item.id)] }] } });
      await show(item.slug, type);
   };

   it("a problem page has its own Design breadcrumb and worked-design chrome, and no Lesson breadcrumb, contents or Practice transition", async () => {
      // The body section is Depth material by type (RD-1 §2): the reference choice shows it, exactly as a
      // reader who chose everything sees it — the pre-paint record is what the controller adopts.
      document.documentElement.dataset.depth = "reference";
      await open("problem", { ...KNOWLEDGE, ...meta("problem.rag"), category: "system_design" });
      delete document.documentElement.dataset.depth;

      expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Design");
      expect(screen.getByRole("navigation", { name: "Breadcrumb" })).not.toHaveTextContent("Learn");
      expect(screen.queryByRole("navigation", { name: "Track context" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Related content" })).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "In this lesson" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Practice" })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Lesson" })).not.toHaveAttribute("data-reference");
      expect(document.querySelector("#definition")!.querySelectorAll("[id], [tabindex]")).toHaveLength(0);
   });

   it("a knowledge page has its own Knowledge breadcrumb and no Lesson or Track chrome, Practice transition or reading mode", async () => {
      await open("knowledge", { ...KNOWLEDGE });

      expect(screen.getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Knowledge");
      expect(screen.queryByRole("navigation", { name: "Track context" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Related content" })).not.toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Practice" })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Lesson" })).not.toHaveAttribute("data-reference");
      expect(document.querySelector("#definition")!.querySelectorAll("[id], [tabindex]")).toHaveLength(0);
   });
});

describe("Knowledge in context (P3-T7)", () => {
   const toggle = () => screen.getByRole("button", { name: "About Title rag" });

   it("offers the first reference's Knowledge summary there, and lists the item in Related Knowledge without its summary", async () => {
      await show();
      fireEvent.click(toggle());
      expect(screen.getByRole("group", { name: "About Title rag" })).toHaveTextContent("RAG summary");
      expect(screen.getAllByText("RAG summary")).toHaveLength(1);
      const group = screen.getByRole("region", { name: "Related Knowledge" });
      expect(within(group).getByRole("link", { name: "Title rag" })).toHaveAttribute("href", "/knowledge/rag");
      expect(group).not.toHaveTextContent("RAG summary");
   });

   it("offers a prerequisite Knowledge item too (any relation name) and leaves it in Builds on", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...LESSON, body: { format: "markdown@1", text: "Needs [the base](ref:knowledge.base).\n" }, headings: [] } });
      await show();
      expect(screen.getByRole("button", { name: "About Title base" })).toBeInTheDocument();
      expect(within(screen.getByRole("region", { name: "Builds on" })).getByRole("link", { name: "Title base" })).toBeInTheDocument();
   });

   it("makes no toggle for a reference to Knowledge the relations do not include", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...LESSON, body: { format: "markdown@1", text: "See [it](ref:knowledge.unrelated).\n" }, headings: [] } });
      await show();
      expect(screen.queryByRole("button", { name: /^About / })).not.toBeInTheDocument();
      expect(screen.getByRole("link", { name: "it" })).toHaveAttribute("href", "/knowledge/unrelated");
   });

   it("makes no toggle for Knowledge with no releasable summary and does not fetch one", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { ...RELATIONS, applies: [meta("knowledge.rag", { summary: "" })], related: [] } } });
      await show();
      expect(screen.queryByRole("button", { name: /^About / })).not.toBeInTheDocument();
      expect(getCatalogItemMeta).not.toHaveBeenCalledWith("knowledge", expect.anything());
   });

   it("adds no request: opening and closing panels reads nothing, and Knowledge is never read at all", async () => {
      await show();
      const reads = () => [getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack].map((mock) => mock.mock.calls.length);
      const before = reads();
      fireEvent.click(toggle());
      fireEvent.click(toggle());
      expect(reads()).toEqual(before);
      for (const mock of [getCatalogItem, getCatalogItemMeta, getCatalogRelated]) {
         expect(mock.mock.calls.some(([type]) => type === "knowledge")).toBe(false);
      }
   });
});

describe("a Lesson of a level-choice Track (A-9)", () => {
   const LEVELS = {
      ...HOME,
      id: "track.behavioral-interview-preparation",
      slug: "behavioral-interview-preparation",
      title: "Levels Track",
      modules: [
         {
            key: "choose",
            title: "Choose your level",
            position: 0,
            items: [entry("lesson.before"), entry("lesson.item"), entry("lesson.after", { access: "premium" }), entry("lesson.last")],
         },
      ],
   };
   const RELATED_LEVELS = { ...RELATED, placements: [{ track: LEVELS.slug, module: "choose", position: 2, primary: true }] };

   beforeEach(() => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: RELATED_LEVELS });
      getCatalogTrack.mockImplementation(async (slug: string) => (slug === LEVELS.slug ? { status: "ok", data: LEVELS } : { status: "notFound" }));
   });

   it("offers no Next lesson, Previous lesson or End of Track, and reads no Next summary", async () => {
      await show();
      expect(screen.queryByRole("navigation", { name: /^Next in / })).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: /^End of / })).not.toBeInTheDocument();
      expect(screen.queryByText(/Next lesson|Previous lesson|last lesson in this track/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^(Next|Previous) lesson/ })).not.toBeInTheDocument();
      expect(getCatalogItemMeta.mock.calls.some(([type, slug]) => type === "lesson" && slug === "after")).toBe(false);
   });

   it("lists the other levels as equal links in curriculum order, then Back to Track", async () => {
      await show();
      const nav = screen.getByRole("navigation", { name: "Other levels" });
      const links = within(nav).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/lessons/before", "/lessons/after", "/lessons/last", "/tracks/behavioral-interview-preparation"]);
      expect(links.map((link) => link.getAttribute("data-prefetch"))).toEqual(["false", "false", "false", "false"]);
      expect(within(nav).getByRole("link", { name: "Title after, premium" })).toBeInTheDocument();
      expect(within(nav).getByRole("link", { name: "Back to Track: Levels Track" })).toBeInTheDocument();
      expect(within(nav).queryByText(/recommended|first|default/i)).not.toBeInTheDocument();
   });

   it("reads One of N levels instead of a Lesson number", async () => {
      await show();
      expect(screen.getByText("Module 1 of 1 · One of 4 levels")).toBeInTheDocument();
      expect(screen.queryByText(/Lesson \d of \d/)).not.toBeInTheDocument();
   });

   it("keeps the outline in order, marks the current level and keeps Knowledge and Practice", async () => {
      await show();
      const outline = within(screen.getByRole("navigation", { name: "Levels Track outline" }));
      expect(outline.getAllByRole("link").map((link) => link.textContent)).toEqual(["Title before", "Title item", "Title after", "Title last"]);
      const current = outline.getByRole("link", { name: "Title item" });
      expect(current).toHaveAttribute("aria-current", "page");
      expect(current.parentElement).toHaveTextContent("Current level");
      expect(outline.getAllByRole("link").filter((link) => link.hasAttribute("aria-current"))).toHaveLength(1);
      expect(heading("Related Knowledge", 2)).toBeInTheDocument();
      expect(heading("Practice", 2)).toBeInTheDocument();
   });

   it("leaves an ordinary Track's Next lesson, Previous lesson and position untouched", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: RELATED });
      getCatalogTrack.mockImplementation(async (slug: string) => (slug === "home" ? { status: "ok", data: HOME } : { status: "notFound" }));
      await show();
      expect(screen.getByRole("navigation", { name: "Next in Home Track" })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Previous lesson: Title before" })).toBeInTheDocument();
      expect(screen.getByText("Module 1 of 1 · Lesson 2 of 3")).toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Other levels" })).not.toBeInTheDocument();
      expect(screen.queryByText("Current level")).not.toBeInTheDocument();
   });
});
