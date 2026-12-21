import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { MisconceptionCallout } from "./MisconceptionCallout";

describe("MisconceptionCallout (FE-3L §5.2)", () => {
   it("is an aside named 'Common misunderstanding'", () => {
      render(<MisconceptionCallout tempting={<p>belief</p>} actual={<p>truth</p>} />);
      expect(screen.getByRole("note", { name: "Common misunderstanding" })).toBeInTheDocument();
   });

   it("carries both halves with their text labels, the tempting half first", () => {
      render(<MisconceptionCallout tempting={<p>belief text</p>} actual={<p>truth text</p>} />);
      const aside = screen.getByRole("note", { name: "Common misunderstanding" });
      expect(aside.textContent).toContain("It’s tempting to think");
      expect(aside.textContent).toContain("What actually happens");
      expect(aside.textContent).toContain("belief text");
      expect(aside.textContent).toContain("truth text");
      expect(aside.textContent!.indexOf("belief text")).toBeLessThan(aside.textContent!.indexOf("truth text"));
   });

   it("keeps the icons decorative: no state is carried by an icon alone", () => {
      const { container } = render(<MisconceptionCallout tempting={<p>b</p>} actual={<p>t</p>} />);
      for (const svg of container.querySelectorAll("svg")) expect(svg).toHaveAttribute("aria-hidden", "true");
   });

   it("stacks the halves below 640 px and places them side by side above", () => {
      const { container } = render(<MisconceptionCallout tempting={<p>b</p>} actual={<p>t</p>} />);
      const aside = screen.getByRole("note", { name: "Common misunderstanding" });
      expect(aside.className).toContain("grid-cols-1");
      expect(aside.className).toContain("min-[640px]:grid-cols-2");
      expect(container.innerHTML).toContain("min-[640px]:border-l");
   });

   it("draws the warning-ink left border on the raised surface", () => {
      render(<MisconceptionCallout tempting={<p>b</p>} actual={<p>t</p>} />);
      const aside = screen.getByRole("note", { name: "Common misunderstanding" });
      expect(aside.className).toContain("border-l-[var(--warning-ink)]");
      expect(aside.className).toContain("bg-[var(--raised)]");
   });
});
