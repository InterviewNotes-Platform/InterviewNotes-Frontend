import type { ComponentProps } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { ModuleView } from "./ModuleView";

const entry = (id: string, access: "free" | "premium" = "free"): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access, primary: true };
};
const TRACK: CatalogTrack = {
   id: "track.home",
   slug: "home",
   title: "Home Track",
   summary: "",
   modules: [
      { key: "basics", title: "Part basics", position: 1, items: [entry("lesson.alpha"), entry("lesson.paid", "premium"), entry("problem.beta")] },
      { key: "later", title: "Part later", position: 2, items: [] },
   ],
};

const DESIGN_TRACK: CatalogTrack = {
   id: "track.genai-system-design",
   slug: "genai-system-design",
   title: "GenAI System Design",
   summary: "",
   modules: [
      {
         key: "retrieval",
         title: "Retrieval and generation",
         position: 1,
         items: [
            { ...entry("problem.alpha"), summary: "Ground answers in private documents." },
            { ...entry("problem.beta"), summary: "Serve several tenants safely." },
            { ...entry("lesson.gamma"), summary: "Retrieval basics." },
         ],
      },
   ],
};

const view = (index = 0) => render(<ModuleView track={TRACK} index={index} summaries={new Map([["lesson.alpha", "Alpha summary."]])} />);
const toggle = (label: string) => screen.getByRole("button", { name: new RegExp(`^${label}`) });
const section = (label: string) => screen.getByRole("region", { name: label });

afterEach(() => window.sessionStorage.clear());

describe("Module page (FE-3 §6.4)", () => {
   it("says where it is: breadcrumb, one segment per Module, position and one h1", () => {
      view();
      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(within(crumbs).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/tracks", "/tracks/home"]);
      expect(within(crumbs).getByText("Module 1")).toHaveAttribute("aria-current", "page");
      expect(document.querySelector('[data-slot="module-segments"]')!.children).toHaveLength(2);
      expect(screen.getByText("Module 1 of 2")).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 1, name: "Part basics" })).toBeInTheDocument();
   });

   it("has Lessons open and Practice closed, each counted, and keeps a section it has nothing for at zero", () => {
      view();
      expect(toggle("Lessons")).toHaveAttribute("aria-expanded", "true");
      expect(toggle("Lessons")).toHaveTextContent("2 Lessons");
      expect(toggle("Practice")).toHaveAttribute("aria-expanded", "false");
      expect(toggle("Practice")).toHaveTextContent("1 Problem");
      expect(toggle("Knowledge to keep open")).toHaveTextContent("0 entries");
      expect(document.body.textContent).not.toMatch(/You will be able to|Before you start/);
   });

   it("lists rows with their type, summary and one access chip, and premium rows stay links", () => {
      view();
      const [alpha, paid] = within(section("Lessons")).getAllByRole("link");
      expect(alpha).toHaveTextContent("Lesson · Alpha summary.");
      expect(alpha).toHaveTextContent("Free");
      expect(paid).toHaveAttribute("href", "/lessons/paid");
      expect(paid).toHaveTextContent("Premium");
      expect(paid).not.toHaveTextContent("Free");
      expect(within(section("Practice")).getByRole("link", { hidden: true })).toHaveTextContent("Practice problem");
   });


   it("puts worked-design cards first on a design-first Track and renames Lessons as supporting", () => {
      render(<ModuleView track={DESIGN_TRACK} index={0} summaries={new Map([["lesson.gamma", "Retrieval basics."]])} />);
      expect(within(screen.getByRole("navigation", { name: "Breadcrumb" })).getByText("Subdomain 1")).toHaveAttribute("aria-current", "page");
      expect(screen.getByText("Subdomain 1 of 1")).toBeInTheDocument();
      expect(toggle("Worked designs")).toHaveAttribute("aria-expanded", "true");
      expect(toggle("Supporting lessons")).toHaveAttribute("aria-expanded", "false");
      expect(screen.queryByRole("button", { name: /^Practice/ })).toBeNull();
      const designs = section("Worked designs");
      expect(within(designs).getByRole("link", { name: /Title alpha/ })).toHaveAttribute("href", "/problems/alpha");
      expect(within(designs).getByText("Ground answers in private documents.")).toBeInTheDocument();
      expect(within(designs).getByText("Serve several tenants safely.")).toBeInTheDocument();
      expect(within(section("Supporting lessons")).getByRole("link", { name: /Title gamma/ })).toHaveTextContent("Lesson · Retrieval basics.");
   });

   it("keeps focus on the button it toggles and remembers the choice for the tab session", () => {
      const first = view();
      toggle("Practice").focus();
      fireEvent.click(toggle("Practice"));
      expect(toggle("Practice")).toHaveFocus();
      expect(toggle("Practice")).toHaveAttribute("aria-expanded", "true");
      first.unmount();
      view();
      expect(toggle("Practice")).toHaveAttribute("aria-expanded", "true");
      expect(toggle("Lessons")).toHaveAttribute("aria-expanded", "true");
   });

   it("says so for a Module with nothing published", () => {
      view(1);
      expect(screen.getAllByRole("button").map((button) => button.textContent)).toEqual([
         expect.stringContaining("0 Lessons"),
         expect.stringContaining("0 entries"),
         expect.stringContaining("0 Problems"),
      ]);
      expect(within(section("Lessons")).getByText("None in this Module yet")).toBeInTheDocument();
      expect(screen.getByText("No published steps yet")).toBeInTheDocument();
   });
});
