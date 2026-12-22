import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { SERVED_R3 } from "./explorer.test";
import type { Scene } from "./sceneTypes";

const scene = SERVED_R3.scene as Scene;
const someNode = scene.nodes[0].node_id;
const otherNode = scene.nodes[1].node_id;

function renderCanvas(props: Partial<Parameters<typeof ArchitectureCanvas>[0]> = {}) {
   return render(<ArchitectureCanvas scene={scene} ariaLabel="test scene" onSelectNode={() => {}} {...props} />);
}

describe("node-state styling corrections per the design review", () => {
   it("a node outside the current step never carries an opacity class; it reads muted on the plain border", () => {
      renderCanvas({ activeNodeIds: [otherNode] });
      const node = screen.getByRole("button", { name: new RegExp(scene.nodes[0].label, "i") });
      expect(node.className).not.toMatch(/opacity-/);
      // The plain border only: no state border (the hover affordance is not a state).
      expect(node.className).not.toMatch(/border-destructive|(?<!hover:)border-foreground\//);
      const label = node.querySelector("span");
      expect(label?.className).toContain("text-muted-foreground");
      expect(label?.className).not.toContain("text-foreground");
   });

   it("a step participant keeps full-strength text and its state border", () => {
      renderCanvas({ activeNodeIds: [someNode], nodeStates: { [someNode]: "taking_traffic" } });
      const node = screen.getByRole("button", { name: new RegExp(scene.nodes[0].label, "i") });
      const label = node.querySelector("span");
      expect(label?.className).toContain("text-foreground");
      // Lookbehind: the hover affordance must not satisfy this — the state border itself is what is asserted.
      expect(node.className).toMatch(/(?<!hover:)border-foreground\/40/);
      // The token set has no track-blue/track-amber colour: those class names must never come back.
      expect(node.className).not.toMatch(/border-track-blue|border-track-amber/);
   });

   it("the unavailable state carries no opacity in any emphasis state", () => {
      renderCanvas({ nodeStates: { [someNode]: "unavailable" } });
      const node = screen.getByRole("button", { name: new RegExp(scene.nodes[0].label, "i") });
      expect(node.className).toContain("border-destructive");
      expect(node.className).not.toMatch(/opacity-/);
   });

   it("a requirement-highlight non-match likewise never dims with opacity", () => {
      renderCanvas({ highlight: { nodeIds: [otherNode] } });
      const node = screen.getByRole("button", { name: new RegExp(scene.nodes[0].label, "i") });
      expect(node.className).not.toMatch(/opacity-/);
      expect(node.querySelector("span")?.className).toContain("text-muted-foreground");
   });

   it("no node in the canvas ever carries an opacity class under playback", () => {
      renderCanvas({ activeNodeIds: [someNode], nodeStates: { [someNode]: "taking_traffic", [otherNode]: "unavailable" } });
      for (const n of scene.nodes) {
         const node = screen.getByRole("button", { name: new RegExp(n.label, "i") });
         expect(node.className).not.toMatch(/opacity-/);
      }
   });
});
