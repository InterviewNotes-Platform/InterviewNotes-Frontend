import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PromptBlocks } from "./PromptBlocks";

describe("PromptBlocks", () => {
   it("a list line beginning with follow-up ids shows the weighted lead-in, never the id", () => {
      render(<PromptBlocks blocks={[{ type: "markdown", text: "- After follow-up fu-3: the cache key carries the tenant" }]} />);
      const item = screen.getByRole("listitem");
      expect(item.textContent).toBe("After a follow-up: the cache key carries the tenant");
      expect(item.textContent).not.toContain("fu-3");
      expect(item.querySelector("span")?.textContent).toBe("After a follow-up:");
   });
   it("an ordinary list line is untouched", () => {
      render(<PromptBlocks blocks={[{ type: "markdown", text: "- The cache key carries the tenant" }]} />);
      expect(screen.getByRole("listitem").textContent).toBe("The cache key carries the tenant");
   });

   it("lets long unbroken plain-text tokens wrap", () => {
      const longToken = `[Guide](https://example.com/${"very-long-segment/".repeat(12)})`;
      const { container } = render(<PromptBlocks blocks={[{ type: "markdown", text: `${longToken}\n\n- ${longToken}` }]} />);
      expect(container.firstChild).toHaveClass("wrap-anywhere");
      expect(screen.getByRole("listitem")).toBeInTheDocument();
   });

   it("keeps heading and link-looking text inert plain text", () => {
      render(<PromptBlocks blocks={[{ type: "markdown", text: "### Sources\n\n[Guide](https://example.com/path)" }]} />);
      expect(screen.queryByRole("heading")).not.toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      expect(screen.getByText(/### Sources/)).toBeInTheDocument();
      expect(screen.getByText(/\[Guide\]\(https:\/\/example\.com\/path\)/)).toBeInTheDocument();
   });

   it("renders authored markdown headings and HTTPS links when enabled", () => {
      render(<PromptBlocks authored blocks={[{ type: "markdown", text: "### Sources\n\n[Guide](https://example.com/path)" }]} />);
      const heading = screen.getByRole("heading", { name: "Sources" });
      expect(heading.tagName).toBe("H4");
      const link = screen.getByRole("link", { name: "Guide" });
      expect(link).toHaveAttribute("href", "https://example.com/path");
      expect(link).toHaveAttribute("target", "_blank");
      expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
   });

   it("does not link non-HTTPS destinations or render raw HTML", () => {
      const { container } = render(
         <PromptBlocks authored blocks={[{ type: "markdown", text: "[Guide](http://example.com/path)\n\n<button>raw html</button>" }]} />,
      );
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      expect(container.querySelector("button")).toBeNull();
   });

   it("uses whole-word wrapping in authored table cells and their inline code", () => {
      render(<PromptBlocks authored blocks={[{ type: "markdown", text: "| First | Second |\n| --- | --- |\n| `codealphabet` ordinary | value |" }]} />);
      const cell = screen.getByRole("cell", { name: /codealphabet ordinary/ });
      expect(cell).toHaveClass("wrap-break-word");
      expect(cell.className).toContain("[&_code]:wrap-break-word");
      expect(screen.getByRole("columnheader", { name: "First" })).toHaveClass("wrap-break-word");
   });

   it("keeps the follow-up lead-in rule in authored markdown lists", () => {
      render(<PromptBlocks authored blocks={[{ type: "markdown", text: "- After follow-up fu-3: the cache key carries the tenant" }]} />);
      const item = screen.getByRole("listitem");
      expect(item.textContent).toBe("After a follow-up: the cache key carries the tenant");
      expect(item.textContent).not.toContain("fu-3");
   });
});
