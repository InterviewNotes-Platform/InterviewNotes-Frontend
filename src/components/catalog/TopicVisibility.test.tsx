import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { CatalogMeta } from "@/lib/catalog/types";
import { CardTopics } from "./KnowledgeBrowse";
import { ProblemHeader } from "./ProblemHeader";

const meta = (tags: string[]): CatalogMeta => ({
   id: "problem.feed",
   type: "problem",
   slug: "feed",
   title: "Design a Feed Ranker",
   summary: "",
   tags,
   category: null,
   difficulty: null,
   level: null,
   access: "free",
});

describe("internal practice tags are never displayed as topics", () => {
   it("a card's topic line leaves them out and renders nothing when they are the only tags", () => {
      const { container, rerender } = render(<CardTopics tags={["practice-ready", "ranking", "practice-ai-ready"]} />);
      expect(container.textContent).toContain("ranking");
      expect(container.textContent).not.toContain("practice-ready");
      expect(container.textContent).not.toContain("practice-ai-ready");
      rerender(<CardTopics tags={["practice-ready", "practice-ai-ready"]} />);
      expect(container.textContent?.trim() ?? "").not.toContain("practice");
   });

   it("the Problem reader's Topics line leaves them out", () => {
      render(<ProblemHeader meta={meta(["practice-ready", "ranking", "practice-ai-ready"])} />);
      const line = screen.getByText(/^Topics:/);
      expect(line.textContent).toContain("ranking");
      expect(line.textContent).not.toContain("practice-ready");
      expect(line.textContent).not.toContain("practice-ai-ready");
   });

   it("the Problem reader shows no Topics line when they are the only tags", () => {
      render(<ProblemHeader meta={meta(["practice-ready", "practice-ai-ready"])} />);
      expect(screen.queryByText(/^Topics:/)).toBeNull();
   });
});
