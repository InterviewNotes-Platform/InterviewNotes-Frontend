import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fakeMemoryReference } from "@/lib/memory-diagrams/fake";
import type { MemoryDiagramComparison } from "@/lib/memory-diagrams/types";
import { newId } from "@/lib/practice-graph/ids";
import type { ArchGraph, ArchLayout } from "@/lib/practice-workspace/types";
import { MemoryComparison } from "./MemoryComparison";

function learnerGraph(labels: string[]): { graph: ArchGraph; layout: ArchLayout } {
   const ids = labels.map((_, index) => newId("n", 2000 + index));
   return {
      graph: {
         schema: "in.arch-graph/1",
         nodes: labels.map((label, index) => ({ id: ids[index], type: "service", subtype: null, label, explanation: "", boundary: null })),
         edges: [],
         boundaries: [],
      },
      layout: { schema: "in.arch-layout/1", nodes: Object.fromEntries(ids.map((id, index) => [id, { x: index * 180, y: 0, w: 140, h: 64 }])), edges: {}, boundaries: {} },
   };
}

function comparison(labels: string[], overrides: Partial<MemoryDiagramComparison> = {}): MemoryDiagramComparison {
   const learner = learnerGraph(labels);
   return {
      attempt: {
         id: "00000000-0000-4000-8000-000000000010",
         content_id: "problem.synthetic-memory-diagram",
         interaction_id: "shape.main",
         status: "completed",
         newer_content_available: false,
         version: 2,
         graph_hash: "a".repeat(64),
         topology_hash: "b".repeat(64),
         created_at: "2026-12-30T10:00:00.000Z",
         updated_at: "2026-12-30T11:00:00.000Z",
         completed_at: "2026-12-30T11:00:00.000Z",
         abandoned_at: null,
      },
      graph: learner.graph,
      layout: learner.layout,
      newer_content_available: false,
      reference_state: "available",
      reference_interaction: fakeMemoryReference(),
      ...overrides,
   };
}

beforeEach(() => {
   vi.stubGlobal("matchMedia", (query: string) => ({ matches: false, media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
});
afterEach(() => vi.unstubAllGlobals());

describe("memory comparison", () => {
   it("defaults to Flip, keeps the approved no-verdict explanation and never reports a score or count", () => {
      render(<MemoryComparison comparison={comparison(["Reader", "API"])} title="Synthetic memory problem" />);
      expect(screen.getByText("The one you studied is one way to draw it, not the answer. Shapes and words can differ.")).toBeInTheDocument();
      expect(screen.getByText("Automatic matching uses visible names only.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Flip" })).toHaveAttribute("aria-pressed", "true");
      expect(screen.getAllByRole("heading", { name: "Yours" }).length).toBeGreaterThan(0);
      expect(screen.queryByText(/^[0-9]+ matched|correct answer|incorrect/i)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Flip to the one you studied" }));
      expect(screen.getAllByRole("heading", { name: "The one you studied" }).length).toBeGreaterThan(0);
   });

   it("does not offer Both at once on a phone", () => {
      vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(max-width: 767px)", media: query, addEventListener: () => undefined, removeEventListener: () => undefined }));
      render(<MemoryComparison comparison={comparison(["Reader"])} title="Synthetic memory problem" />);
      expect(screen.queryByRole("button", { name: "Both at once" })).toBeNull();
      expect(screen.getByRole("button", { name: "Part by part" })).toBeInTheDocument();
   });

   it("keeps manual part-by-part matches ephemeral and out of automatic name matching", () => {
      render(<MemoryComparison comparison={comparison(["My reader"])} title="Synthetic memory problem" />);
      fireEvent.click(screen.getByRole("button", { name: "Part by part" }));
      expect(screen.getByText("No visible name in your drawing automatically matches this part. It may have another name.")).toBeInTheDocument();
      expect(screen.getByText(/not saved, exported, sent to the server or used as assessment evidence/)).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText("Match it in your drawing"), { target: { value: screen.getByLabelText("Match it in your drawing").querySelectorAll("option")[1].value } });
      expect(screen.getByText("This match only shows here.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Flip" }));
      expect(screen.queryByText("This match only shows here.")).toBeNull();
      expect(screen.getByText("Automatic matching uses visible names only.")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "My reader" })).toHaveAttribute("aria-pressed", "false");
   });


   it("preserves the picked part when moving between Part by part, Both and Flip", () => {
      render(<MemoryComparison comparison={comparison(["Reader", "API"])} title="Synthetic memory problem" />);
      fireEvent.click(screen.getByRole("button", { name: "Part by part" }));
      fireEvent.click(within(screen.getByRole("listbox", { name: "Parts in the diagram you studied" })).getByRole("option", { name: "API" }));
      fireEvent.click(screen.getByRole("button", { name: "Both at once" }));
      expect(document.getElementById("memory-compare-reference-node-api")).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "Flip" }));
      fireEvent.click(screen.getByRole("button", { name: "Flip to the one you studied" }));
      expect(document.getElementById("memory-compare-reference-node-api")).toHaveAttribute("aria-pressed", "true");
   });

   it("renders an empty finished drawing and both text alternatives without inventing parts", () => {
      render(<MemoryComparison comparison={comparison([], { newer_content_available: true })} title="Synthetic memory problem" />);
      expect(screen.getAllByText("The drawing has no parts.").length).toBeGreaterThan(0);
      expect(screen.getByText("There is a newer version of this page. Here you see the one you studied.")).toBeInTheDocument();
      expect(screen.getByText("Read both as text")).toBeInTheDocument();
      expect(screen.getByText(/Outside: Reader/)).toBeInTheDocument();
   });
});
