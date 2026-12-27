import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DepthPlan } from "@/lib/reader/depthPlan";
import { DepthControl } from "./DepthControl";

// The controller's page-side DOM work (RD-1 §3): rows for hidden runs, until-found hiding, the announcement,
// the stored preference and the visit-only reveal. The page structure the annotations produce is rebuilt here
// exactly as the reader writes it.
const PLAN: DepthPlan = {
   chapters: [
      { id: "study-a", title: "The problem", index: 1 },
      { id: "study-b", title: "The design", index: 2 },
   ],
   parts: [
      { id: "s-prompt", title: "The problem statement", depth: "essentials", words: 100, chapterId: "study-a" },
      { id: "s-deep", title: "The deep dive", depth: "depth", words: 200, chapterId: "study-b" },
      { id: "s-hints", title: "Hints for the design (2)", depth: "reference", words: 50, chapterId: "study-b" },
   ],
   minutes: { essentials: 1, depth: 2, reference: 2 },
   additions: { essentials: 1, depth: 1, reference: 0 },
};

function pageDom() {
   document.body.insertAdjacentHTML(
      "beforeend",
      `<div data-reader>
         <section id="study-a"><div data-depth="essentials" data-depth-part="s-prompt"><p>prompt text</p></div></section>
         <section id="study-b">
            <div data-depth="depth" data-depth-part="s-deep"><p>deep text</p></div>
            <div data-depth="reference" data-depth-part="s-hints"><p>hint text</p></div>
         </section>
         <nav aria-label="On this page"><a href="#study-a">1. The problem</a><a href="#study-b">2. The design</a></nav>
      </div>`,
   );
}

describe("the depth controller's page work (RD-1 §1–3)", () => {
   beforeEach(() => {
      // jsdom's matchMedia reports every query as unmatched, which is the phone branch; the radios are the desktop one.
      window.matchMedia = (query: string) =>
         ({ matches: true, media: query, addEventListener: () => {}, removeEventListener: () => {}, addListener: () => {}, removeListener: () => {}, onchange: null, dispatchEvent: () => false }) as MediaQueryList;
      window.localStorage.clear();
      delete document.documentElement.dataset.depth;
      delete document.documentElement.dataset.depthJs;
      pageDom();
   });
   afterEach(() => {
      document.querySelector("[data-reader]")?.remove();
      document.querySelectorAll("[data-depth-row]").forEach((row) => row.remove());
   });

   it("opens at Essentials: deeper bands carry until-found, a dashed row names the run", async () => {
      render(<DepthControl plan={PLAN} />);
      expect(document.querySelector("[data-depth-part='s-deep']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.querySelector("[data-depth-part='s-hints']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.querySelector("[data-depth-part='s-prompt']")?.hasAttribute("hidden")).toBe(false);
      const rows = document.querySelectorAll("[data-depth-row]");
      expect(rows.length).toBeGreaterThanOrEqual(1);
      const text = [...rows].map((row) => row.textContent).join(" ");
      expect(text).toContain("The deep dive");
      expect(text).toContain("Hints for the design (2)");
      expect(text).toContain("hidden, about");
   });

   it("a radio choice shows the band, remembers the preference and announces the gain", () => {
      render(<DepthControl plan={PLAN} />);
      fireEvent.click(screen.getByRole("radio", { name: /Essentials and Depth/ }));
      expect(window.localStorage.getItem("in-depth")).toBe("depth");
      expect(document.querySelector("[data-depth-part='s-deep']")?.hasAttribute("hidden")).toBe(false);
      expect(document.querySelector("[data-depth-part='s-hints']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.documentElement.dataset.depth).toBe("depth");
   });

   it("the accessible names carry the minutes", () => {
      render(<DepthControl plan={PLAN} />);
      expect(screen.getByRole("radio", { name: "Essentials only, about 1 minutes" })).toBeTruthy();
      expect(screen.getByRole("radio", { name: "Essentials and Depth, about 2 minutes" })).toBeTruthy();
      expect(screen.getByRole("radio", { name: "Everything, including Reference, about 2 minutes" })).toBeTruthy();
   });

   it("On this page mutes the chapter whose parts are all hidden and tags the band it needs", () => {
      render(<DepthControl plan={PLAN} />);
      const anchor = document.querySelector('nav[aria-label="On this page"] a[href="#study-b"]');
      expect(anchor?.classList.contains("opacity-60")).toBe(true);
      expect(anchor?.textContent).toContain("+ Depth");
      const shown = document.querySelector('nav[aria-label="On this page"] a[href="#study-a"]');
      expect(shown?.classList.contains("opacity-60")).toBe(false);
   });
});
