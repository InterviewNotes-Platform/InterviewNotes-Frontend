import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/app/globals.css"), "utf8");

/* The phone bottom-fixed composition (owner decision 2026-12-27, design review items 3 and 4): the rules are
   text-pinned because the harness has no notch — env(safe-area-inset-bottom) is 0 there, so only the scoping
   and the values themselves are meaningful evidence. The owner's device step measures the real thing. */
describe("the bottom-fixed composition under the tab bar", () => {
   it("while the bar is present the step bar drops its own safe-area height and padding; suppressed it keeps them", () => {
      // The carrying rule, scoped to the bar's presence.
      expect(css).toMatch(/html:not\(\[data-tab-bar-suppressed\]\) \[data-step-bar] \{ height: 72px; padding-bottom: 0; \}/);
      // The base rule keeps the safe area for every suppressed state.
      expect(css).toMatch(/\[data-step-bar] \{ height: calc\(72px \+ env\(safe-area-inset-bottom\)\); padding-bottom: env\(safe-area-inset-bottom\); \}/);
   });

   it("the reader's matching bottom padding and the prepare dock drop their own safe-area parts in the same scope", () => {
      expect(css).toMatch(/html:not\(\[data-tab-bar-suppressed\]\) \[data-reader]\[data-reader-layout="columns"]:has\(\[data-step-bar]\) \{ padding-bottom: 72px; \}/);
      expect(css).toMatch(/html:not\(\[data-tab-bar-suppressed\]\) \[data-prepare-dock] \{ padding-bottom: 0\.75rem; \}/);
   });

   it("the spacer keeps the bar's bottom space and takes the footer's closing ground where a footer is present", () => {
      expect(css).toMatch(/html:not\(\[data-tab-bar-suppressed\]\) body:has\(footer\) \[data-bottom-tabs-spacer] \{ background-color: color-mix\(in oklab, var\(--primary\) 3%, var\(--background\)\); \}/);
      // Never the other composition: the footer must end above the bar, not stretch beneath it.
      expect(css).not.toMatch(/footer \{ padding-bottom: calc\(4rem/);
   });

   it("the older body-level reserve is retired — the spacer is the reservation", () => {
      expect(css).not.toMatch(/body:has\(\[data-bottom-tabs]\) \{ padding-bottom/);
   });
});
