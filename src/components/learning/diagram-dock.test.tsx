import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ArchitectureCard } from "./ArchitectureCard";
import { InteractionProvider } from "./InteractionProvider";
import { architectureView } from "./architectureView";
import { SERVED_R3 } from "./explorer.test";
import type { ArchitectureInteractionView } from "./sceneTypes";

function withKeepInView(view: ArchitectureInteractionView): ArchitectureInteractionView {
   return { ...view, capabilities: { ...view.capabilities, keep_in_view: true } };
}

function CardHarness({ view }: { view: ArchitectureInteractionView }) {
   return (
      <InteractionProvider view={view}>
         <Consumer />
      </InteractionProvider>
   );
}
import { useInteraction } from "./interactionContext";
import { ARCHITECTURE_CARD_ID } from "./sceneTypes";

const PFX = ARCHITECTURE_CARD_ID;
function Consumer() {
   const interaction = useInteraction();
   return interaction ? <ArchitectureCard view={interaction.view} /> : null;
}

describe("Keep diagram in view dock (approved FE-3R §7.4)", () => {
   const view = withKeepInView(architectureView(SERVED_R3)!);

   it("offers the toggle only with the capability, off by default", () => {
      render(<CardHarness view={view} />);
      expect(screen.getByRole("button", { name: "Keep diagram in view" })).toHaveAttribute("aria-pressed", "false");
      expect(document.querySelector("[data-diagram-dock]")).toBeNull();
   });

   it("the dock is opaque and caps the diagram area on phones", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      const dock = document.querySelector("[data-diagram-dock]")!;
      // Design follow-up: the translucent bg-card/95 let content bleed through — the dock is opaque now.
      expect(dock.className).toContain("bg-card");
      expect(dock.className).not.toContain("bg-card/95");
      // Below sm the diagram area caps at 22vh so the dock stays within a quarter of the phone viewport.
      const area = dock.querySelector(".overflow-auto")!;
      expect(area.className).toContain("max-h-[22vh]");
      expect(area.className).toContain("sm:max-h-64");
      // The phone cap only reaches 25% of the viewport when the dock total is capped and the diagram area absorbs it.
      expect(dock.className).toContain("max-h-[max(25vh,11rem)]");
      expect(dock.className).toContain("sm:max-h-none");
      expect(area.className).toContain("min-h-16");
   });

   it("docks a non-interactive copy when toggled on", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      const dock = document.querySelector("[data-diagram-dock]")!;
      expect(dock).not.toBeNull();
      // Non-interactive: no node buttons inside the dock.
      expect(within(dock as HTMLElement).queryAllByRole("button", { name: /./ }).filter((el) => el.id.includes("-node-"))).toHaveLength(0);
   });

   it("lights and names the component the reader last pointed at", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      // Point at a component by opening its inspector.
      fireEvent.click(document.getElementById(`${PFX}-node-beta`)!);
      const dock = document.querySelector("[data-diagram-dock]")!;
      expect(dock.textContent).toContain("Beta");
   });

   it("keyboard users point at a decision by tabbing to its card", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      fireEvent.click(screen.getByRole("tab", { name: "Decisions" }));
      const card = screen.getByText("Synthetic admission control").closest("[tabindex]")!;
      fireEvent.focus(card);
      const dock = document.querySelector("[data-diagram-dock]")!;
      expect(dock.textContent).toContain("Decision 1: Synthetic admission control");
   });

   it("a decision without a comparison gets no dangling pin", () => {
      const orphaned = {
         ...SERVED_R3,
         decisions: [...SERVED_R3.decisions, { decision_id: "dec-orphan", title: "No comparison exists", component_ids: ["gamma"], section_key: "high_level_design" }],
      };
      const orphanView = architectureView(orphaned);
      render(<ArchitectureCard view={orphanView!} />);
      // The orphan governs gamma but renders no card, so no pin may dangle there — and the first
      // decision keeps number 1 because numbering follows the rendered list.
      expect(document.getElementById(`${PFX}-node-gamma`)!.querySelector("[data-decision-pin]")).toBeNull();
      expect(document.getElementById(`${PFX}-node-beta`)!.querySelector("[data-decision-pin]")?.textContent).toBe("1");
   });

   it("the Hide control removes the dock", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      fireEvent.click(screen.getByRole("button", { name: "Hide" }));
      expect(document.querySelector("[data-diagram-dock]")).toBeNull();
   });

   it("no toggle renders without the keep_in_view capability", () => {
      render(<CardHarness view={architectureView(SERVED_R3)!} />);
      expect(screen.queryByRole("button", { name: "Keep diagram in view" })).toBeNull();
   });
});
