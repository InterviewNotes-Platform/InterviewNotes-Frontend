import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { architectureView } from "@/components/learning/architectureView";
import { fakeMemoryReference } from "@/lib/memory-diagrams/fake";
import { MemoryStudy } from "./MemoryStudy";

function view() {
   const narrowed = architectureView(fakeMemoryReference());
   if (!narrowed) throw new Error("fixture did not narrow");
   return narrowed;
}

describe("pinned reference study", () => {
   it("steps through the pinned payload and hides it only through the explicit action", () => {
      const hide = vi.fn();
      render(<MemoryStudy view={view()} onHide={hide} />);
      expect(screen.getByText(/Step 1 of 2: The reader asks/)).toBeInTheDocument();
      expect(screen.getAllByText("The request reaches the API.").length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: /Next/ }));
      expect(screen.getByText(/Step 2 of 2: The API writes/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Hide it and draw" }));
      expect(hide).toHaveBeenCalledTimes(1);
   });

   it("covers names without shipping them in the visible canvas, hides descriptions, and reveals only tapped parts", () => {
      const { container } = render(<MemoryStudy view={view()} onHide={() => undefined} />);
      expect(screen.getByText("Reader")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Cover names/ }));
      expect(screen.queryByText("Reader")).toBeNull();
      const canvasLabel = container.querySelector('[role="group"][aria-label^="Synthetic request path:"]')?.getAttribute("aria-label") ?? "";
      expect(canvasLabel).not.toContain("Reader");
      expect(canvasLabel).toContain("Name covered");
      expect(screen.getAllByText("Name covered").length).toBeGreaterThan(0);
      expect(screen.getByText("The step description is hidden while names are covered.")).toBeInTheDocument();
      expect(screen.queryByText("The request reaches the API.")).toBeNull();
      fireEvent.click(screen.getAllByText("Name covered")[0]);
      expect(screen.getByText("Reader")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Show names/ }));
      expect(screen.getByText("API")).toBeInTheDocument();
   });

   it("covers authored state text that would give a part name away", () => {
      const payload = fakeMemoryReference();
      const scenarios = payload.scenarios as { steps: Record<string, unknown>[] }[];
      scenarios[0].steps[0].state_labels = { api: "API is busy" };
      const narrowed = architectureView(payload);
      if (!narrowed) throw new Error("fixture did not narrow");
      render(<MemoryStudy view={narrowed} onHide={() => undefined} />);
      expect(screen.getByText("API is busy")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: /Cover names/ }));
      expect(screen.queryByText("API is busy")).toBeNull();
      expect(screen.getByText("name covered is busy")).toBeInTheDocument();
   });

   it("offers the complete text alternative", () => {
      render(<MemoryStudy view={view()} onHide={() => undefined} />);
      expect(screen.getByText("Read the diagram as text")).toBeInTheDocument();
      expect(screen.getByText(/Outside: Reader/)).toBeInTheDocument();
      expect(screen.getAllByText(/The request reaches the API/).length).toBeGreaterThan(0);
   });
});
