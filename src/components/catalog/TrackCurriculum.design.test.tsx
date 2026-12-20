import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogModule, CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
      useLinkStatus: () => ({ pending: false }),
   };
});

import { TrackCurriculum, TrackHeader } from "./TrackCurriculum";

const entry = (id: string, over: Partial<CatalogOutlineEntry> = {}): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const mod = (key: string, items: CatalogOutlineEntry[]): CatalogModule => ({ key, title: `Part ${key}`, position: 0, items });
const track = (modules: CatalogModule[], over: Partial<CatalogTrack> = {}): CatalogTrack => ({
   id: "track.genai-system-design",
   slug: "genai-system-design",
   title: "GenAI System Design",
   summary: "What this Track covers.",
   modules,
   ...over,
});

const DESIGN_TRACK = track([
   mod("retrieval", [entry("lesson.rag-basics"), entry("problem.document-qa"), entry("problem.ticket-search", { access: "premium" })]),
   mod("agents", [entry("problem.support-agent"), entry("lesson.tool-use")]),
]);

function view(t: CatalogTrack = DESIGN_TRACK) {
   const curriculum = curriculumOf(t);
   return render(
      <main>
         <TrackHeader track={t} curriculum={curriculum} />
         <TrackCurriculum track={t} curriculum={curriculum} />
      </main>
   );
}

describe("design-first Track curriculum", () => {
   it("starts at the first worked design rather than a supporting Lesson", () => {
      view();
      expect(screen.getByRole("link", { name: "Start the Track" })).toHaveAttribute("href", "/problems/document-qa");
   });

   it("describes Problems as worked designs and Lessons as supporting in the masthead count", () => {
      view();
      expect(document.querySelector('[data-slot="curriculum-summary"]')).toHaveTextContent("2 subdomains · 3 worked designs · 2 supporting lessons");
   });

   it("offers the optional curriculum map without replacing the numbered roadmap", () => {
      view();
      expect(screen.getByRole("link", { name: "Curriculum map" })).toHaveAttribute("href", "/tracks/genai-system-design/map");
      expect(screen.getByRole("group", { name: "Part retrieval" })).toBeInTheDocument();
   });

   it("offers same-page jump chips to the subdomains in API order", () => {
      view();
      const map = screen.getByRole("navigation", { name: "Jump to a subdomain" });
      expect(within(map).getAllByRole("link").map((link) => [link.getAttribute("href"), link.textContent])).toEqual([
         ["#retrieval", expect.stringContaining("Part retrieval")],
         ["#agents", expect.stringContaining("Part agents")],
      ]);
   });

   it("renders each subdomain as a numbered path of direct worked-design links", () => {
      view();
      const retrieval = screen.getByRole("group", { name: "Part retrieval" });
      const links = within(retrieval).getAllByRole("link", { name: /^Title/ });
      expect(links.slice(0, 2).map((link) => link.getAttribute("href"))).toEqual(["/problems/document-qa", "/problems/ticket-search"]);
      expect(within(retrieval).getAllByRole("heading", { level: 3 }).map((heading) => heading.textContent)).toEqual(["Title document-qa", "Title ticket-search"]);
      expect(within(retrieval).getAllByText("Start here")).toHaveLength(1);
      expect(screen.getAllByText("Start here")).toHaveLength(1);
      expect(within(retrieval).getByRole("link", { name: "Open subdomain 1: Part retrieval" })).toHaveAttribute("href", "/tracks/genai-system-design/modules/retrieval");
      expect(document.querySelectorAll('[data-slot="architecture-thumb"]')).toHaveLength(3);
   });

   it("keeps supporting Lessons secondary in collapsed native disclosures", () => {
      view();
      const retrieval = screen.getByRole("group", { name: "Part retrieval" });
      const support = retrieval.querySelector("details")!;
      expect(support).not.toHaveAttribute("open");
      expect(within(support as HTMLElement).getByText("Supporting lessons (1), optional")).toBeInTheDocument();
      expect(within(support as HTMLElement).getByRole("link", { name: /rag-basics/ })).toHaveAttribute("href", "/lessons/rag-basics");
   });

   it("keeps supporting Lessons collapsed even when a subdomain has no worked design yet", () => {
      view(track([mod("foundation", [entry("lesson.foundation")])]));
      const support = screen.getByRole("group", { name: "Part foundation" }).querySelector("details")!;
      expect(support).not.toHaveAttribute("open");
   });

   it("keeps Coding, Behavioral and unmapped Tracks on the existing Module board", () => {
      for (const slug of ["ml-and-ai-coding", "behavioral-interview-preparation", "a-new-track"]) {
         const t = track(DESIGN_TRACK.modules, { id: `track.${slug}`, slug });
         const { unmount } = view(t);
         expect(document.querySelector('[data-slot="architecture-thumb"]')).toBeNull();
         expect(screen.queryByRole("link", { name: "Curriculum map" })).not.toBeInTheDocument();
         expect(screen.getByRole("group", { name: "Part retrieval" })).toHaveTextContent("Module 1");
         unmount();
      }
   });

   it("marks Premium designs without inventing level, time or quiz metadata", () => {
      view();
      const premium = screen.getByRole("heading", { level: 3, name: "Title ticket-search" }).closest("article")!;
      expect(within(premium as HTMLElement).getByText("Premium")).toBeInTheDocument();
      expect((premium as HTMLElement).textContent).not.toMatch(/SDE|\d+\s*min|quiz/i);
   });
});
