import { render, screen, fireEvent } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ArchitectureCard } from "./ArchitectureCard";
import { architectureView } from "./architectureView";
import { SYNTHETIC_SCENE } from "./learning.test";

export const SERVED_R3 = {
   schema: "educational-interaction@1",
   kind: "architecture_flow",
   kind_version: 1,
   title: "Synthetic architecture",
   summary: "Synthetic summary for tests only.",
   capabilities: { static_diagram: true, requirement_highlighting: false, walkthrough: true, what_if: true, decision_pins: true, component_inspector: true, comparisons: true, keep_in_view: false, depth_notes: false },
   scene: SYNTHETIC_SCENE,
   scenarios: [
      {
         scenario_id: "normal",
         kind: "normal_flow",
         title: "Normal path",
         purpose: "Synthetic.",
         steps: [{ step_id: "n1", title: "Admitted", explanation: "Synthetic.", active_node_ids: ["alpha", "beta"], active_edge_ids: ["alpha-beta"], focus_node_ids: ["beta"] }],
      },
      {
         scenario_id: "drill",
         kind: "failure_drill",
         title: "Gamma store is unavailable",
         purpose: "Synthetic.",
         failure_or_recovery: "The synthetic drill makes gamma unavailable.",
         steps: [{ step_id: "d1", title: "Unavailable", explanation: "Synthetic.", active_node_ids: ["gamma"], active_edge_ids: ["beta-gamma"], node_states: { gamma: "unavailable" }, focus_node_ids: ["gamma"] }],
      },
   ],
   text_equivalent: [
      { scenario_id: "normal", step_id: "n1", title: "Admitted", body: "Synthetic." },
      { scenario_id: "drill", step_id: "d1", title: "Unavailable", body: "Synthetic." },
   ],
   parameters: [
      {
         parameter_id: "traffic",
         label: "Traffic class",
         description: "Synthetic volume.",
         default_stop_id: "normal",
         badge_node_ids: ["beta"],
         stops: [
            { stop_id: "small", label: "Small" },
            { stop_id: "normal", label: "Normal" },
            { stop_id: "large", label: "Large" },
         ],
      },
   ],
   parameter_outcomes: [
      { combination: { traffic: "small" }, outcome: "Pressure falls.", deltas: [{ label: "Queue depth", direction: "decreases", magnitude: "small" }] },
      { combination: { traffic: "normal" }, outcome: "Baseline.", deltas: [{ label: "Queue depth", direction: "stays_flat" }] },
      { combination: { traffic: "large" }, outcome: "Pressure rises.", deltas: [{ label: "Queue depth", direction: "increases", magnitude: "large" }] },
   ],
   component_inspector: [
      { node_id: "beta", responsibility: "Admits only synthetic work the store can keep.", interfaces: ["Receives synthetic requests."], failure_modes: ["Synthetic over-admission."], linked_decision_ids: ["dec-admission"] },
   ],
   decisions: [{ decision_id: "dec-admission", title: "Synthetic admission control", component_ids: ["beta"], section_key: "high_level_design" }],
   comparisons: [{ comparison_id: "cmp", decision_id: "dec-admission", chosen: "Admit feasible work.", alternative: "Queue everything.", serves: "Protects latency.", costs: "Some declined.", better_when: "Completion mandatory." }],
};

describe("R3 narrowing", () => {
   it("keeps well-formed parameters, outcomes, inspector rows, decisions and comparisons", () => {
      const view = architectureView(SERVED_R3);
      expect(view?.parameters).toHaveLength(1);
      expect(view?.parameter_outcomes).toHaveLength(3);
      expect(view?.component_inspector).toHaveLength(1);
      expect(view?.decisions).toHaveLength(1);
      expect(view?.comparisons).toHaveLength(1);
   });

   it("drops a parameter whose default stop does not exist", () => {
      const bad = JSON.parse(JSON.stringify(SERVED_R3));
      bad.parameters[0].default_stop_id = "ghost";
      expect(architectureView(bad)?.parameters).toBeUndefined();
   });

   it("drops inspector rows for nodes the scene does not have", () => {
      const bad = JSON.parse(JSON.stringify(SERVED_R3));
      bad.component_inspector[0].node_id = "ghost";
      expect(architectureView(bad)?.component_inspector).toBeUndefined();
   });
});

describe("R3 card interactions", () => {
   it("scenario picker labels failure drills as what-if and resets playback on switch", () => {
      const view = architectureView(SERVED_R3);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 1")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "What if: Gamma store is unavailable" }));
      // Playback reset: no step is active in the new scenario until the learner steps.
      expect(screen.queryByText("Step 1 of 1")).toBeNull();
      expect(screen.getByText("The synthetic drill makes gamma unavailable.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      // The step title and the node-state label are both present as text.
      expect(screen.getAllByText("Unavailable").length).toBeGreaterThan(0);
      expect(screen.getByText("Step 1 of 1")).toBeTruthy();
   });

   it("the what-if tab looks outcomes up from the table, never computing them", () => {
      const view = architectureView(SERVED_R3);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("tab", { name: "What-if" }));
      expect(screen.getByText("Baseline.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Large" }));
      expect(screen.getByText("Pressure rises.")).toBeTruthy();
      expect(screen.getByText(/increases \(large\)/)).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Small" }));
      expect(screen.getByText("Pressure falls.")).toBeTruthy();
   });

   it("the decisions tab renders chosen beside the alternative with serves/costs/better-when", () => {
      const view = architectureView(SERVED_R3);
      render(<ArchitectureCard view={view!} />);
      fireEvent.click(screen.getByRole("tab", { name: "Decisions" }));
      expect(screen.getByText("Admit feasible work.")).toBeTruthy();
      expect(screen.getByText("Queue everything.")).toBeTruthy();
      expect(screen.getByText(/Protects latency/)).toBeTruthy();
   });

   it("selecting an inspector-covered node shows exactly its authored row and closes non-destructively", () => {
      const view = architectureView(SERVED_R3);
      render(<ArchitectureCard view={view!} />);
      const node = screen.getByRole("button", { name: /Beta admission/ });
      fireEvent.click(node);
      expect(screen.getByText("Admits only synthetic work the store can keep.")).toBeTruthy();
      expect(screen.getByText("Synthetic over-admission.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: "Close" }));
      expect(screen.queryByText("Admits only synthetic work the store can keep.")).toBeNull();
   });

   it("renders no tab chrome when only the walkthrough capability has data", () => {
      const view = architectureView(SERVED_R3);
      view!.capabilities.what_if = false;
      view!.capabilities.decision_pins = false;
      view!.capabilities.comparisons = false;
      render(<ArchitectureCard view={view!} />);
      expect(screen.queryByRole("tablist")).toBeNull();
   });
});
