import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { protectInlineMath } from "@/lib/perf/markdownTree";
import { CatalogBody } from "./CatalogBody";

function renderText(text: string) {
   return render(<CatalogBody body={{ format: "markdown@1", text }} />);
}

describe("CatalogBody inline math", () => {
   it("typesets a TeX inline expression instead of exposing Markdown-mangled source", () => {
      const { container } = renderText("The distance is \\(\\max_i |p_i - q_i|\\) here.");
      expect(container.querySelector(".katex")).not.toBeNull();
      expect(container.querySelector("em")).toBeNull();
      expect(container).not.toHaveTextContent("\\(");
   });

   it("protects TeX source from Markdown emphasis and leaves ordinary currency as text", () => {
      const { container } = renderText("Use \\(p = wq / (wq + 1 - q)\\); the price is $250 and the fee is $20.");
      expect(container.querySelector(".katex")).not.toBeNull();
      expect(container).toHaveTextContent("the price is $250 and the fee is $20.");
   });

   it("keeps delimiter examples in inline and fenced code literal", () => {
      const { container } = renderText("Use `\\(x\\)` literally.\n\n```text\n\\(x\\)\n```");
      expect(container.querySelector(".katex")).toBeNull();
      expect(screen.getAllByText("\\(x\\)")).toHaveLength(2);
   });

   it("keeps examples in indented, nested fenced, and multiline inline code literal", () => {
      const text = [
         "    \\(indented\\)",
         "",
         "````text",
         "```",
         "\\(nested\\)",
         "```",
         "````",
         "",
         "`before",
         "\\(spanning\\)",
         "after`",
      ].join("\n");
      const { container } = renderText(text);
      expect(container.querySelector(".katex")).toBeNull();
      expect(screen.getByText(/\\\(indented\\\)/)).toBeInTheDocument();
      expect(screen.getByText(/\\\(nested\\\)/)).toBeInTheDocument();
      expect(screen.getByText(/\\\(spanning\\\)/)).toBeInTheDocument();
   });

   it("does not rewrite escaped parentheses in a link destination", () => {
      renderText("[example](https://example.test/a\\(b\\))");
      expect(screen.getByRole("link", { name: "example" })).toHaveAttribute("href", "https://example.test/a(b)");
   });

   it("keeps a delimiter example in link-label inline code literal", () => {
      const { container } = renderText("[`\\(x\\)`](https://example.test)");
      expect(container.querySelector(".katex")).toBeNull();
      expect(screen.getByRole("link", { name: "\\(x\\)" })).toHaveAttribute("href", "https://example.test");
   });

   it("typesets pipe notation inside a GFM table cell without splitting the row", () => {
      const { container } = renderText("| Term | Formula |\n| --- | --- |\n| norm | \\(\\|x\\|\\) and \\(|y|\\) |");
      expect(container.querySelectorAll(".katex")).toHaveLength(2);
      expect(container.querySelectorAll("tbody td")).toHaveLength(2);
   });

   it("does not let a literal opening delimiter hide the next expression", () => {
      const { container } = renderText("Use `\\(` as the opener, then \\(x_i\\).");
      expect(container.querySelectorAll(".katex")).toHaveLength(1);
      expect(screen.getByText("\\(")).toBeInTheDocument();
   });

   it("typesets TeX opening quotes instead of treating them as Markdown code", () => {
      const { container } = renderText("A quoted result is \\(\\text{``hello''}\\).");
      expect(container.querySelectorAll(".katex")).toHaveLength(1);
      expect(container.querySelector("code")).toBeNull();
   });

   it("typesets consecutive TeX expressions whose quote marks would otherwise form Markdown code", () => {
      const { container } = renderText("Compare \\(\\text{``one''}\\) with \\(\\text{``two''}\\).");
      expect(container.querySelectorAll(".katex")).toHaveLength(2);
      expect(container.querySelector("code")).toBeNull();
   });

   it("does not put line-padding characters into multiline TeX", () => {
      const { container } = renderText("A multiline result is \\(a +\nb\\).");
      const annotation = container.querySelector("annotation");
      expect(container.querySelectorAll(".katex")).toHaveLength(1);
      expect(annotation?.textContent).toBe("a +\nb");
   });

   it("does not let TeX quote artifacts rewrite an intervening link destination", () => {
      const { container } = renderText(
         "\\(\\text{``one''}\\) [label](https://example.test/a-\\(b\\)) and \\(\\text{``two''}\\).",
      );
      expect(container.querySelectorAll(".katex")).toHaveLength(2);
      expect(screen.getByRole("link", { name: "label" })).toHaveAttribute("href", "https://example.test/a-(b)");
   });

   it("does not use an escaped parenthesis in a link destination as a math closer", () => {
      const { container } = renderText("An unmatched \\( opener keeps [label](https://example.test/a-\\)x) clickable.");
      expect(container.querySelector(".katex")).toBeNull();
      expect(screen.getByRole("link", { name: "label" })).toHaveAttribute("href", "https://example.test/a-)x");
   });

   it("keeps later heading anchors on their source lines after multiline math", () => {
      render(
         <CatalogBody
            body={{ format: "markdown@1", text: "## Before\n\n\\(a +\nb\\)\n\n## After" }}
            reading={{ headings: [
               { id: "before", level: 2, text: "Before" },
               { id: "after", level: 2, text: "After" },
            ] }}
         />,
      );
      expect(screen.getByRole("heading", { name: "After" })).toHaveAttribute("id", "after");
   });

   it("degrades malformed TeX to readable source without throwing", () => {
      const { container } = renderText("Broken \\(\\definitely-not-a-command{x}\\) input.");
      expect(container.querySelector(".katex")).toBeNull();
      expect(screen.getByText(/definitely-not-a-command/)).toBeInTheDocument();
   });

   it("does not emit a trusted TeX-generated link", () => {
      const { container } = renderText("Bad \\(\\href{javascript:alert(1)}{x}\\) input.");
      expect(container.querySelector('a[href^="javascript:"]')).toBeNull();
   });

   it("renders the same math when parse sharing is switched off", () => {
      const text = "The distance is \\(\\max_i |p_i - q_i|\\) here.";
      const shared = renderText(text).container.innerHTML;
      process.env.BODY_PARSE_ONCE = "off";
      try {
         expect(renderText(text).container.innerHTML).toBe(shared);
      } finally {
         delete process.env.BODY_PARSE_ONCE;
      }
   });
});

describe("protectInlineMath", () => {
   it("is idempotent and preserves line structure", () => {
      const input = "Before \\(x_i^2\\) after.\n\n```text\n\\(literal\\)\n```";
      const once = protectInlineMath(input);
      expect(protectInlineMath(once)).toBe(once);
      expect(once.split("\n")).toHaveLength(input.split("\n").length);
   });
});
