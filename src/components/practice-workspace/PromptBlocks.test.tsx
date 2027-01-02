import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { PromptBlocks } from "./PromptBlocks";

describe("PromptBlocks, the follow-up display rule (owner decision 2026-12-27)", () => {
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
      expect(container.firstChild).toHaveClass("wrap-break-word");
      expect(screen.getByRole("listitem")).toBeInTheDocument();
   });

   it("keeps heading and link-looking text inert plain text", () => {
      render(<PromptBlocks blocks={[{ type: "markdown", text: "### Sources\n\n[Guide](https://example.com/path)" }]} />);
      expect(screen.queryByRole("heading")).not.toBeInTheDocument();
      expect(screen.queryByRole("link")).not.toBeInTheDocument();
      expect(screen.getByText(/### Sources/)).toBeInTheDocument();
      expect(screen.getByText(/\[Guide\]\(https:\/\/example\.com\/path\)/)).toBeInTheDocument();
   });
});
