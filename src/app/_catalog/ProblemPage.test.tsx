import type { ComponentProps } from "react";
import { configure, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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

// Authored out of spine order on purpose: the page follows `spine`, then role groups, then authored order.
const ML_SECTIONS = [
   section("reference", "reference_design", "Reference design", "reference_solution"),
   section("prompt", "prompt", "Prompt", "frame"),
   section("clarify", "scope_clarification", "Scope", "frame"),
   section("question", "clarification", "How fresh must features be?", "frame"),
   section("hint-frame", "hint", null, "frame"),
   section("requirements", "functional_requirements", "Functional requirements", "requirements"),
   section("hint-requirements", "hint", null, "requirements"),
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
   stage("ml_reasoning"),
   stage("evaluate_and_scale"),
   stage("depth_and_trade_offs"),
   stage("follow_ups"),
   surface("reference_solution"),
   surface("self_review"),
];
const STAGES = ["Frame", "Requirements", "ML Reasoning", "Evaluate & Scale", "Depth & Trade-offs", "Follow-ups"];
const SURFACES = ["Reference Solution", "Self-review"];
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

// The split reader (P8-T29) keeps every released stage in the document and shows one at a time, so structure assertions read
// the whole released document, hidden stages included; what is visible is asserted in "the split reader" below.
beforeAll(() => configure({ defaultHidden: true }));
afterAll(() => configure({ defaultHidden: false }));

// The Track bar is an async Server Component, so its output is resolved before the client renderer sees the tree.
const show = async () => render(await resolveRsc(await CatalogItemPage({ type: "problem", slug: "rank" })));
const main = () => within(document.querySelector("main")!);
const headings = (level: number) => main().getAllByRole("heading", { level }).map((h) => h.textContent);

beforeEach(() => {
   vi.clearAllMocks();
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
   getCatalogItem.mockResolvedValue({ status: "ok", data: PROBLEM });
   getCatalogItemMeta.mockResolvedValue({ status: "ok", data: PROBLEM });
   getCatalogRelated.mockResolvedValue({ status: "ok", data: RELATED });
   getCatalogTrack.mockImplementation(async (slug: string) => (slug === "home" ? { status: "ok", data: HOME } : { status: "notFound" }));
   Element.prototype.scrollIntoView = vi.fn();
   window.history.replaceState(null, "", "/"); // the outline writes a fragment; a reveal test sets its own
});

const region = (name: string) => main().getByRole("region", { name });
const controls = (scope: HTMLElement) => [...scope.querySelectorAll("summary")].map((summary) => summary.textContent);
// The Track sidebar's filter has its own polite status; these are the Problem outline's.
const liveRegions = () => screen.getAllByRole("status").filter((region) => !region.closest('nav[aria-label="Track contents"]'));
const revealOf = (text: string) => main().getByText(text).closest("details");

describe("a readable ML Problem, challenge-first (S-CHL-1, S-AX-1)", () => {
   it("has one h1, then each shown stage and surface as an h2 in spine order, whatever the authored order", async () => {
      await show();
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Ranking" })).toBeInTheDocument();
      expect(headings(2)).toEqual([
         "The challenge", // the split reader's context column (P8-T29), before the stages
         "Before you start",
         ...STAGES,
         ...SURFACES,
         "More material",
         "Related Knowledge",
         "Related Problems",
         "Related Lessons",
         "In this module: First Module", // the Track navigation, as on a Lesson
      ]);
   });

   it("groups the stages under Interview and the surfaces under Review, each a labelled region", async () => {
      await show();
      const interview = within(region("Interview"));
      for (const name of STAGES) expect(interview.getByRole("region", { name })).toBeInTheDocument();
      for (const name of SURFACES) expect(interview.queryByRole("region", { name })).not.toBeInTheDocument();
      const review = within(region("Review"));
      expect(review.getByText("After the interview: study one strong approach, then review your reasoning.")).toBeInTheDocument();
      for (const name of SURFACES) expect(review.getByRole("region", { name })).toBeInTheDocument();
      expect(main().queryByRole("region", { name: "Design" })).not.toBeInTheDocument();
   });

   it("cues each interview stage, counting only the shown ones, and never a review surface", async () => {
      await show();
      expect(main().getAllByText(/^Step \d of \d$/).map((cue) => cue.textContent)).toEqual(STAGES.map((_, index) => `Step ${index + 1} of 6`));
      for (const [index, name] of STAGES.entries()) expect(within(region(name)).getByText(`Step ${index + 1} of 6`)).toBeInTheDocument();
      for (const name of SURFACES) expect(within(region(name)).queryByText(/^Step/)).not.toBeInTheDocument();
      expect(within(region("Frame")).getByText(/^Understand the situation before you solve it/)).toBeInTheDocument();
      expect(within(region("Self-review")).getByText(/^Compare your reasoning with what interviewers look for/)).toBeInTheDocument();
   });

   it("opens only the challenge, under 'The challenge'; every other released section is in the page behind a closed reveal", async () => {
      await show();
      // P8-T29: the challenge sits in the context column, open, under its own h2; Frame no longer repeats it.
      expect(within(region("The challenge")).getByText("Text of prompt.")).toBeInTheDocument();
      expect(within(region("Frame")).queryByText("Text of prompt.")).not.toBeInTheDocument();
      expect(revealOf("Text of prompt.")).toBeNull();
      expect(document.querySelectorAll("main details[data-reveal][open]")).toHaveLength(0);
      for (const { id } of ML_SECTIONS.filter(({ type }) => type !== "prompt")) {
         const reveal = revealOf(`Text of ${id}.`);
         expect(reveal, id).not.toBeNull();
         expect(reveal, id).not.toHaveAttribute("open");
      }
   });

   it("labels every closed control with what it shows and where, and never with a count", async () => {
      await show();
      expect(controls(region("Frame"))).toEqual([
         "Show a hint, hint 1 for Frame",
         "Compare with a strong candidate's questions",
         "Show the interviewer's answer: How fresh must features be?",
         "Show how the reference frames the problem",
      ]);
      expect(controls(region("Requirements"))).toEqual(["Show a hint, hint 1 for Requirements", "Show reference for Requirements"]);
      expect(controls(region("ML Reasoning"))).toEqual(["Show reference for ML Reasoning"]);
      expect(controls(region("Depth & Trade-offs"))).toEqual([
         "Compare with the topics the reference goes deep on",
         "Show reference: Deep dive: caching",
         "Show reference: Deep dive: skew",
         "Show reference: Trade-offs",
      ]);
      expect(controls(region("Follow-ups"))).toEqual(["Show the follow-up questions", "Show reference: What if traffic doubles?"]);
      expect(controls(region("Reference Solution"))).toEqual(["Show the reference solution", "Show reference: Two-tower retrieval"]);
      expect(controls(region("Self-review"))).toEqual(["Open self-review", "Show rubric: ML formulation", "Show common mistakes"]);
      // A hint control also says which hint it is, for assistive technology only (T15); that ordinal is not a count of anything.
      const labels = [...controls(region("Interview")), ...controls(region("Review"))].map((label) => (label ?? "").replace(/^(Show a hint|Show the next hint), hint \d+ for .*$/, "$1"));
      expect(labels.join(" ")).not.toMatch(/\d/);
   });

   it("shows a stage's reference together, each section under its own h3, and a hint control quieter, before it", async () => {
      await show();
      const ml = revealOf("Text of objective.")!;
      expect(within(ml).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Objective", "Features"]);
      expect(revealOf("Text of features.")).toBe(ml);
      const [hint, reference] = region("Requirements").querySelectorAll(":scope > details");
      expect(hint).toContainElement(main().getByText("Text of hint-requirements."));
      expect(reference).toContainElement(main().getByText("Text of requirements."));
      expect(hint.querySelector("summary")).toHaveClass("text-muted-foreground");
      expect(reference.querySelector("summary")).not.toHaveClass("text-muted-foreground");
   });

   it("lists units by heading first, in authored order, each heading outside its own closed reveal", async () => {
      await show();
      const list = region("Depth & Trade-offs").querySelector(":scope > details")!;
      expect(within(list as HTMLElement).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Deep dive: caching", "Deep dive: skew", "Trade-offs"]);
      for (const id of ["deep-two", "deep-one", "trade-offs"]) {
         const heading = document.getElementById(id)!;
         expect(heading.tagName).toBe("H3");
         expect(heading.nextElementSibling!.tagName).toBe("DETAILS");
         expect(heading.nextElementSibling).toContainElement(main().getByText(`Text of ${id}.`));
         expect(heading.nextElementSibling).not.toContainElement(heading);
      }
      expect(revealOf("Text of deep-two.")).not.toBe(revealOf("Text of deep-one."));
   });

   it("puts the review material behind each surface's one control, with labelled groups as h3 and their units as h4", async () => {
      await show();
      const solution = region("Reference Solution").querySelector(":scope > details")!;
      expect([...solution.querySelectorAll("h3, h4")].map((h) => `${h.tagName} ${h.textContent}`)).toEqual([
         "H3 Reference design",
         "H3 Alternatives",
         "H4 Two-tower retrieval",
      ]);
      const review = region("Self-review").querySelector(":scope > details")!;
      expect([...review.querySelectorAll("h3, h4")].map((h) => `${h.tagName} ${h.textContent}`)).toEqual([
         "H3 Expectations by seniority",
         "H3 Rubric",
         "H4 ML formulation",
         "H3 Common mistakes",
      ]);
      expect(revealOf("Text of levels.")).toBe(review);
      for (const { id } of ML_SECTIONS) expect(document.querySelectorAll(`main [id="${id}"]`), id).toHaveLength(1); // every released section is an anchor
      expect(revealOf("Text of mistakes.")!.parentElement!.closest("details")).toBe(review);
   });

   it("never puts a heading inside a control, and never skips a heading level", async () => {
      await show();
      expect(document.querySelectorAll("summary :is(h1, h2, h3, h4, h5, h6)")).toHaveLength(0);
      const levels = [...document.querySelectorAll("main :is(h1, h2, h3, h4, h5, h6)")].map((h) => Number(h.tagName[1]));
      levels.forEach((level, index) => expect(level, `heading ${index}`).toBeLessThanOrEqual(index === 0 ? 1 : levels[index - 1] + 1));
   });

   it("puts a section with no position after the review surfaces, closed under 'More material', never counted", async () => {
      await show();
      const more = region("More material");
      expect(controls(more)).toEqual(["Show more material"]);
      expect(within(more).getByRole("heading", { level: 3, name: "Extra material" })).toBeInTheDocument();
      expect(region("Review").compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(more).queryByText(/^Step/)).not.toBeInTheDocument();
   });

   it("leads with difficulty and level as the prominent facts, then category, home Track and topics quietly", async () => {
      await show();
      const facts = document.querySelector("main dl")!;
      expect(within(facts as HTMLElement).getByText("Difficulty").nextElementSibling).toHaveTextContent("Hard");
      expect(within(facts as HTMLElement).getByText("Level").nextElementSibling).toHaveTextContent("Advanced");
      expect(main().getByText("ML system design")).toBeInTheDocument();
      expect(within(document.querySelector("main header")!).getByRole("link", { name: "Home Track" })).toHaveAttribute("href", "/tracks/home");
      expect(main().getByText(/ranking · evaluation/)).toBeInTheDocument();
      expect(main().getByRole("navigation", { name: "Breadcrumb" })).toHaveTextContent("Practice");
      expect(main().getByRole("link", { name: "Practice" })).toHaveAttribute("href", "/practice");
   });

   it("never invents a fact the API did not send", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, difficulty: null, level: null, category: null, tags: [] } });
      await show();
      expect(document.querySelector("main dl")).toBeNull();
      expect(main().queryByText(/system design/i)).not.toBeInTheDocument();
      expect(main().queryByText(/Topics/)).not.toBeInTheDocument();
   });
});

describe("technical content", () => {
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

   it("gives a stage-reference section no id or tab stop of its own beyond the section element", async () => {
      await show();
      expect(document.getElementById("clarify")!.querySelectorAll("[id], [tabindex]")).toHaveLength(0);
   });

   it("renders authored headings below the heading that contains them, capped at h6 (S-AX-2)", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame", "# Context\n\nThe challenge body."),
         section("hld", "high_level_design", "High-level design", "design", "## Request path\n\n### Cache\n\nBody."),
         section("deep", "deep_dive", "Deep dive", "depth_and_trade_offs", "# Inside a unit\n\nBody."),
         section("alt", "alternative", "Alternative", "reference_solution", "## Deep in an alternative\n\nBody."),
      ];
      const spine = [stage("frame"), stage("design"), stage("depth_and_trade_offs"), surface("reference_solution")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine } });
      await show();
      const level = (name: string) => Number(main().getByText(name).tagName[1]);
      expect(level("Context")).toBe(4); // under h3 "The challenge"
      expect(level("Request path")).toBe(5); // under the h3 section heading
      expect(level("Cache")).toBe(6);
      expect(level("Inside a unit")).toBe(4); // under the h3 unit heading
      expect(level("Deep in an alternative")).toBe(6); // under an h4 unit: 2 + 4, capped
   });
});

describe("a Problem with only today's section types (S-CMP-3, AC-9)", () => {
   const TODAY = [
      section("prompt", "prompt", "Prompt", "frame"),
      section("functional", "functional_requirements", "Functional requirements", "requirements"),
      section("hld", "high_level_design", "High-level design", "design"),
      section("reference", "reference_design", "Reference design", "reference_solution"),
   ];

   it("renders finished: Frame with the challenge, Requirements, Design and Reference Solution, and nothing else", async () => {
      const spine = [stage("frame"), stage("requirements"), stage("design"), surface("reference_solution")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, category: "system_design", sections: TODAY, spine } });
      await show();
      expect(within(region("Interview")).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Frame", "Requirements", "Design"]);
      expect(within(region("Review")).getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["Reference Solution"]);
      expect(main().getAllByText(/^Step \d of \d$/).map((cue) => cue.textContent)).toEqual(["Step 1 of 3", "Step 2 of 3", "Step 3 of 3"]);
      expect(main().queryByRole("region", { name: "More material" })).not.toBeInTheDocument();
      expect(main().queryByRole("region", { name: "Self-review" })).not.toBeInTheDocument();
      expect(main().queryByText(/^(Show a hint|Rubric|Compare with|The challenge is)/)).not.toBeInTheDocument();
      expect(within(region("The challenge")).getByText("Text of prompt.")).toBeInTheDocument();
      expect([...controls(region("Interview")), ...controls(region("Review"))]).toEqual(["Show reference for Requirements", "Show reference for Design", "Show the reference solution"]);
      expect(main().getByText("System design")).toBeInTheDocument();
   });
});

describe("withheld material (S-ENT-1, S-ENT-1a, S-SPN-12)", () => {
   const sections = [
      section("prompt", "prompt", "Prompt", "frame"),
      section("functional", "functional_requirements", "Functional requirements", "requirements"),
      section("hint-design", "hint", null, "design"),
      section("alternative", "alternative", "Released alternative", "reference_solution"),
   ];
   // Requirements is partly withheld, Design too (only a free hint is released there), Evaluate & Scale and Self-review wholly.
   const spine = [stage("frame"), stage("requirements", true), stage("design", true), stage("evaluate_and_scale", true), surface("reference_solution")];
   const withheld = { ...PROBLEM, category: "system_design", sections, spine, sections_withheld: true };

   it("says so once, before the Interview group, naming nothing that was withheld", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const notes = screen.getAllByRole("note");
      expect(notes).toHaveLength(1);
      expect(notes[0]).toHaveTextContent(/^Some material for this Problem is included with full access\.$/);
      expect(notes[0].compareDocumentPosition(region("Interview")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("keeps a wholly withheld interview stage with only safe metadata, and counts it", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      expect(main().getAllByText(/^Step \d of \d$/).map((cue) => cue.textContent)).toEqual(["Step 1 of 4", "Step 2 of 4", "Step 3 of 4", "Step 4 of 4"]);
      const scale = region("Evaluate & Scale");
      expect(scale).toHaveTextContent(/^Step 4 of 4Evaluate & ScaleShow how you would know it works.*PremiumThe material for this stage is included with full access\.$/);
      expect(scale.querySelectorAll("details")).toHaveLength(0);
   });

   it("reads a withheld stage whose only released material is a hint as partly withheld, and keeps the hint (X-1)", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const design = region("Design");
      expect(within(design).getByText("Some material in this stage is included with full access.")).toBeInTheDocument();
      expect(within(design).queryByText("The material for this stage is included with full access.")).not.toBeInTheDocument();
      expect(controls(design)).toEqual(["Show a hint, hint 1 for Design"]);
   });

   it("marks a partly withheld stage after its intent and still offers its released reference", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const requirements = region("Requirements");
      const line = within(requirements).getByText("Some material in this stage is included with full access.");
      expect(within(line.parentElement!).getByText("Premium")).toBeInTheDocument();
      const intent = within(requirements).getByText(/^Say what the system must do/);
      expect(intent.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(controls(requirements)).toEqual(["Show reference for Requirements"]);
      expect(within(region("Frame")).queryByText(/included with full access/)).not.toBeInTheDocument();
   });

   it("shows a partly withheld review surface's released material with no indication, and no wholly withheld surface", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: withheld });
      await show();
      const solution = region("Reference Solution");
      expect(controls(solution)).toEqual(["Show the alternatives", "Show reference: Released alternative"]);
      expect(within(solution).queryByText(/included with full access|Premium/)).not.toBeInTheDocument();
      expect(main().queryByRole("region", { name: "Self-review" })).not.toBeInTheDocument();
   });

   it("shows no note and no indication when nothing was withheld", async () => {
      await show();
      expect(screen.queryByRole("note")).not.toBeInTheDocument();
      expect(main().queryByText(/included with full access/)).not.toBeInTheDocument();
   });

   it("still says so, once, when every section was withheld", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections: [], spine: [], sections_withheld: true } });
      await show();
      expect(screen.getAllByRole("note")).toHaveLength(1);
      expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
   });
});

describe("material the frontend cannot place (S-SPN-13)", () => {
   it("reads an unknown type in a known position as closed stage reference, titled or 'Additional material'", async () => {
      const sections = [section("prompt", "prompt", "Prompt", "frame"), section("future", "p4_future_unit", null, "design"), section("named", "p4_future_unit", "Named", "design")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame"), stage("design")] } });
      await show();
      const design = region("Design");
      expect(controls(design)).toEqual(["Show reference for Design"]);
      expect(within(design).getAllByRole("heading", { level: 3 }).map((h) => h.textContent)).toEqual(["Additional material", "Named"]);
      expect(main().queryByRole("region", { name: "More material" })).not.toBeInTheDocument();
   });

   it("puts an unknown position after the review surfaces, drops an unplaceable hint, and lists no unknown spine entry", async () => {
      const sections = [
         section("prompt", "prompt", "Prompt", "frame"),
         section("zone", "p4_future_unit", null, "p4_future_zone"),
         section("hint-zone", "hint", null, "p4_future_zone"),
         section("reference", "reference_design", "Reference design", "reference_solution"),
      ];
      const spine = [stage("frame"), stage("p4_future_zone"), surface("reference_solution")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine } });
      await show();
      expect(main().getAllByText(/^Step \d of \d$/).map((cue) => cue.textContent)).toEqual(["Step 1 of 1"]);
      const more = region("More material");
      expect(within(more).getByRole("heading", { level: 3, name: "Additional material" })).toBeInTheDocument();
      expect(revealOf("Text of zone.")).not.toHaveAttribute("open");
      expect(main().queryByText("Text of hint-zone.")).not.toBeInTheDocument();
      expect(region("Review").compareDocumentPosition(more) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("reads a Problem from a backend with no spine as closed 'More material' only: no stage, no step, no open challenge", async () => {
      const sections = ML_SECTIONS.map(({ id, type, title, body }) => ({ id, type, title, body }));
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: undefined } });
      await show();
      expect(main().queryByRole("region", { name: "Interview" })).not.toBeInTheDocument();
      expect(main().queryByText(/^Step/)).not.toBeInTheDocument();
      expect(main().queryByText("The challenge")).not.toBeInTheDocument();
      expect(revealOf("Text of prompt.")).not.toHaveAttribute("open");
      expect(main().queryByText("Text of hint-frame.")).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
   });
});

describe("Before you start", () => {
   it("groups the prerequisites and the applied Knowledge from the relations the page already has, never prefetched", async () => {
      await show();
      const prep = main().getByRole("region", { name: "Before you start" });
      const groups = within(prep).getAllByRole("heading", { level: 3 }).map((h) => h.textContent);
      expect(groups).toEqual(["Prerequisites", "Knowledge applied"]);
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

describe("the split reader's stages (P8-T29, P8-UX-05; replaces the outline, S-LAY-2)", () => {
   const bar = () => screen.getByRole("navigation", { name: "Problem stages" });
   const shown = (name: string) => !region(name).closest("[data-stage]")!.hasAttribute("hidden");

   it("lists every stage and surface in spine order, interview stages numbered, the first one current", async () => {
      await show();
      const buttons = within(bar()).getAllByRole("button");
      expect(buttons.map((button) => button.textContent)).toEqual([...STAGES.map((name, index) => `${index + 1}${name}`), ...SURFACES, "More material"]);
      expect(buttons.filter((button) => button.getAttribute("aria-current") === "step").map((button) => button.textContent)).toEqual(["1Frame"]);
   });

   it("shows one stage at a time, keeping every released stage in the document", async () => {
      await show();
      expect([...STAGES, ...SURFACES].filter(shown)).toEqual(["Frame"]);
      expect(region("Review").closest("[data-stage]") ?? region("Review").parentElement).toHaveAttribute("hidden");
   });

   it("moves to the stage it was asked for, focuses it, opens nothing and writes no fragment", async () => {
      await show();
      fireEvent.click(within(bar()).getByRole("button", { name: /Evaluate & Scale/ }));
      expect([...STAGES, ...SURFACES].filter(shown)).toEqual(["Evaluate & Scale"]);
      expect(document.getElementById("problem_evaluate_and_scale")).toHaveFocus();
      expect(window.location.hash).toBe("");
      expect(document.querySelectorAll("main details[data-reveal][open]")).toHaveLength(0);
   });

   it("steps to the previous and next stage, across Interview and Review", async () => {
      await show();
      const steps = () => within(screen.getByRole("navigation", { name: "Previous or next stage" }));
      expect(steps().queryByRole("button", { name: /Previous stage/ })).not.toBeInTheDocument();
      fireEvent.click(steps().getByRole("button", { name: "Next stage: Requirements" }));
      expect([...STAGES, ...SURFACES].filter(shown)).toEqual(["Requirements"]);
      fireEvent.click(within(bar()).getByRole("button", { name: /Follow-ups/ }));
      fireEvent.click(steps().getByRole("button", { name: `Next stage: ${SURFACES[0]}` }));
      expect([...STAGES, ...SURFACES].filter(shown)).toEqual([SURFACES[0]]);
      fireEvent.click(steps().getByRole("button", { name: "Previous stage: Follow-ups" }));
      expect([...STAGES, ...SURFACES].filter(shown)).toEqual(["Follow-ups"]);
   });

   it("offers Challenge and Work as one radio group for narrow widths, Challenge first", async () => {
      await show();
      const group = screen.getByRole("group", { name: "Show" });
      expect(group).toHaveClass("lg:hidden");
      const [challenge, work] = within(group).getAllByRole("radio");
      expect(challenge).toBeChecked();
      fireEvent.click(work);
      expect(work).toBeChecked();
      expect(document.querySelector('[data-pane="challenge"]')).toHaveClass("max-lg:hidden");
      expect(document.querySelector('[data-pane="work"]')).not.toHaveClass("max-lg:hidden");
      expect(window.location.hash).toBe("");
   });

   it("is left out when there is only one stage to show, and nothing to reveal offers no Show everything", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections: [section("prompt", "prompt", "Prompt", "frame")], spine: [stage("frame")] } });
      await show();
      expect(screen.queryByRole("navigation", { name: "Problem stages" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /everything/ })).not.toBeInTheDocument();
      expect(screen.getByText("Text of prompt.")).toBeInTheDocument();
   });

   it("keeps Show everything on a single-position Problem that has reveals, with no links to jump between (S-RVL-6)", async () => {
      const sections = [section("prompt", "prompt", "Prompt", "frame"), section("hint-frame", "hint", null, "frame"), section("question", "clarification", "How fresh?", "frame")];
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections, spine: [stage("frame")] } });
      await show();
      expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
      expect(screen.queryByRole("list", { name: "Interview" })).not.toBeInTheDocument();
      expect(main().queryByRole("link", { name: "Frame" })).not.toBeInTheDocument();
      expect(main().queryByText("Outline")).not.toBeInTheDocument(); // no phone disclosure either

      const button = screen.getByRole("button", { name: "Show everything" });
      expect(region("Frame").contains(button)).toBe(false); // never beside the challenge
      fireEvent.click(button);
      expect(document.querySelectorAll("main details[data-reveal][open]")).toHaveLength(document.querySelectorAll("main details[data-reveal]").length);
      expect(liveRegions()[0]).toHaveTextContent("Everything is shown.");
      fireEvent.click(screen.getByRole("button", { name: "Hide everything" }));
      expect(document.querySelectorAll("main details[data-reveal][open]")).toHaveLength(0);
   });
});

describe("the Track sidebar and drawer on a placed Problem (A-5, S6-RDR)", () => {
   it("marks the home Track in the Track bar as holding this page (FE-3 §6.1)", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: HOME.id, slug: HOME.slug, title: HOME.title, summary: "" }] } });
      await show();
      expect(within(screen.getByRole("navigation", { name: "Tracks" })).getByRole("link", { name: HOME.title })).toHaveAttribute("aria-current", "true");
   });

   it("never waits for the Track list before the Problem itself", async () => {
      listCatalogTracks.mockReturnValue(new Promise(() => {}));
      await expect(CatalogItemPage({ type: "problem", slug: "rank" })).resolves.toBeTruthy();
   });

   const sidebar = () => screen.getByRole("navigation", { name: "Track contents" });
   const follows = (a: Element, b: Element) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

   it("lists the home Track's outline in order from the Track the page already read, marking the current Problem", async () => {
      await show();
      const links = within(sidebar()).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/tracks/home", "/lessons/before", "/problems/rank", "/problems/after", "/lessons/after", "/tracks/home"]);
      expect(links.filter((link) => link.getAttribute("aria-current") === "page").map((link) => link.getAttribute("href"))).toEqual(["/problems/rank"]);
      expect(within(sidebar()).getByRole("link", { name: /Title rank/ })).toHaveTextContent("Practice problem");
      expect(within(sidebar()).getAllByText("Premium")).toHaveLength(2);
      expect(getCatalogTrack).toHaveBeenCalledTimes(1);
   });

   // P8-T29: with the Track sidebar in the shell, the Problem's own stages stay distinct, in the split's work column, on the desk.
   it("keeps the Problem's own stages distinct from the Track, in the split from lg, on the desk surface", async () => {
      const { container } = await show();
      expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
      expect(screen.getByRole("navigation", { name: "Problem stages" }).closest('[data-pane="work"]')).not.toBeNull();
      expect(within(sidebar()).queryByRole("link", { name: "Frame" })).not.toBeInTheDocument();
      expect(container.querySelector("main > div")).toHaveClass("lg:grid");
      expect(container.querySelector("main > div")?.className).toContain("lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]");
      expect(container.querySelector("main")?.closest("[data-reader]")).toHaveAttribute("data-reader-surface", "desk");
   });

   // P8-T26: the sidebar is the shell's rail, before the page's <main>; the bottom outline gives way where the rail exists (md).
   it("sits in the shell's rail before the page, and replaces the bottom outline from md", async () => {
      await show();
      expect(sidebar().closest("#reader-track-sidebar")).not.toBeNull();
      follows(sidebar(), screen.getByRole("main"));
      expect(screen.getByText("Full outline of Home Track").closest("details")).toHaveClass("lg:hidden");
   });

   // P8-T26: the control is in the shell's top bar, before the page, and shows below md.
   it("offers the shell's Track contents control below md, which opens the same outline", async () => {
      await show();
      const control = screen.getByRole("button", { name: "Track contents" });
      expect(control.parentElement).toHaveClass("lg:hidden");
      follows(control, screen.getByRole("heading", { level: 1 }));
      fireEvent.click(control);
      const drawer = screen.getByRole("dialog", { name: "Home Track" });
      expect(within(drawer).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/tracks/home", "/lessons/before", "/problems/rank", "/problems/after", "/lessons/after", "/tracks/home"]);
      expect(getCatalogTrack).toHaveBeenCalledTimes(1);
   });

   it("leaves today's layout, with no sidebar, control or hidden bottom outline, when the Track does not place the Problem", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...HOME, modules: [{ ...HOME.modules[0], items: [entry("problem.other")] }] } });
      const { container } = await show();
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Track contents" })).not.toBeInTheDocument();
      expect(container.querySelector("main > div")?.className).toContain("lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)]");
      expect(screen.getByRole("navigation", { name: "Problem stages" })).toBeInTheDocument();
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
      expect(screen.queryByRole("navigation", { name: "Outline" })).not.toBeInTheDocument();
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
      expect(within(main().getByRole("region", { name: "Related Problems" })).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/problems/sibling"]);
      expect(within(main().getByRole("region", { name: "Related Lessons" })).getAllByRole("link").map((l) => l.getAttribute("href"))).toEqual(["/lessons/deep"]);

      const steps = main().getByRole("navigation", { name: "Previous and next in Home Track" });
      expect(within(steps).getByRole("link", { name: "Previous lesson: Title before" })).toHaveAttribute("href", "/lessons/before");
      expect(within(steps).getByRole("link", { name: "Next lesson: Title after, premium" })).toHaveAttribute("href", "/lessons/after");
      expect(within(steps).getAllByRole("link")).toHaveLength(2);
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

describe("page-level reveal state (S-RVL-6 … S-RVL-10, S-AX-4, S-AX-5, S-PST-1)", () => {
   const reveals = () => [...document.querySelectorAll<HTMLDetailsElement>("main details[data-reveal]")];
   const opened = () => reveals().filter((details) => details.open).map((details) => details.querySelector(":scope > summary")!.textContent);
   const settle = async () => {
      // The fragment follower is deliberately deferred to a zero-delay macrotask. Queue this sentinel behind it and let
      // waitFor poll however slowly the worker is scheduled instead of assuming a fixed number of milliseconds is enough.
      let macrotask = false;
      window.setTimeout(() => {
         macrotask = true;
      }, 0);
      await waitFor(() => expect(macrotask).toBe(true));
   };
   const arrive = async (fragment: string) => {
      window.history.replaceState(null, "", fragment);
      await show();
      await settle();
   };
   const press = (name: string) => fireEvent.click(screen.getAllByRole("button", { name })[0]);

   describe("Show everything / Hide everything", () => {
      it("is a control of the outline only, absent beside the challenge", async () => {
         await show();
         // P8-T29: exactly one per page, with the stage bar in the work column, never beside the challenge.
         expect(screen.getAllByRole("button", { name: "Show everything" })).toHaveLength(1);
         expect(screen.getByRole("button", { name: "Show everything" }).closest('[data-pane="work"]')).not.toBeNull();
         expect(region("The challenge").querySelector("button")).toBeNull();
         expect(region("Frame").querySelector("button")).toBeNull();
      });

      it("opens every reveal and then reads Hide everything", async () => {
         await show();
         expect(opened()).toEqual([]);
         press("Show everything");
         expect(opened()).toHaveLength(reveals().length);
         expect(reveals().length).toBeGreaterThan(10);
         expect(screen.getAllByRole("button", { name: "Hide everything" })).toHaveLength(1);
         expect(screen.queryByRole("button", { name: "Show everything" })).not.toBeInTheDocument();
      });

      it("returns to the challenge-first view, closing what the reader opened too", async () => {
         await show();
         const mine = reveals()[0];
         mine.open = true;
         fireEvent(mine, new Event("toggle"));
         press("Show everything");
         press("Hide everything");
         expect(opened()).toEqual([]);
         expect(screen.getAllByRole("button", { name: "Show everything" })).toHaveLength(1);
      });

      it("announces each press once, politely, in one live region", async () => {
         await show();
         const status = liveRegions()[0];
         expect(status).toHaveTextContent("");
         press("Show everything");
         expect(status).toHaveTextContent("Everything is shown.");
         press("Hide everything");
         expect(status).toHaveTextContent("Everything is hidden.");
         expect(liveRegions()).toHaveLength(1);
      });

      it("moves no focus", async () => {
         await show();
         const button = screen.getByRole("button", { name: "Show everything" });
         button.focus();
         fireEvent.click(button);
         expect(document.activeElement).toBe(button);
      });

      it("keeps native opening and closing in step: closing one leaves the others shown", async () => {
         await show();
         press("Show everything");
         const one = reveals()[3];
         one.open = false;
         fireEvent(one, new Event("toggle"));
         expect(opened()).toHaveLength(reveals().length - 1);
         press("Hide everything");
         expect(opened()).toEqual([]);
      });
   });

   describe("a fragment naming released material", () => {
      it("opens a unit's list and the unit, and moves focus to the unit's heading", async () => {
         await arrive("#deep-one");
         expect(opened()).toEqual(["Compare with the topics the reference goes deep on", "Show reference: Deep dive: skew"]);
         await waitFor(() => expect(document.getElementById("deep-one")).toHaveFocus());
      });

      it("opens a clarification the same way", async () => {
         await arrive("#question");
         expect(opened()).toEqual(["Compare with a strong candidate's questions", "Show the interviewer's answer: How fresh must features be?"]);
         await waitFor(() => expect(document.getElementById("question")).toHaveFocus());
      });

      it.each([
         ["a stage-reference section", "#features", ["Show reference for ML Reasoning"]],
         ["a hint", "#hint-frame", ["Show a hint, hint 1 for Frame"]],
         ["reference_design", "#reference", ["Show the reference solution"]],
         ["level_expectations", "#levels", ["Open self-review"]],
         ["common_mistakes", "#mistakes", ["Open self-review", "Show common mistakes"]],
      ])("opens the reveal around %s, and moves no focus (S-AX-4)", async (_, fragment, expected) => {
         await arrive(fragment);
         expect(opened()).toEqual(expected);
         expect(document.activeElement).toBe(document.body);
      });

      it("scrolls to the target once it is shown, instantly", async () => {
         const scroll = vi.fn();
         Element.prototype.scrollIntoView = scroll;
         await arrive("#features");
         await waitFor(() => expect(scroll).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
         expect(scroll.mock.contexts.at(-1)).toBe(document.getElementById("features"));
      });

      it("follows a fragment that arrives later, from an in-page link", async () => {
         await arrive("#");
         expect(opened()).toEqual([]);
         window.location.hash = "#deep-two";
         await waitFor(() => expect(opened()).toContain("Show reference: Deep dive: caching"));
         expect(opened()).toHaveLength(2);
      });

      it("follows a hash the client router wrote with pushState, which fires no hashchange", async () => {
         const navigation = new EventTarget();
         Object.defineProperty(window, "navigation", { value: navigation, configurable: true });
         try {
            await arrive("#");
            expect(opened()).toEqual([]);
            window.history.pushState(null, "", "#deep-two");
            navigation.dispatchEvent(new Event("currententrychange"));
            await waitFor(() => expect(opened()).toContain("Show reference: Deep dive: caching"));
            await waitFor(() => expect(document.getElementById("deep-two")).toHaveFocus());
         } finally {
            Reflect.deleteProperty(window, "navigation");
         }
      });

      it("opens only the path of the one it names, so a second unit stays closed (S-RVL-10)", async () => {
         await arrive("#deep-one");
         expect(document.querySelector<HTMLDetailsElement>('details[data-reveal="deep-two"]')!.open).toBe(false);
      });
   });

   describe("a fragment that opens nothing", () => {
      it.each([
         ["the challenge", "#prompt"],
         ["a position (page id)", "#problem_frame"],
         ["an absent id", "#not-in-this-problem"],
         ["a malformed escape", "#%E0%A4%A"],
         ["no fragment", ""],
      ])("%s: everything stays closed, nothing takes focus, nothing throws", async (_, fragment) => {
         await arrive(fragment);
         expect(opened()).toEqual([]);
         expect(document.activeElement).toBe(document.body);
      });

      it("treats a withheld section's id as absent: it is not in the page, so it opens nothing", async () => {
         const withheld = ML_SECTIONS.filter(({ id }) => id !== "features");
         getCatalogItem.mockResolvedValue({ status: "ok", data: { ...PROBLEM, sections: withheld, sections_withheld: true } });
         await arrive("#features");
         expect(document.getElementById("features")).toBeNull();
         expect(opened()).toEqual([]);
      });
   });

   it("writes nothing: no storage, cookie or query, and no fragment beyond the one followed or the outline's position id (S-PST-1)", async () => {
      await arrive("#deep-one");
      press("Show everything");
      press("Hide everything");
      reveals()[2].open = true;
      fireEvent(reveals()[2], new Event("toggle"));
      expect(window.localStorage).toHaveLength(0);
      expect(window.sessionStorage).toHaveLength(0);
      expect(document.cookie).toBe("");
      expect(window.location.search).toBe("");
      expect(window.location.hash).toBe("#deep-one");

      // P8-T29: the stage bar changes the shown stage without writing a fragment (S-RVL-10).
      fireEvent.click(within(screen.getByRole("navigation", { name: "Problem stages" })).getByRole("button", { name: /Requirements/ }));
      expect(window.location.hash).toBe("#deep-one");
   });
});
