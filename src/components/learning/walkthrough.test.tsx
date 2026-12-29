import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ArchitectureCard } from "./ArchitectureCard";
import { ArchitectureCanvas } from "./ArchitectureCanvas";
import { architectureView } from "./architectureView";
import { SYNTHETIC_SCENE } from "./learning.test";

const SERVED_WALKTHROUGH = {
   schema: "educational-interaction@1",
   kind: "architecture_flow",
   kind_version: 1,
   title: "Synthetic architecture",
   summary: "Synthetic summary for tests only.",
   capabilities: { static_diagram: true, requirement_highlighting: false, walkthrough: true, what_if: false, decision_pins: false, component_inspector: false, comparisons: false, keep_in_view: false, depth_notes: false },
   scene: SYNTHETIC_SCENE,
   scenarios: [
      {
         scenario_id: "synthetic-normal-flow",
         kind: "normal_flow",
         title: "Synthetic request path",
         purpose: "Show synthetic admission and storage.",
         steps: [
            { step_id: "s1", title: "Admitted", explanation: "Synthetic admission explanation.", active_node_ids: ["alpha", "beta"], active_edge_ids: ["alpha-beta"], node_states: { beta: "taking_traffic" }, focus_node_ids: ["beta"] },
            { step_id: "s2", title: "Stored", explanation: "Synthetic storage explanation.", active_node_ids: ["beta", "gamma"], active_edge_ids: ["beta-gamma"], focus_node_ids: ["gamma"] },
         ],
      },
   ],
   text_equivalent: [
      { scenario_id: "synthetic-normal-flow", step_id: "s1", title: "Admitted", body: "Synthetic admission explanation." },
      { scenario_id: "synthetic-normal-flow", step_id: "s2", title: "Stored", body: "Synthetic storage explanation." },
   ],
};

describe("walkthrough narrowing", () => {
   it("keeps well-formed scenarios and the text equivalent", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      expect(view?.scenarios).toHaveLength(1);
      expect(view?.scenarios?.[0].steps).toHaveLength(2);
      expect(view?.text_equivalent).toHaveLength(2);
   });

   it("drops a scenario whose step names no active node rather than render a partial lie", () => {
      const bad = JSON.parse(JSON.stringify(SERVED_WALKTHROUGH));
      bad.scenarios[0].steps[0].active_node_ids = [];
      const view = architectureView(bad);
      expect(view?.scenarios).toBeUndefined();
   });

   it("drops references to nodes the scene does not have", () => {
      const bad = JSON.parse(JSON.stringify(SERVED_WALKTHROUGH));
      bad.scenarios[0].steps[0].active_node_ids = ["alpha", "beta", "ghost"];
      const view = architectureView(bad);
      expect(view?.scenarios?.[0].steps[0].active_node_ids).toEqual(["alpha", "beta"]);
   });
});

describe("canvas dimming with both overlays", () => {
   it("a step participant is never dimmed, even when a highlight lights other components", () => {
      // The storage step activates beta and gamma while the requirement highlight lights only alpha:
      // dimming beta or gamma — the step's own participants — would invert the playback's meaning.
      const { container } = render(
         <ArchitectureCanvas scene={SYNTHETIC_SCENE} highlight={{ nodeIds: ["alpha"] }} activeNodeIds={["beta", "gamma"]} activeEdgeIds={["beta-gamma"]} nodeStates={null} ariaLabel="synthetic scene" />,
      );
      // The design review forbids opacity dimming on nodes: a participant reads full-strength and nothing ever
      // carries an opacity class; de-emphasis is muted text on the plain border instead.
      const tone = (label: string) => screen.getByText(label).closest("div.rounded-md")!.className;
      const label = (name: string) => screen.getByText(name).className;
      expect(tone("Beta admission")).not.toMatch(/opacity-/);
      expect(label("Beta admission")).toContain("text-foreground");
      expect(label("Gamma store")).toContain("text-foreground");
      // The lit component stays lit (the highlight control's report remains true).
      expect(label("Alpha client")).toContain("text-foreground");
      void container;
   });

   it("without a step active, a highlight still de-emphasizes non-lit components without opacity", () => {
      render(<ArchitectureCanvas scene={SYNTHETIC_SCENE} highlight={{ nodeIds: ["alpha"] }} ariaLabel="synthetic scene" />);
      expect(screen.getByText("Beta admission").closest("div.rounded-md")!.className).not.toMatch(/opacity-/);
      expect(screen.getByText("Beta admission").className).toContain("text-muted-foreground");
      expect(screen.getByText("Alpha client").className).toContain("text-foreground");
   });
});

describe("FlowTransport in the architecture card", () => {
   it("steps forward and back with the step counter, states labelled in text", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      render(<ArchitectureCard view={view!} />);
      expect(screen.queryByText("Admitted")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeTruthy();
      expect(screen.getAllByText("Admitted").length).toBeGreaterThan(0);
      expect(screen.getByText("Taking traffic")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeTruthy();
      // aria-disabled, never disabled: a control that disables while focused drops keyboard focus.
      expect(screen.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(screen.getByRole("button", { name: "Restart" }));
      expect(screen.queryByText("Step 1 of 2")).toBeNull();
   });

   it("pausing at the final step keeps the position; only a fresh Play replays from the opening", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Play" }));
      // Play at the final step replays from the opening diagram.
      expect(screen.getByText("2 steps")).toBeTruthy();
   });

   it("the live caption names the cumulative state, since the canvas image hides its own labels", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      const { container } = render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      const caption = container.querySelector("[aria-live=polite]")!;
      expect(caption.textContent).toContain("Taking traffic");
   });

   it("play advances on the cadence and stops at the end", () => {
      vi.useFakeTimers();
      try {
         const view = architectureView(SERVED_WALKTHROUGH);
         render(<ArchitectureCard view={view!} />);
         fireEvent.click(screen.getByRole("button", { name: "Play" }));
         act(() => { vi.advanceTimersByTime(3300); });
         expect(screen.getByText("Step 1 of 2")).toBeTruthy();
         act(() => { vi.advanceTimersByTime(3300); });
         expect(screen.getByText("Step 2 of 2")).toBeTruthy();
         act(() => { vi.advanceTimersByTime(7000); });
         // Stopped at the end: still the last step, and the control reads Play again.
         expect(screen.getByText("Step 2 of 2")).toBeTruthy();
         expect(screen.getByRole("button", { name: "Play" })).toBeTruthy();
      } finally {
         vi.useRealTimers();
      }
   });

   it("show steps as text lists one row per step in order", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("button", { name: "Show steps as text" }));
      const items = document.querySelectorAll("[data-flow-transport] ol li");
      expect(items).toHaveLength(2);
      expect(items[0].textContent).toContain("Admitted");
      expect(items[1].textContent).toContain("Stored");
   });


   it("node states are cumulative within a scenario and reset on restart", () => {
      const served = JSON.parse(JSON.stringify(SERVED_WALKTHROUGH));
      // Step 2 overloads gamma without mentioning beta: beta keeps its step-1 state.
      served.scenarios[0].steps[1].node_states = { gamma: "overloaded" };
      const view = architectureView(served);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Taking traffic")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      // Cumulative: beta is still taking traffic and gamma is now overloaded.
      expect(screen.getByText("Taking traffic")).toBeTruthy();
      expect(screen.getByText("Overloaded")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Restart" }));
      expect(screen.queryByText("Taking traffic")).toBeNull();
      expect(screen.queryByText("Overloaded")).toBeNull();
   });

   it("no transport renders when the capability is not served, even if scenario data is present", () => {
      const view = architectureView(SERVED_WALKTHROUGH);
      view!.capabilities.walkthrough = false;
      render(<ArchitectureCard view={view!} />);
      expect(screen.queryByRole("group", { name: "Walkthrough transport" })).toBeNull();
   });
});
