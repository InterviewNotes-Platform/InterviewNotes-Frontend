import { render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { LearnSwitch } from "./LearnSwitch";

const switchNav = () => screen.getByRole("navigation", { name: "Learn" });

describe("LearnSwitch", () => {
   it("carries the two real links of at least 44 px, the current one marked, weighted 650 and underlined (design check 2026-12-27)", () => {
      render(<LearnSwitch current="tracks" />);
      const tracks = within(switchNav()).getByRole("link", { name: "Tracks" });
      const knowledge = within(switchNav()).getByRole("link", { name: "Knowledge" });
      expect(tracks).toHaveAttribute("href", "/tracks");
      expect(knowledge).toHaveAttribute("href", "/knowledge");
      expect(tracks).toHaveAttribute("aria-current", "page");
      expect(knowledge).not.toHaveAttribute("aria-current");
      for (const link of [tracks, knowledge]) expect(link.className).toContain("min-h-11");
      expect(tracks.className).toContain("font-[650]");
      expect(tracks.className).toContain("decoration-2");
      expect(knowledge.className).not.toContain("underline");
   });

   it("marks Knowledge on the Knowledge page", () => {
      render(<LearnSwitch current="knowledge" />);
      expect(within(switchNav()).getByRole("link", { name: "Knowledge" })).toHaveAttribute("aria-current", "page");
      expect(within(switchNav()).getByRole("link", { name: "Tracks" })).not.toHaveAttribute("aria-current");
   });

   it("carries no caption: both pages already carry a heading and a description there (design check 2026-12-27, final list)", () => {
      for (const current of ["tracks", "knowledge"] as const) {
         const { unmount, container } = render(<LearnSwitch current={current} />);
         expect(container.querySelectorAll("p")).toHaveLength(0);
         unmount();
      }
   });
});
