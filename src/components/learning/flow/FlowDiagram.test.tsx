import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { FlowDiagram } from "./FlowDiagram";
import type { FlowDiagramModel } from "@/lib/flow/model";

/**
 * The interactive behaviour of the flow island (RD-1 §6b items 4-5), driven by a small synthetic model —
 * geometry itself is pinned in src/lib/flow; here the view switching, the transport invariants and the
 * keyboard operation.
 */

function makeModel(): FlowDiagramModel {
   return {
      width: 800,
      height: 200,
      rows: 1,
      unroutedEdgeIds: [],
   nodeCount: 3,
      stepCount: 2,
      boxes: [
         { nodeId: "a", label: "Client", labelLines: ["Client"], kind: "actor", x: 0, y: 60, width: 156, height: 70 },
         { nodeId: "b", label: "Service", labelLines: ["Service"], kind: "component", x: 300, y: 60, width: 156, height: 70 },
         { nodeId: "c", label: "Store", labelLines: ["Store"], kind: "data_store", x: 600, y: 60, width: 156, height: 70 },
      ],
      edges: [
         {
            edgeId: "e-ab",
            source: "a",
            target: "b",
            label: "sends requests",
            shortLabel: null,
            control: false,
            twoWay: false,
            onMainPath: true,
            points: [
               { x: 156, y: 95 },
               { x: 300, y: 95 },
            ],
            cornerRadius: 0,
         },
      ],
      steps: [
         {
            stepId: "st1",
            title: "Request arrives",
            explanation: "The client asks.",
            litNodes: ["a", "b"],
            activeEdges: ["e-ab"],
            chips: [],
            whatMoves: [{ source: "a", target: "b", label: "sends requests" }],
         },
         {
            stepId: "st2",
            title: "Write",
            explanation: "The service writes.",
            litNodes: ["b", "c"],
            activeEdges: [],
            chips: [],
            whatMoves: [],
         },
      ],
      parts: {
         a: { nodeId: "a", name: "Client", responsibility: "Asks.", neighbours: ["b"], touchingEdges: ["e-ab"], chips: [] },
         b: { nodeId: "b", name: "Service", responsibility: "Serves the API.", neighbours: ["a", "c"], touchingEdges: ["e-ab"], chips: [] },
         c: { nodeId: "c", name: "Store", responsibility: null, neighbours: ["b"], touchingEdges: [], chips: [] },
      },
      decisions: [{ decisionId: "d1", title: "Why queues", summary: "A queue absorbs bursts.", litNodes: ["b"] }],
      core: null,
   };
}

describe("FlowDiagram interaction", () => {
   it("opens on step 1 with its kicker, title and explanation", () => {
      render(<FlowDiagram model={makeModel()} />);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Request arrives" })).toBeInTheDocument();
      expect(screen.getByText("The client asks.")).toBeInTheDocument();
   });

   it("steps forward and back with Previous and Next, aria-disabled at the ends but never disabled", () => {
      render(<FlowDiagram model={makeModel()} />);
      const previous = screen.getByRole("button", { name: "Previous" });
      const next = screen.getByRole("button", { name: "Next" });
      expect(previous).toHaveAttribute("aria-disabled", "true");
      // The product invariant: aria-disabled, never disabled — a control that disables while focused drops focus.
      expect(previous).not.toBeDisabled();
      fireEvent.click(next);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      expect(next).toHaveAttribute("aria-disabled", "true");
      expect(next).not.toBeDisabled();
      // Clicking an aria-disabled control is inert.
      fireEvent.click(next);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      fireEvent.click(previous);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("opens the part view from a box with Enter, lights its connections copy, and reselecting returns to the step", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      expect(service).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("heading", { name: "Service" })).toBeInTheDocument();
      expect(screen.getByText(/Serves the API/)).toBeInTheDocument();
      expect(screen.getByText(/It connects to 2 other parts/)).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("shows the decision view from the key decisions list with the chosen summary", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      expect(screen.getByText("Key decision")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Why queues" })).toBeInTheDocument();
      expect(screen.getByText("A queue absorbs bursts.")).toBeInTheDocument();
   });

   it("toggles the all view on Show all parts with aria-pressed", () => {
      render(<FlowDiagram model={makeModel()} />);
      const toggle = screen.getByRole("button", { name: "Show all parts" });
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("changes the step on arrow keys inside the diagram block", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "ArrowRight" });
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "ArrowLeft" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("opens the full screen dialog with focus on Close and returns focus on Escape", () => {
      render(<FlowDiagram model={makeModel()} />);
      const fullScreen = screen.getByRole("button", { name: "Full screen" });
      fireEvent.click(fullScreen);
      const dialog = screen.getByRole("dialog");
      expect(dialog).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Close" })).toHaveFocus();
      fireEvent.keyDown(dialog, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(fullScreen).toHaveFocus();
   });

   it("opens on the core view for a revision-sheet arrival when the model carries one", () => {
      const model = { ...makeModel(), core: { litNodes: ["a", "b"], activeEdges: ["e-ab"] } };
      render(<FlowDiagram model={model} initialView="core" />);
      expect(screen.getByText("From your revision sheet")).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "The 2 core parts" })).toBeInTheDocument();
   });

   it("renders the what-moves row for the current step, closed by default", () => {
      const { container } = render(<FlowDiagram model={makeModel()} />);
      const details = container.querySelector("[data-flow-what-moves]");
      expect(details).not.toBeNull();
      expect(details!.hasAttribute("open")).toBe(false);
      expect(screen.getByText("What moves in this step (1)")).toBeInTheDocument();
      expect(screen.getByText("Client → Service")).toBeInTheDocument();
   });
   it("does not move the reader's focus when the island mounts", () => {
      render(<FlowDiagram model={makeModel()} />);
      expect(document.activeElement).toBe(document.body);
   });

   it("closing a part view returns to the step the learner was on, not step 1", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByRole("heading", { name: "Service" })).toBeInTheDocument();
      fireEvent.keyDown(service, { key: "Enter" });
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
   });

   it("closing Show all parts returns to the step the learner was on", () => {
      render(<FlowDiagram model={makeModel()} />);
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
      const toggle = screen.getByRole("button", { name: "Show all parts" });
      fireEvent.click(toggle);
      expect(screen.getByRole("heading", { name: "All 3 parts" })).toBeInTheDocument();
      fireEvent.click(toggle);
      expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
   });

   it("Next starts at step 1 from the all, part, decision and core views — never step 2", () => {
      render(<FlowDiagram model={makeModel()} />);
      // From all parts.
      fireEvent.click(screen.getByRole("button", { name: "Show all parts" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      // From a part.
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      // From a decision.
      fireEvent.click(screen.getByRole("button", { name: "Why queues" }));
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("ArrowRight from a part view starts at step 1", () => {
      render(<FlowDiagram model={makeModel()} />);
      const service = screen.getByRole("button", { name: "Service" });
      fireEvent.keyDown(service, { key: "Enter" });
      fireEvent.keyDown(service, { key: "ArrowRight" });
      expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
   });

   it("Play pressed on the last step starts over from step 1", () => {
      vi.useFakeTimers();
      try {
         render(<FlowDiagram model={makeModel()} />);
         fireEvent.click(screen.getByRole("button", { name: "Next" }));
         expect(screen.getByText("Step 2 of 2")).toBeInTheDocument();
         fireEvent.click(screen.getByRole("button", { name: "Play" }));
         // No dead wait: the restart happens on the press, before any timer fires.
         expect(screen.getByText("Step 1 of 2")).toBeInTheDocument();
      } finally {
         vi.useRealTimers();
      }
   });

   it("the part view reads '1 other part' in the singular", () => {
      render(<FlowDiagram model={makeModel()} />);
      const store = screen.getByRole("button", { name: "Store" });
      fireEvent.keyDown(store, { key: "Enter" });
      expect(screen.getByText(/It connects to 1 other part,/)).toBeInTheDocument();
   });

});
