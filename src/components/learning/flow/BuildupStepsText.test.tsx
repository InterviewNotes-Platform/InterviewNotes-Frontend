import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { deriveBuildup } from "@/lib/learning/buildup";
import type { Scene } from "@/components/learning/sceneTypes";
import { BuildupStepsText } from "./BuildupStepsText";

// Synthetic fixtures only (the public repository rule).
const scene: Scene = {
   lanes: [{ lane_id: "l1", label: "The system", order: 1 }],
   nodes: [
      { node_id: "user", label: "The learner", lane_id: "l1", kind: "actor", initial_state: "normal" },
      { node_id: "web", label: "Web service", lane_id: "l1", kind: "component", initial_state: "normal" },
      { node_id: "db", label: "Database", lane_id: "l1", kind: "data_store", initial_state: "normal" },
   ],
   edges: [{ edge_id: "e1", source: "user", target: "web", direction: "forward", semantics: "data" }],
};

const view = {
   scene,
   requirement_map: [
      { requirement_id: "FR-1", component_ids: ["web"], trace_note: "The first trace." },
      { requirement_id: "FR-2", component_ids: ["db"], trace_note: "The second trace." },
      { requirement_id: "NFR-1", component_ids: ["web"], trace_note: "Nothing new." },
   ],
};

describe("the build-up steps as text (RD-1 §4)", () => {
   it("renders one server row per step in the authored format, with the NFR count at the end", () => {
      const model = deriveBuildup(view, new Map([["FR-1", { title: "read your own writes", sentence: "A reader sees their own write." }]]))!;
      const { container } = render(<BuildupStepsText model={model} labels={new Map(scene.nodes.map((node) => [node.node_id, node.label]))} />);
      const items = container.querySelectorAll("ol li");
      expect(items).toHaveLength(2);
      expect(items[0].textContent).toContain("FR-1, Read your own writes.");
      expect(items[0].textContent).toContain("Adds The learner, Web service.");
      expect(items[0].textContent).toContain("Why: The first trace.");
      expect(items[1].textContent).toContain("FR-2.");
      expect(screen.getByText(/1 more target uses parts already shown/)).toBeInTheDocument();
   });

   it("is plain server HTML: an ordered list with no buttons, scripts or interactive elements", () => {
      const model = deriveBuildup(view, new Map())!;
      const { container } = render(<BuildupStepsText model={model} labels={new Map()} />);
      expect(container.querySelector("ol")).toHaveAttribute("role", "list");
      expect(container.querySelector("ol li")).toHaveAttribute("role", "listitem");
      expect(container.querySelectorAll("button, input, a, details")).toHaveLength(0);
   });
});
