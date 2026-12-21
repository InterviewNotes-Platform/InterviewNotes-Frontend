import { render, screen, fireEvent, act } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ArchitectureCard } from "./ArchitectureCard";
import { architectureView } from "./architectureView";
import { SERVED_R3 } from "./explorer.test";

function renderCard() {
   const view = architectureView(SERVED_R3)!;
   return render(<ArchitectureCard view={view} />);
}

describe("review fixes on the R3 head", () => {
   it("closing the inspector returns focus to the component that opened it", () => {
      renderCard();
      const node = screen.getByRole("button", { name: /beta admission/i });
      fireEvent.click(node);
      const close = screen.getByRole("button", { name: /close/i });
      fireEvent.click(close);
      expect(document.activeElement).toBe(node);
   });

   it("playback pauses when the walkthrough tab is hidden", () => {
      vi.useFakeTimers();
      try {
         renderCard();
         fireEvent.click(screen.getByRole("button", { name: "Play" }));
         act(() => { vi.advanceTimersByTime(100); });
         fireEvent.click(screen.getByRole("tab", { name: "What-if" }));
         const positionBefore = screen.queryByText(/step \d+ of \d+/i)?.textContent;
         act(() => { vi.advanceTimersByTime(10000); });
         fireEvent.click(screen.getByRole("tab", { name: "Walkthrough" }));
         const positionAfter = screen.queryByText(/step \d+ of \d+/i)?.textContent;
         expect(positionAfter).toBe(positionBefore);
      } finally {
         vi.useRealTimers();
      }
   });

   it("arrow keys move between tabs, with roving tabindex and aria-controls linkage", () => {
      renderCard();
      const walkthrough = screen.getByRole("tab", { name: "Walkthrough" });
      const whatIf = screen.getByRole("tab", { name: "What-if" });
      expect(walkthrough).toHaveAttribute("tabindex", "0");
      expect(whatIf).toHaveAttribute("tabindex", "-1");
      fireEvent.keyDown(walkthrough.closest("[role=tablist]")!, { key: "ArrowRight" });
      expect(screen.getByRole("tab", { name: "What-if" })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tab", { name: "What-if" })).toHaveAttribute("tabindex", "0");
      expect(document.activeElement).toBe(screen.getByRole("tab", { name: "What-if" }));
      // tab-to-panel linkage
      const tab = screen.getByRole("tab", { name: "What-if" });
      const panelId = tab.getAttribute("aria-controls")!;
      expect(document.getElementById(panelId)).not.toBeNull();
      expect(document.getElementById(panelId)).toHaveAttribute("role", "tabpanel");
      fireEvent.keyDown(tab.closest("[role=tablist]")!, { key: "ArrowLeft" });
      expect(screen.getByRole("tab", { name: "Walkthrough" })).toHaveAttribute("aria-selected", "true");
   });

   it("reselecting the running scenario never resets playback", () => {
      renderCard();
      fireEvent.click(screen.getByRole("button", { name: "Next" }));
      // the position appears both in the transport counter and in the live caption — assert presence, not uniqueness
      expect(screen.getAllByText(/step 1 of 1/i).length).toBeGreaterThan(0);
      // the normal-path scenario is the selected one; activating it again must not restart
      fireEvent.click(screen.getByRole("button", { name: "Normal path" }));
      expect(screen.getAllByText(/step 1 of 1/i).length).toBeGreaterThan(0);
   });
});
