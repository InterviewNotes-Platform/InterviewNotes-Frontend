import { render, screen, fireEvent, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArchitectureCard } from "./ArchitectureCard";
import { architectureView } from "./architectureView";
import { SERVED_R3 } from "./explorer.test";
import { ARCHITECTURE_CARD_ID } from "./sceneTypes";

const PFX = ARCHITECTURE_CARD_ID;

/** R4 canvas annotations: decision pins and parameter badges are drawn on the canvas (approved FE-3R §5). */
describe("decision pins and parameter badges on the canvas", () => {
   const view = architectureView(SERVED_R3);

   it("pins the 1-based decision number on every component the decision governs", () => {
      render(<ArchitectureCard view={view!} />);
      // The fixture decision governs "beta"; its pin is numbered 1 as the first decision in array order.
      const beta = document.getElementById(`${PFX}-node-beta`)!;
      expect(beta.querySelector("[data-decision-pin]")?.textContent).toBe("1");
      expect(within(beta).getByText(/Decision 1 governs this component/)).toBeInTheDocument();
   });

   it("never pins a component the decision does not govern", () => {
      render(<ArchitectureCard view={view!} />);
      for (const node of view!.scene!.nodes.filter((candidate) => candidate.node_id !== "beta")) {
         expect(document.getElementById(`${PFX}-node-${node.node_id}`)!.querySelector("[data-decision-pin]")).toBeNull();
      }
   });

   it("draws the parameter's current stop as an authored badge on its badge nodes", () => {
      render(<ArchitectureCard view={view!} />);
      const beta = document.getElementById(`${PFX}-node-beta`)!;
      // The fixture parameter badges "beta" and its default stop is the authored default label.
      expect(beta.querySelector("[data-parameter-badge]")).not.toBeNull();
   });

   it("pins and badges carry at-least-11px type classes and the larger pin circle", () => {
      render(<ArchitectureCard view={view!} />);
      const beta = document.getElementById(`${PFX}-node-beta`)!;
      // Design follow-up: text-[0.65rem] (10.4px) sat under the 11px floor — both are text-xs now,
      // and the pin circle grows h-5 to h-6 to fit it.
      const pin = beta.querySelector("[data-decision-pin]")!;
      expect(pin.className).toContain("text-xs");
      expect(pin.className).not.toContain("text-[0.65rem]");
      expect(pin.className).toContain("h-6");
      const badge = beta.querySelector("[data-parameter-badge]")!;
      expect(badge.className).toContain("text-xs");
      expect(badge.className).not.toContain("text-[0.65rem]");
   });

   it("updates the badge text when the learner picks a different stop", () => {
      render(<ArchitectureCard view={view!} />);
      const before = document.getElementById(`${PFX}-node-beta`)!.querySelector("[data-parameter-badge]")!.textContent;
      fireEvent.click(screen.getByRole("tab", { name: "What-if" }));
      const parameter = view!.parameters![0];
      const other = parameter.stops.find((stop) => stop.stop_id !== parameter.default_stop_id)!;
      fireEvent.click(screen.getByRole("button", { name: other.label }));
      const after = document.getElementById(`${PFX}-node-beta`)!.querySelector("[data-parameter-badge]")!.textContent;
      expect(after).not.toBe(before);
      expect(after).toContain(other.label);
   });
});
