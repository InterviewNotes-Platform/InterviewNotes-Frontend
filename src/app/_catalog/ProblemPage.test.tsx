import type { ComponentProps } from "react";
import { configure, render, screen, waitFor, within } from "@testing-library/react";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogTracks } = vi.hoisted(() => ({
   listCatalogTracks: vi.fn(),
   getCatalogItem: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
   getCatalogTrack: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack, listCatalogTracks }));
vi.mock("next/navigation", () => ({
   notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
   },
}));
vi.mock("@/components/mdx/Mermaid", () => ({ Mermaid: () => null }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import { CatalogItemPage } from "./CatalogItemPage";
import { resolveRsc } from "@/test/renderRsc";

const entry = (id: string, over = {}) => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const meta = (id: string, over = {}) => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, summary: `Summary ${slug}`, tags: [], category: null, difficulty: null, level: null, access: "free", ...over };
};
const section = (id: string, type: string, title: string | null, position: string | null = null, text = `Text of ${id}.`) => ({
   id,
   type,
   title,
   spine_position: position,
   body: { format: "markdown@1", text },
});
const stage = (position: string, withheld = false) => ({ position, kind: "interview_stage", withheld });
const surface = (position: string) => ({ position, kind: "review_surface", withheld: null });

// Authored out of spine order and out of type-group order on purpose: positions keep spine order; only type groups reorder inside one.
const ML_SECTIONS = [
   section("reference", "reference_design", "Reference design", "reference_solution"),
   section("prompt", "prompt", "Prompt", "frame"),
   section("clarify", "scope_clarification", "Scope", "frame"),
   section("question", "clarification", "How fresh must features be?", "frame"),
   section("hint-frame", "hint", null, "frame"),
   section("requirements", "functional_requirements", "Functional requirements", "requirements"),
   section("nonfunctional", "non_functional_requirements", "Non-functional requirements", "requirements"),
   section("hint-requirements", "hint", null, "requirements"),
   section("entities", "core_entities", "Core entities", "design"),
   section("hld-two", "high_level_design", "High-level design", "design"),
   section("interfaces", "interfaces", "Interfaces", "design"),
   section("hld-one", "high_level_design", "High-level design", "design"),
   section("objective", "ml_objective", "Objective", "ml_reasoning"),
   section("features", "features", "Features", "ml_reasoning"),
   section("evaluation", "evaluation", "Evaluation", "evaluate_and_scale"),
   section("scaling", "production_scaling", "Scaling", "evaluate_and_scale"),
   section("deep-two", "deep_dive", "Deep dive: caching", "depth_and_trade_offs"),
   section("deep-one", "deep_dive", "Deep dive: skew", "depth_and_trade_offs"),
   section("trade-offs", "trade_offs", null, "depth_and_trade_offs"),
   section("follow-up", "follow_ups", "What if traffic doubles?", "follow_ups"),
   section("alternative", "alternative", "Two-tower retrieval", "reference_solution"),
   section("mistakes", "common_mistakes", "Common mistakes", "self_review"),
   section("levels", "level_expectations", "Expectations by seniority", "self_review"),
   section("rubric", "rubric_dimension", "ML formulation", "self_review"),
   section("extra", "mystery_type", "Extra material"),
];
const ML_SPINE = [
   stage("frame"),
   stage("requirements"),
   stage("design"),
   stage("ml_reasoning"),
   stage("evaluate_and_scale"),
   stage("depth_and_trade_offs"),
   stage("follow_ups"),
   surface("reference_solution"),
   surface("self_review"),
];
const PROBLEM = {
   ...meta("problem.rank", {
      title: "Synthetic Ranking",
      summary: "Rank things.",
      difficulty: "hard",
      level: "advanced",
      category: "ml_system_design",
      tags: ["ranking", "evaluation"],
   }),
   body: null,
   headings: [],
   sections: ML_SECTIONS,
   sections_withheld: false,
   spine: ML_SPINE,
};
const HOME = {
   id: "track.home",
   slug: "home",
   title: "Home Track",
   summary: "",
   modules: [{ key: "m1", title: "First Module", position: 0, items: [entry("lesson.before"), entry("problem.rank"), entry("problem.after", { access: "premium" }), entry("lesson.after", { access: "premium" })] }],
};
const RELATIONS = {
   prerequisite: [meta("lesson.basics"), meta("knowledge.embeddings", { access: "premium" })],
   applies: [meta("knowledge.attention")],
   related: [meta("problem.sibling"), meta("knowledge.other", { summary: "Other summary" }), meta("lesson.deep")],
};
const RELATED = { id: "problem.rank", relations: RELATIONS, placements: [{ track: "home", module: "m1", position: 1, primary: true }] };

beforeAll(() => configure({ defaultHidden: true }));
afterAll(() => configure({ defaultHidden: false }));

const show = async () => render(await resolveRsc(await CatalogItemPage({ type: "problem", slug: "rank" })));
const main = () => within(document.querySelector("main")!);
const chapterHeadings = () => [...document.querySelectorAll('main section[id^="study-"] > h2')].map((heading) => heading.textContent);
const chapter = (id: string) => document.querySelector(`main section#${id}`) as HTMLElement;

beforeEach(() => {
   vi.clearAllMocks();
   vi.unstubAllEnvs();
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
   getCatalogItem.mockResolvedValue({ status: "ok", data: PROBLEM });
   getCatalogItemMeta.mockResolvedValue({ status: "ok", data: PROBLEM });
   getCatalogRelated.mockResolvedValue({ status: "ok", data: RELATED });
   getCatalogTrack.mockImplementation(async (slug: string) => (slug === "home" ? { status: "ok", data: HOME } : { status: "notFound" }));
   Element.prototype.scrollIntoView = vi.fn();
   window.history.replaceState(null, "", "/");
});

describe("the Level-0 worked-design Study reader", () => {
   it("has one h1, then numbered static chapters in spine order with only within-position type grouping", async () => {
      await show();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Ranking" })).toBeInTheDocument();
      expect(chapterHeadings()).toEqual([
         "Problem statement",
         "Requirements",
         "High-level design",
         "Low-level design",
         "ML reasoning",
         "Evaluation and scale",
         "Deep dives",
         "Trade-offs",
         "Follow-ups",
         "Reference solution and alternatives",
         "Seniority and self-review",
         "Additional material",
      ]);
      for (const [index, id] of ["study-problem", "study-requirements", "study-high-level-design"].entries()) {
         expect(within(chapter(id)).getByText(`Section ${index + 1}`)).toBeInTheDocument();
      }
   });

   it("keeps high-level design before low-level design and deep dives before trade-offs without reordering repeated authored sections", async () => {
      await show();
      const high = chapter("study-high-level-design");
      const low = chapter("study-low-level-design");
      expect(high.compareDocumentPosition(low) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(high.textContent).toContain("Text of entities.");
      expect(high.textContent!.indexOf("Text of entities.")).toBeLessThan(high.textContent!.indexOf("Text of hld-two."));
      expect(low.textContent).not.toContain("Text of entities.");
      expect(high.textContent!.indexOf("Text of hld-two.")).toBeLessThan(high.textContent!.indexOf("Text of hld-one."));
      const dives = chapter("study-deep-dives");
      const summaries = [...dives.querySelectorAll("summary")];
      expect(summaries.map((summary) => summary.textContent)).toEqual(["Deep dive: caching", "Deep dive: skew"]);
      expect(dives.compareDocumentPosition(chapter("study-trade-offs")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("shows the static worked-design material openly and keeps clarifications, deep dives and transitional review material behind disclosures", async () => {
      await show();
      for (const id of ["prompt", "clarify", "requirements", "nonfunctional", "entities", "interfaces", "hld-two", "hld-one", "objective", "features", "evaluation", "scaling", "trade-offs", "levels", "extra"]) {
         expect(main().getByText(`Text of ${id}.`)).toBeInTheDocument();
      }
      for (const id of ["question", "deep-two", "deep-one", "follow-up", "reference", "mistakes", "rubric"]) {
         expect(document.querySelector(`#${id} details`)).not.toHaveAttribute("open");
         expect(document.querySelector(`#${id} summary`)).not.toBeNull();
      }
   });

   it("preserves released hints, follow-ups, reference and review material behind closed controls while alternatives and seniority stay open", async () => {
      await show();
      for (const id of ["hint-frame", "hint-requirements", "follow-up", "reference", "mistakes", "rubric"]) {
         const details = document.getElementById(id)?.closest("details") ?? document.querySelector(`#${id} details`);
         expect(details, id).not.toBeNull();
         expect(details, id).not.toHaveAttribute("open");
      }
      // RD-1: the depth rows name the hidden parts they stand for, so the title legitimately appears twice in
      // main — the pin keeps its meaning scoped to the part itself.
      expect(within(document.getElementById("follow-up") as HTMLElement).getByText("What if traffic doubles?")).toBeInTheDocument();
      expect(main().getByText("Text of alternative.")).toBeInTheDocument();
      expect(main().getByText("Text of levels.")).toBeInTheDocument();
   });

   it("keeps hints ordered, quiet and one at a time in the reading flow", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         { ...section("hint-one", "hint", null, "frame"), link: null },
         { ...section("hint-two", "hint", null, "frame"), link: null },
      ];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame")] } });
      await show();
      const first = document.querySelector("#hint-one")!.closest("details")!;
      const secondNested = document.querySelector("#hint-two")!.closest("details");
      expect(first).not.toHaveAttribute("open");
      expect(secondNested).not.toBeNull();
      expect(first.compareDocumentPosition(secondNested!) & Node.DOCUMENT_POSITION_CONTAINED_BY).toBeTruthy();
      expect(within(first as HTMLElement).getByText("Show a hint")).toBeInTheDocument();
      expect(within(first as HTMLElement).getByText(/hint 1 of 2/i)).toBeInTheDocument();
   });

   it("points hint closing lines at a reference only where the hinted material is actually closed", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         { ...section("hint-frame", "hint", null, "frame"), link: null },
         section("deep-one", "deep_dive", "Deep dive: skew", "depth_and_trade_offs"),
         section("trade-one", "trade_offs", "Queue or direct send?", "depth_and_trade_offs"),
         { ...section("hint-deep", "hint", null, "depth_and_trade_offs"), link: { target: "deep-one", withheld: false } },
         { ...section("hint-trade", "hint", null, "depth_and_trade_offs"), link: { target: "trade-one", withheld: false } },
      ];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame"), stage("depth_and_trade_offs")] } });
      await show();
      // The stage-level sequence's chapter reads open: no reference line.
      expect(screen.getByText("No more hints for Problem statement.")).toBeInTheDocument();
      // The deep dive sits behind a closed disclosure: the reference line is accurate.
      expect(screen.getByText("No more hints for Deep dive: skew. Open the reference when you're ready.")).toBeInTheDocument();
      // The trade-off reads open: no reference line.
      expect(screen.getByText("No more hints for Queue or direct send?.")).toBeInTheDocument();
      expect(screen.getAllByText(/Open the reference when you're ready\./)).toHaveLength(1);
   });

   it("lays out row-shaped functional and non-functional requirements side by side, each row carrying its id", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         section("functional", "functional_requirements", "Functional requirements", "requirements", "1. **FR-1: score online.** Score every eligible ad.\n2. **FR-2: emit calibrated probabilities.** Produce `p(click)` probabilities.\n3. **FR-3: availability threshold.** > 99% of requests finish."),
         section("nonfunctional", "non_functional_requirements", "Non-functional requirements", "requirements", "- **NFR-LAT: serving latency.** Finish within [the budget](https://example.test/budget)."),
      ];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame"), stage("requirements")] } });
      await show();
      const requirements = chapter("study-requirements");
      const columns = requirements.querySelector('[class*="min-[1180px]:grid"]');
      expect(columns).not.toBeNull();
      expect(columns!.textContent).toContain("Functional requirements");
      expect(columns!.textContent).toContain("Non-functional requirements");
      expect(within(requirements).getByText("FR-1")).toBeInTheDocument();
      expect(within(requirements).getByText("NFR-LAT")).toBeInTheDocument();
      expect(within(requirements).getByText(/Score every eligible ad\./)).toBeInTheDocument();
      // The id is lifted out of the row text: it appears once, in its chip.
      expect(within(requirements).getAllByText("FR-1")).toHaveLength(1);
      // Inline markdown inside a row renders as markdown: converted requirements carry inline code and links (integrator correction on #201).
      expect(within(requirements).getByText("p(click)").tagName).toBe("CODE");
      expect(within(requirements).getByRole("link", { name: "the budget" })).toHaveAttribute("href", "https://example.test/budget");
      expect(requirements.textContent).not.toContain("`");
      // A body beginning with `>` is literal text, as it is in the middle of its authored line: extraction must not create a blockquote that swallows the sign.
      expect(requirements.textContent).toContain("> 99% of requests finish.");
      expect(requirements.querySelector("blockquote")).toBeNull();
   });

   it("keeps a first-party row link on the deployment in a preview, exactly as authored outside one", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         section("functional", "functional_requirements", "Functional requirements", "requirements", "1. **FR-1: score online.** Score [the production surface](https://interviewnotes.io/problems/rank#top)."),
      ];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame"), stage("requirements")] } });
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", "preview-secret");
      await show();
      const requirements = chapter("study-requirements");
      expect(within(requirements).getByRole("link", { name: "the production surface" })).toHaveAttribute("href", "/problems/rank#top");
   });

   it("renders converted scope leads as labelled in/out-of-scope chip groups, keeping following paragraphs as markdown", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         section("scope", "scope_clarification", "Scope", "frame", "**In scope.** The objective, features, and serving.\n\n**Out of scope.** Auction design, pacing.\n\n**Related.** [Calibration](https://example.test/calibration) covers the correction."),
      ];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame")] } });
      await show();
      const statement = chapter("study-problem");
      expect(within(statement).getByText("In scope")).toBeInTheDocument();
      expect(within(statement).getByText("Out of scope")).toBeInTheDocument();
      expect(within(statement).getByText("The objective")).toBeInTheDocument();
      expect(within(statement).getByText("pacing")).toBeInTheDocument();
      // Exclusions carry the strike as visual reinforcement of their group's label.
      expect(within(statement).getByText("pacing").closest("li")).toHaveClass("line-through");
      expect(within(statement).getByText("The objective").closest("li")).not.toHaveClass("line-through");
      // The bold lead syntax never shows literally, and following paragraphs stay ordinary markdown with working links.
      expect(statement.textContent).not.toContain("**In scope**");
      expect(within(statement).getByRole("link", { name: "Calibration" })).toHaveAttribute("href", "https://example.test/calibration");
   });

   it("keeps prose-shaped scope sections in the ordinary markdown flow without chip chrome", async () => {
      await show();
      const statement = chapter("study-problem");
      expect(statement.querySelectorAll("ul li.rounded-full, li.rounded-full")).toHaveLength(0);
      expect(statement.textContent).toContain("Text of clarify.");
   });

   it("keeps prose-shaped requirements in the ordinary markdown flow without row chrome, in the same columns", async () => {
      await show();
      const requirements = chapter("study-requirements");
      expect(within(requirements).queryByText(/^FR-/)).toBeNull();
      expect(requirements.querySelectorAll(".font-mono")).toHaveLength(0);
      expect(requirements.textContent).toContain("Text of requirements.");
   });

   it("offers the section links in one sticky reader bar, using native fragment links and no sideways page scroll", async () => {
      await show();
      const nav = main().getByRole("navigation", { name: "Worked design sections" });
      expect(nav).toHaveClass("sticky", "top-30", "z-30");
      expect(within(nav).getByText("Study design")).toHaveAttribute("aria-current", "page");
      const links = within(nav).getAllByRole("link");
      expect(links[0]).toHaveTextContent("1. Problem statement");
      expect(links[0]).toHaveAttribute("href", "#study-problem");
      expect(links.map((link) => link.getAttribute("href"))).toContain("#study-trade-offs");
      expect(links.every((link) => link.className.includes("whitespace-nowrap"))).toBe(true);
   });

   it("is one reading column on the paper reading surface, with the reader's text-size control available", async () => {
      const { container } = await show();
      // N4: the grid splits the width between the reading cells and the practice rail; the measure holds inside them.
      expect(container.querySelector("main > div")).toHaveClass("lg:grid-cols-[minmax(0,1fr)_18rem]");
      expect(container.querySelector("main > div > div")).toHaveClass("mx-auto", "max-w-reading");
      expect(container.querySelector("main")?.closest("[data-reader]")).toHaveAttribute("data-reader-surface", "paper");
   });

   it("explains that Practice is a separate workspace without implying that Study itself is scored, only when Practice is enabled", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
      await show();
      const handoff = main().getByRole("region", { name: "Study and practice" });
      expect(handoff).toHaveTextContent("Study design");
      expect(handoff).toHaveTextContent("Practice starts from the card beside the title, in the separate interview workspace");
      expect(handoff).not.toHaveTextContent(/score|scored|evaluation result/i);
   });

   it("never promises a Practice workspace in a build where Practice is disabled", async () => {
      await show();
      const handoff = main().getByRole("region", { name: "Study and practice" });
      expect(handoff).toHaveTextContent("Study design");
      expect(handoff).toHaveTextContent("Read the worked design here.");
      expect(handoff).not.toHaveTextContent(/Practice starts/);
   });

   it("renders the optional item body as an unnumbered overview before the study chapters", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, body: { format: "markdown@1", text: "Overview body." } } });
      await show();
      const overview = main().getByRole("region", { name: "Overview" });
      expect(overview).toHaveTextContent("Overview body.");
      expect(overview.compareDocumentPosition(chapter("study-problem")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });
});

describe("deep links into the Study reader", () => {
   it("opens a deep-link disclosure, focuses its section and scrolls instantly without writing anything", async () => {
      window.history.replaceState(null, "", "#deep-one");
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      await show();
      const details = () => document.querySelector("#deep-one details")!;
      expect(details()).not.toHaveAttribute("open");
      await waitFor(() => expect(details()).toHaveAttribute("open"));
      await waitFor(() => expect(document.getElementById("deep-one")).toHaveFocus());
      await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
      expect(window.location.hash).toBe("#deep-one");
      expect(window.localStorage).toHaveLength(0);
      expect(window.sessionStorage).toHaveLength(0);
   });

   it("gives every released Study section one stable fragment id, including transitional review material", async () => {
      await show();
      for (const { id } of ML_SECTIONS) expect(document.querySelectorAll(`main [id="${id}"]`).length, id).toBe(1);
   });

   it("opens a deep-linked closed reference disclosure without weakening its initial closed state", async () => {
      window.history.replaceState(null, "", "#reference");
      await show();
      const details = () => document.querySelector("#reference details")!;
      expect(details()).not.toHaveAttribute("open");
      await waitFor(() => expect(details()).toHaveAttribute("open"));
      await waitFor(() => expect(document.getElementById("reference")).toHaveFocus());
   });
});

describe("technical content and accessibility", () => {
   it("reads in reading mode: a Knowledge reference is set apart, and no link in a section prefetches", async () => {
      const sections = [section("prompt", "prompt", "Prompt", "frame", "See [Embeddings](ref:knowledge.embeddings) and [the lesson](ref:lesson.basics).")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame")] } });
      await show();
      const prompt = document.getElementById("prompt")!;
      const [knowledge, lesson] = within(prompt).getAllByRole("link");
      expect(knowledge).toHaveAttribute("data-reference", "knowledge");
      expect(lesson).not.toHaveAttribute("data-reference");
      for (const link of [knowledge, lesson]) expect(link).toHaveAttribute("data-prefetch", "false");
   });

   it("renders authored headings below the heading that contains them, capped at h6", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame", "# Context\n\nThe challenge body."),
         section("hld", "high_level_design", "High-level design", "design", "## Request path\n\n### Cache\n\nBody."),
         section("deep", "deep_dive", "Deep dive", "depth_and_trade_offs", "# Inside a unit\n\nBody."),
      ];
      const spine = [stage("frame"), stage("design"), stage("depth_and_trade_offs")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine } });
      await show();
      const level = (name: string) => Number(main().getByText(name).tagName[1]);
      expect(level("Context")).toBe(4); // under the h3 Prompt section heading
      expect(level("Request path")).toBe(4); // under h2 High-level design
      expect(level("Cache")).toBe(5);
      expect(level("Inside a unit")).toBe(4); // under the h3 disclosure title
   });

   it("never puts a heading inside a button, and never skips a heading level in the reading column", async () => {
      await show();
      for (const id of ["question", "deep-two", "deep-one", "follow-up", "reference", "mistakes", "rubric"]) {
         expect(document.querySelector(`#${id} summary h3`)).not.toBeNull();
      }
      const levels = [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)")].map((heading) => Number(heading.tagName[1]));
      levels.forEach((level, index) => expect(level, `heading ${index}`).toBeLessThanOrEqual(index === 0 ? 1 : levels[index - 1] + 1));
   });
});

describe("metadata, breadcrumbs and access", () => {
   it("uses Track and subdomain breadcrumbs when the Problem is placed, then leads with the API facts", async () => {
      await show();
      const breadcrumb = main().getByRole("navigation", { name: "Breadcrumb" });
      expect(within(breadcrumb).getByRole("link", { name: "Home Track" })).toHaveAttribute("href", "/tracks/home");
      expect(within(breadcrumb).getByRole("link", { name: "First Module" })).toHaveAttribute("href", "/tracks/home/modules/m1");
      expect(within(breadcrumb).getByText("Design")).toHaveAttribute("aria-current", "page");
      const facts = document.querySelector("main dl")!;
      expect(within(facts as HTMLElement).getByText("Difficulty").nextElementSibling).toHaveTextContent("Hard");
      expect(within(facts as HTMLElement).getByText("Level").nextElementSibling).toHaveTextContent("Advanced");
      expect(main().getByText("ML system design")).toBeInTheDocument();
      expect(main().getByText(/ranking · evaluation/)).toBeInTheDocument();
   });

   it("falls back to the Practice breadcrumb when the Problem is not placed", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("problem.other")] }] } });
      await show();
      const breadcrumb = main().getByRole("navigation", { name: "Breadcrumb" });
      expect(within(breadcrumb).getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/practice");
   });

   it("never invents a fact the API did not send", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, difficulty: null, level: null, category: null, tags: [] } });
      await show();
      expect(document.querySelector("main dl")).toBeNull();
      expect(main().queryByText(/system design/i)).not.toBeInTheDocument();
      expect(main().queryByText(/Topics/)).not.toBeInTheDocument();
   });
});

describe("withheld material", () => {
   const sections = [
      section("prompt", "prompt", "Prompt", "frame"),
      section("functional", "functional_requirements", "Functional requirements", "requirements"),
      section("hint-design", "hint", null, "design"),
      section("alternative", "alternative", "Released alternative", "reference_solution"),
   ];
   const spine = [stage("frame"), stage("requirements", true), stage("design", true), stage("evaluate_and_scale", true), surface("reference_solution")];
   const withheld = { ...PROBLEM, category: "system_design", sections, spine, sections_withheld: true };

   it("keeps the item-level note and adds accurate position-level notes without naming withheld content", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const notes = screen.getAllByRole("note");
      expect(notes).toHaveLength(4);
      expect(notes[0]).toHaveTextContent(/^Some material for this Problem is included with full access\.$/);
      for (const id of ["study-requirements", "study-high-level-design", "study-evaluation-scale"]) {
         expect(within(chapter(id)).getByRole("note")).toHaveTextContent("Some material in this part is included with full access.");
      }
      expect(document.body).not.toHaveTextContent("withheld secret material");
   });

   it("R-04: the locked_parts disclosure replaces the plain note with count, size, titles and the plans link", async () => {
      const locked = {
         spine_position: "requirements",
         section_count: 2,
         approx_words: 700,
         section_titles: ["Non-functional requirements", null],
      };
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...withheld, locked_parts: [locked] } });
      await show();
      const requirements = chapter("study-requirements");
      // The rich disclosure replaces the plain position note…
      expect(within(requirements).queryByText("Some material in this part is included with full access.")).not.toBeInTheDocument();
      expect(within(requirements).getByText("2 parts · about 700 words")).toBeInTheDocument();
      // …the authored title is listed, the null one never becomes a type label…
      const items = within(requirements).getAllByRole("listitem");
      expect(items.map((item) => item.textContent)).toEqual(["Non-functional requirements"]);
      // …and the one link points at the plans.
      expect(within(requirements).getByRole("link", { name: "See Premium plans" })).toHaveAttribute("href", "/pricing");
      // The positions without entries keep the plain note.
      expect(within(chapter("study-evaluation-scale")).getByRole("note")).toHaveTextContent("Some material in this part is included with full access.");
   });

   it("R-04: an entry whose position composes no chapter is never dropped", async () => {
      const locked = { spine_position: "ml_reasoning", section_count: 1, approx_words: 100, section_titles: ["ML objective"] };
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...withheld, locked_parts: [locked] } });
      await show();
      expect(screen.getByText("1 part · about 100 words")).toBeInTheDocument();
      expect(screen.getByText("ML objective")).toBeInTheDocument();
   });

   it("keeps a wholly withheld position visible with safe metadata and no invented sections", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const scale = chapter("study-evaluation-scale");
      expect(within(scale).getByRole("heading", { level: 2, name: "Evaluation and scale" })).toBeInTheDocument();
      expect(scale.textContent).not.toContain("Text of");
      expect(scale.querySelectorAll("button")).toHaveLength(0);
   });

   it("shows no access note when nothing was withheld", async () => {
      await show();
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
      expect(main().queryByText(/included with full access/)).not.toBeInTheDocument();
   });

   it("still says so, once, when every section was withheld", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections: [], spine: [], sections_withheld: true } });
      await show();
      expect(screen.getAllByRole("note")).toHaveLength(1);
      expect(screen.queryByRole("navigation", { name: "Worked design sections" })).not.toBeInTheDocument();
   });
});

describe("material the frontend cannot place", () => {
   it("reads an unknown type in design as additional low-level material, titled or with its type's fallback label", async () => {
      const sections = [section("prompt", "prompt", "Prompt", "frame"), section("future", "p4_future_unit", null, "design"), section("named", "p4_future_unit", "Named", "design")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame"), stage("design")] } });
      await show();
      const low = chapter("study-low-level-design");
      expect(within(low).getByRole("heading", { level: 3, name: "Additional low-level design" })).toBeInTheDocument();
      expect(within(low).getByRole("heading", { level: 4, name: "Named" })).toBeInTheDocument();
      expect(within(low).getByText("Text of future.")).toBeInTheDocument();
   });

   it("puts an unknown position after the Study chapters, drops an unplaceable hint, and lists no unknown spine entry", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         section("zone", "p4_future_unit", null, "p4_future_zone"),
         section("hint-zone", "hint", null, "p4_future_zone"),
         section("reference", "reference_design", "Reference design", "reference_solution"),
      ];
      const spine = [stage("frame"), stage("p4_future_zone"), surface("reference_solution")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine } });
      await show();
      expect(chapterHeadings()).toEqual(["Problem statement", "Reference solution", "Additional material"]);
      expect(within(chapter("study-additional-material")).getByText("Text of zone.")).toBeInTheDocument();
      expect(main().queryByText("Text of hint-zone.")).not.toBeInTheDocument();
   });

   it("uses canonical type positions only as a legacy fallback when the backend sends no spine", async () => {
      const sections = ML_SECTIONS.map(({ id, type, title, body }) => ({ id, type, title, body }));
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: undefined } });
      await show();
      expect(chapterHeadings()).toEqual([
         "Problem statement",
         "Requirements",
         "High-level design",
         "Low-level design",
         "ML reasoning",
         "Evaluation and scale",
         "Deep dives",
         "Trade-offs",
         "Follow-ups",
         "Reference solution and alternatives",
         "Seniority and self-review",
         "Additional material",
      ]);
   });
});

describe("Before you start", () => {
   it("groups the prerequisites and the applied Knowledge from the relations the page already has, never prefetched", async () => {
      await show();
      const prep = main().getByRole("region", { name: "Before you start" });
      expect(within(prep).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Prerequisites", "Knowledge applied"]);
      const links = within(prep).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/lessons/basics", "/knowledge/embeddings", "/knowledge/attention"]);
      for (const link of links) expect(link).toHaveAttribute("data-prefetch", "false");
      expect(within(prep).getByText("Premium")).toBeInTheDocument();
      expect(getCatalogRelated).toHaveBeenCalledTimes(1);
   });

   it("renders no empty block when there is nothing to prepare with", async () => {
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, relations: { related: [meta("problem.sibling")] } } });
      await show();
      expect(screen.queryByText("Before you start")).not.toBeInTheDocument();
   });

   it("renders none when relations could not be loaded, and the Problem still reads", async () => {
      getCatalogRelated.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await show();
      expect(screen.queryByText("Before you start")).not.toBeInTheDocument();
      expect(screen.getByText("Text of prompt.")).toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: /Previous and next/ })).not.toBeInTheDocument();
   });
});

describe("the Track sidebar and drawer on a placed Problem", () => {
   it("marks the home Track in the Track bar as holding this page", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: HOME.id, slug: HOME.slug, title: HOME.title, summary: "" }] } });
      await show();
      expect(within(screen.getByRole("navigation", { name: "Tracks" })).getByRole("link", { name: HOME.title })).toHaveAttribute("aria-current", "true");
   });

   it("never waits for the Track list before the Problem itself", async () => {
      listCatalogTracks.mockReturnValue(new Promise(() => {}));
      await expect(CatalogItemPage({ type: "problem", slug: "rank" })).resolves.toBeTruthy();
   });

   const sidebar = () => screen.getByRole("navigation", { name: "Track contents" });

   it("lists the home Track's outline in order from the Track the page already read, marking the current Problem", async () => {
      await show();
      const links = within(sidebar()).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/tracks/home", "/lessons/before", "/problems/rank", "/problems/after", "/lessons/after", "/tracks/home"]);
      expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual(["/problems/rank"]);
      expect(within(sidebar()).getByRole("link", { name: /Title rank/ })).toHaveTextContent("Practice problem");
      expect(within(sidebar()).getAllByText("Premium")).toHaveLength(2);
      expect(getCatalogTrack).toHaveBeenCalledTimes(1);
   });

   it("leaves the reading column, with no sidebar or control, when the Track does not place the Problem", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("problem.other")] }] } });
      const { container } = await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Track contents" })).not.toBeInTheDocument();
      expect(container.querySelector("main > div > div")).toHaveClass("max-w-reading");
   });

   it("is absent when the Track outline read fails, and the Problem still reads", async () => {
      getCatalogTrack.mockResolvedValue({ status: "unavailable" });
      await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Ranking" })).toBeInTheDocument();
   });
});

describe("a fully locked Problem", () => {
   it.each(["unauthenticated", "unentitled"] as const)("shows the public header and a notice (%s), and loads nothing else", async (status) => {
      getCatalogItem.mockResolvedValue({ status });
      await show();
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Ranking" })).toBeInTheDocument();
      expect(document.querySelector("main dl")).toHaveTextContent("Hard");
      expect(main().getByText("ML system design")).toBeInTheDocument();
      expect(screen.getByRole("status")).toBeInTheDocument();
      expect(getCatalogRelated).not.toHaveBeenCalled();
      expect(getCatalogTrack).not.toHaveBeenCalled();
      expect(screen.queryByText("Before you start")).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
      expect(screen.queryByText("Text of prompt.")).not.toBeInTheDocument();
      expect(screen.queryByText("Part of")).not.toBeInTheDocument();
   });
});

describe("what a Problem connects to", () => {
   it("ends with related Knowledge, Problems and Lessons, each once, then previous/next in the Track", async () => {
      await show();
      const knowledge = main().getByRole("region", { name: "Related Knowledge" });
      expect(within(knowledge).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/knowledge/other"]);
      expect(within(main().getByRole("region", { name: "Related Problems" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/problems/sibling"]);
      expect(within(main().getByRole("region", { name: "Related Lessons" })).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/lessons/deep"]);

      const steps = main().getByRole("navigation", { name: "Previous and next in Home Track" });
      expect(within(steps).getByRole("link", { name: "Previous lesson: Title before" })).toHaveAttribute("href", "/lessons/before");
      expect(within(steps).getByRole("link", { name: "Next lesson: Title after, premium" })).toHaveAttribute("href", "/lessons/after");
      const last = main().getByRole("region", { name: "Related Lessons" });
      expect(last.compareDocumentPosition(steps) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("does not prefetch an alternate Track either: the Track pages stay unread until a click", async () => {
      const ALT = { ...HOME, id: "track.alt", slug: "alt", title: "Alternate Track" };
      getCatalogRelated.mockResolvedValue({ status: "ok", data: { ...RELATED, placements: [...RELATED.placements, { track: "alt", module: "m1", position: 1, primary: false }] } });
      getCatalogTrack.mockImplementation(async (slug: string) => ({ status: "ok", data: slug === "alt" ? ALT : HOME }));
      await show();
      const alternate = within(main().getByRole("region", { name: "Also in these Tracks" })).getByRole("link", { name: "Alternate Track" });
      expect(alternate).toHaveAttribute("href", "/tracks/alt");
      expect(alternate).toHaveAttribute("data-prefetch", "false");
   });

   it("never prefetches a catalog link, so opening the page reads no neighbour", async () => {
      await show();
      const links = main().getAllByRole("link").filter((link) => /^\/(lessons|problems|knowledge|tracks)\//.test(link.getAttribute("href")!));
      expect(links.length).toBeGreaterThan(8);
      for (const link of links) expect(link, link.getAttribute("href")!).toHaveAttribute("data-prefetch", "false");
   });
});
