import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { DepthPlan } from "@/lib/reader/depthPlan";
import { DepthControl } from "./DepthControl";

// The controller's page-side work (RD-1 §3, integrator 8126617936): the rows are static server HTML, so the test
// page carries them exactly as the reader renders them; the controller owns the until-found hiding, the marks,
// the choices, the hash reveals and the focus.
const PLAN: DepthPlan = {
   chapters: [
      { id: "study-a", title: "The problem", index: 1, band: "essentials" },
      { id: "study-b", title: "The design", index: 2, band: "depth" },
   ],
   parts: [
      { id: "s-prompt", title: "The problem statement", depth: "essentials", words: 100, chapterId: "study-a", hint: false },
      { id: "s-deep", title: "The deep dive", depth: "depth", words: 200, chapterId: "study-b", hint: false },
      { id: "s-hints", title: "Hints for the design (2)", depth: "reference", words: 50, chapterId: "study-b", hint: true },
   ],
   rows: [
      {
         id: "row-chapters-study-b",
         band: "depth",
         scope: "chapter",
         titles: ["The design"],
         count: 1,
         words: 250,
         beforeChapterId: "study-b",
         revealId: "study-b",
      },
   ],
   minutes: { essentials: 1, depth: 2, reference: 2 },
   additions: { essentials: 1, depth: 1, reference: 0 },
   adds: { essentials: true, depth: true, reference: true },
};

function pageDom() {
   document.body.insertAdjacentHTML(
      "beforeend",
      `<div data-reader>
         <div data-depth-row="depth">
            <span>The design</span>
            <button type="button" data-depth-show="depth" data-depth-reveal="study-b">Show + Depth</button>
         </div>
         <section id="study-a"><div data-depth="essentials" data-depth-part="s-prompt"><p>prompt text</p></div></section>
         <section id="study-b" data-depth="depth">
            <div id="s-deep" data-depth="depth" data-depth-part="s-deep"><p>deep text</p></div>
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
      window.location.hash = "";
      pageDom();
   });
   afterEach(() => {
      document.querySelector("[data-reader]")?.remove();
   });

   it("opens at Essentials: deeper bands carry until-found, chapters included (point 4)", () => {
      render(<DepthControl plan={PLAN} />);
      expect(document.querySelector("[data-depth-part='s-deep']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.querySelector("[data-depth-part='s-hints']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.querySelector("[data-depth-part='s-prompt']")?.hasAttribute("hidden")).toBe(false);
      // the chapter whose sections all hide collapses with them — the container itself hides
      expect(document.getElementById("study-b")?.getAttribute("hidden")).toBe("until-found");
      expect(document.getElementById("study-a")?.hasAttribute("hidden")).toBe(false);
   });

   it("a radio choice shows the band, remembers the preference and announces the gain", async () => {
      render(<DepthControl plan={PLAN} />);
      fireEvent.click(screen.getByRole("radio", { name: /Essentials and Depth/ }));
      expect(window.localStorage.getItem("in-depth")).toBe("depth");
      expect(document.querySelector("[data-depth-part='s-deep']")?.hasAttribute("hidden")).toBe(false);
      expect(document.querySelector("[data-depth-part='s-hints']")?.getAttribute("hidden")).toBe("until-found");
      expect(document.documentElement.dataset.depth).toBe("depth");
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      expect(document.getElementById("depth-live")?.textContent).toContain("more chapter");
   });

   it("the addition never reads +0m: a rounding-away addition reads <1m and nothing added drops the number", () => {
      const plan: DepthPlan = { ...PLAN, additions: { essentials: 1, depth: 0, reference: 0 }, adds: { essentials: true, depth: true, reference: false } };
      render(<DepthControl plan={plan} />);
      const depthRadio = screen.getByRole("radio", { name: /Essentials and Depth/ });
      expect(depthRadio.textContent).toContain("<1m");
      expect(depthRadio.textContent).not.toContain("+0m");
      const referenceRadio = screen.getByRole("radio", { name: /Everything, including Reference/ });
      expect(referenceRadio.textContent).not.toContain("+0m");
      expect(referenceRadio.textContent).not.toContain("<1m");
   });

   it("the selected radio carries the border and the bold weight, so the choice never rests on the fill alone", () => {
      render(<DepthControl plan={PLAN} />);
      const selected = screen.getAllByRole("radio", { name: /Essentials only/ })[0];
      expect(selected.className).toContain("aria-checked:border-border");
      expect(selected.className).toContain("aria-checked:font-bold");
      // the border sits transparent at rest, so selecting never moves the bar
      expect(selected.className).toContain("border-transparent");
   });

   it("the accessible names carry the minutes", () => {
      render(<DepthControl plan={PLAN} />);
      expect(screen.getByRole("radio", { name: "Essentials only, about 1 minutes" })).toBeTruthy();
      expect(screen.getByRole("radio", { name: "Essentials and Depth, about 2 minutes" })).toBeTruthy();
      expect(screen.getByRole("radio", { name: "Everything, including Reference, about 2 minutes" })).toBeTruthy();
   });

   it("On this page mutes the chapter whose parts are all hidden, the tag never breaking across lines (point 11)", () => {
      render(<DepthControl plan={PLAN} />);
      const anchor = document.querySelector('nav[aria-label="On this page"] a[href="#study-b"]');
      expect(anchor?.classList.contains("italic")).toBe(true);
      const tag = anchor?.querySelector("[data-depth-tag]");
      expect(tag?.textContent).toBe("+ Depth");
      expect((tag as HTMLElement)?.className).toContain("whitespace-nowrap");
      const shown = document.querySelector('nav[aria-label="On this page"] a[href="#study-a"]');
      expect(shown?.classList.contains("italic")).toBe(false);
   });

   it("a row's Show button is never dead: after deeper and shallower choices it still reveals (point 1)", () => {
      render(<DepthControl plan={PLAN} />);
      fireEvent.click(screen.getByRole("radio", { name: /Everything, including Reference/ }));
      fireEvent.click(screen.getByRole("radio", { name: /Essentials only/ }));
      expect(document.querySelector("[data-depth-part='s-deep']")?.getAttribute("hidden")).toBe("until-found");
      const button = document.querySelector<HTMLButtonElement>("[data-depth-show='depth']")!;
      fireEvent.click(button);
      expect(document.querySelector("[data-depth-part='s-deep']")?.hasAttribute("hidden")).toBe(false);
      expect(window.localStorage.getItem("in-depth")).toBe("depth");
   });

   it("after a Show button the focus moves to the first part it revealed, never the body (point 8)", () => {
      render(<DepthControl plan={PLAN} />);
      const button = document.querySelector<HTMLButtonElement>("[data-depth-show='depth']")!;
      fireEvent.click(button);
      expect(document.activeElement).toBe(document.getElementById("study-b"));
   });

   it("a fresh load with a hash into a hidden part opens its depth for the visit, the preference untouched (points 2, 3)", () => {
      window.location.hash = "#s-deep";
      render(<DepthControl plan={PLAN} />);
      expect(document.querySelector("[data-depth-part='s-deep']")?.hasAttribute("hidden")).toBe(false);
      expect(window.localStorage.getItem("in-depth")).toBeNull();
   });

   it("a hash to a chapter opens the shallowest band that shows any of it (point 3)", () => {
      window.location.hash = "#study-b";
      render(<DepthControl plan={PLAN} />);
      expect(document.getElementById("study-b")?.hasAttribute("hidden")).toBe(false);
      expect(window.localStorage.getItem("in-depth")).toBeNull();
   });

   it("the mount reads the stored preference, never the record a visit-only reveal inflated (point 9)", () => {
      // as a visit-only reveal leaves it: the record says reference, nothing is stored
      document.documentElement.dataset.depth = "reference";
      render(<DepthControl plan={PLAN} />);
      // nothing stored → Essentials, and the inflated record is corrected
      expect(document.documentElement.dataset.depth).toBe("essentials");
      expect(document.querySelector("[data-depth-part='s-deep']")?.getAttribute("hidden")).toBe("until-found");
   });

   it("a stored deeper preference is adopted at mount", () => {
      window.localStorage.setItem("in-depth", "depth");
      render(<DepthControl plan={PLAN} />);
      expect(document.querySelector("[data-depth-part='s-deep']")?.hasAttribute("hidden")).toBe(false);
      expect(document.documentElement.dataset.depth).toBe("depth");
   });

   it("a malformed fragment never crashes the reader and the page stays whole (Devin Review on 2f255d1)", () => {
      window.location.hash = "#%";
      render(<DepthControl plan={PLAN} />);
      expect(document.documentElement.dataset.depth).toBe("essentials");
      expect(screen.getByRole("radiogroup", { name: "Depth" })).toBeTruthy();
      fireEvent(window, new HashChangeEvent("hashchange"));
      expect(document.querySelector("[data-depth-part='s-deep']")?.getAttribute("hidden")).toBe("until-found");
   });

   it("an explicit choice of the band a visit-only reveal already shows is still remembered (Devin Review on 2f255d1)", () => {
      window.location.hash = "#s-deep";
      render(<DepthControl plan={PLAN} />);
      expect(window.localStorage.getItem("in-depth")).toBeNull();
      fireEvent.click(screen.getByRole("radio", { name: /Essentials and Depth/ }));
      expect(window.localStorage.getItem("in-depth")).toBe("depth");
   });

   it("the arrow keys move through the radios exactly as the desktop pattern demands", async () => {
      render(<DepthControl plan={PLAN} />);
      const group = screen.getByRole("radiogroup", { name: "Depth" });
      screen.getByRole("radio", { name: /Essentials only/ }).focus();
      fireEvent.keyDown(group, { key: "ArrowRight" });
      expect(window.localStorage.getItem("in-depth")).toBe("depth");
      await new Promise((resolve) => window.requestAnimationFrame(resolve));
      expect(document.activeElement?.getAttribute("data-depth-option")).toBe("depth");
      fireEvent.keyDown(group, { key: "ArrowLeft" });
      expect(window.localStorage.getItem("in-depth")).toBe("essentials");
      fireEvent.keyDown(group, { key: "ArrowUp" });
      expect(window.localStorage.getItem("in-depth")).toBe("reference");
      fireEvent.keyDown(group, { key: "ArrowDown" });
      expect(window.localStorage.getItem("in-depth")).toBe("essentials");
   });
});
