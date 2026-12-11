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
