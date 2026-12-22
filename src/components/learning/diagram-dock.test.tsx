import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useState } from "react";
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

   it("docks a non-interactive copy when toggled on", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      const dock = document.querySelector("[data-diagram-dock]")!;
      expect(dock).not.toBeNull();
      // Non-interactive: no node buttons inside the dock.
      expect(within(dock as HTMLElement).queryAllByRole("button", { name: /./ }).filter((el) => el.id.startsWith("arch-node-"))).toHaveLength(0);
   });

   it("lights and names the component the reader last pointed at", () => {
      render(<CardHarness view={view} />);
      fireEvent.click(screen.getByRole("button", { name: "Keep diagram in view" }));
      // Point at a component by opening its inspector.
      fireEvent.click(document.getElementById("arch-node-beta")!);
      const dock = document.querySelector("[data-diagram-dock]")!;
      expect(dock.textContent).toContain("Beta");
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
