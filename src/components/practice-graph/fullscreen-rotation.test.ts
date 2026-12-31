import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = readFileSync(resolve(process.cwd(), "src/components/practice-graph/editor.css"), "utf8");

/* The rotated phone full-screen sheet sizes itself with viewport units because its rotated positioning drops
   the inset pair (inset: auto; left/top: 50%) — there is no opposing-offset pair to make the box definite.
   The canvas inside resolves its height through a percentage chain, so a sheet without a definite size
   collapses the canvas to zero height and React Flow warns. A browser without dvh/dvw support (pre-2022)
   discards those declarations, so the static vh/vw fallback must come first: later valid declarations win,
   unsupported ones are dropped and the fallback holds. The rules are text-pinned because the harness has no
   browser without dynamic-unit support — what matters is the declaration order in the sheet. */
describe("the rotated phone full-screen sheet sizing", () => {
   const sheet = css.match(/\.pgh-fs-phone\.pgh-fs-phone\s*\{([^}]*)\}/)?.[1] ?? "";

   it("carries the static viewport-unit fallback before the dynamic pair", () => {
      expect(sheet).not.toBe("");
      const order = [/(?<![a-z-])width: 100vh;/, /(?<![a-z-])height: 100vw;/, /(?<![a-z-])width: 100dvh;/, /(?<![a-z-])height: 100dvw;/].map((pattern) => sheet.search(pattern));
      expect(order.every((index) => index >= 0)).toBe(true);
      expect(order[0]).toBeLessThan(order[2]);
      expect(order[1]).toBeLessThan(order[3]);
   });

   it("sizes the rotated axes against the right viewport dimensions", () => {
      // The sheet rotates 90 degrees, so its width axis lies along the viewport's height and vice versa.
      expect(sheet).toMatch(/(?<![a-z-])width: 100dvh;/);
      expect(sheet).toMatch(/(?<![a-z-])height: 100dvw;/);
      expect(sheet).not.toMatch(/(?<![a-z-])width: 100dvw;/);
      expect(sheet).not.toMatch(/(?<![a-z-])height: 100dvh;/);
   });
});
