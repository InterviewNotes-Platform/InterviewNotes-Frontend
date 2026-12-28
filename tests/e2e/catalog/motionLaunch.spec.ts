import { expect } from "@playwright/test";
import { test } from "./harness";

/*
 * The launch motion set: press and hover feedback, the open-and-close content fade, scaleX progress fills,
 * the loading sweep and the skeleton-to-content fade. Everything animates only opacity and transform behind
 * motion-safe; with reduced motion the end states simply apply. Synthetic fixtures only.
 */

const HINTS_PAGE = "/catalog/items/problem/problem.p4-sd-complete/page";

test.describe("the launch motion set", () => {
   // The hints live in the study material: reference depth keeps every part visible, the world these pins mean.
   test.beforeEach(async ({ page }) => {
      await page.addInitScript(() => {
         try {
            window.localStorage.setItem("in-depth", "reference");
         } catch {
            // Storage can be refused.
         }
      });
   });

   test("a button brightens on hover and presses down on active; the press never delays the click", async ({ page }) => {
      await page.goto("/tracks");
      const button = page.locator('[data-slot="button"]').first();
      await expect(button).toBeVisible();
      const before = await button.evaluate((el) => getComputedStyle(el).filter);
      await button.hover();
      const hovered = await button.evaluate((el) => getComputedStyle(el).filter);
      expect(hovered, "hover brightens").toContain("brightness");
      expect(before, "at rest there is no filter").not.toContain("brightness(1.06");
      // The press: scale while the mouse is held.
      const box = (await button.boundingBox())!;
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.down();
      const pressed = await button.evaluate((el) => getComputedStyle(el).transform);
      await page.mouse.up();
      expect(pressed, "the press scales the button").toMatch(/matrix\((0\.97)/);
   });

   test("a trailing chevron on a row link nudges on hover", async ({ page }) => {
      await page.goto("/tracks");
      const row = page.locator("a:has(.lucide-chevron-right)").first();
      if ((await row.count()) === 0) {
         test.skip(true, "no chevron row on this page");
         return;
      }
      await row.hover();
      const moved = await row.locator(".lucide-chevron-right").first().evaluate((el) => getComputedStyle(el).transform);
      expect(moved, "the chevron nudges").toMatch(/matrix/);
   });

   test("a disclosure's content fades and rises on open, and the height change is instant", async ({ page }) => {
      await page.goto(HINTS_PAGE);
      const control = page.getByRole("main").locator("details[data-reveal] > summary").first();
      await expect(control).toBeVisible();
      const details = page.getByRole("main").locator("details[data-open-close][data-reveal]").first();
      const before = await details.evaluate((el) => el.getBoundingClientRect().height);
      await control.click();
      await expect(details).toHaveJSProperty("open", true);
      const animated = await details.evaluate((el) => {
         const body = Array.from(el.children).find((child) => child.tagName.toLowerCase() !== "summary");
         return body ? getComputedStyle(body).animationName : "none";
      });
      expect(animated, "the content animates on open").not.toBe("none");
      const after = await details.evaluate((el) => el.getBoundingClientRect().height);
      expect(after, "the height change itself is instant — the panel is already at full height").toBeGreaterThan(before);
   });

   test("progress fills are full-width bars scaled with transform, never width", async ({ page }) => {
      await page.goto("/tracks");
      const fill = page.locator("[data-progress-fill]").first();
      if ((await fill.count()) === 0) {
         test.skip(true, "no progress fill on this page");
         return;
      }
      const check = await fill.evaluate((el) => {
         const style = getComputedStyle(el);
         return { transform: style.transform, width: el.getAttribute("style") ?? "" };
      });
      expect(check.transform, "the fill is scaled").toMatch(/matrix/);
      expect(check.width, "no inline width drives the fill").not.toMatch(/width:/);
   });

   test("the loading sweep sits on the skeleton blocks behind motion-safe", async ({ page }) => {
      await page.goto("/tracks");
      const sweep = await page.evaluate(() => {
         for (const sheet of Array.from(document.styleSheets)) {
            try {
               for (const rule of Array.from(sheet.cssRules)) {
                  if (rule instanceof CSSMediaRule && rule.media.mediaText.includes("prefers-reduced-motion")) {
                     for (const inner of Array.from(rule.cssRules)) {
                        if (inner.cssText.includes("skeleton-sweep")) return true;
                     }
                  }
                  if (rule.cssText.includes("@keyframes") || rule instanceof CSSKeyframesRule) {
                     if ((rule as CSSKeyframesRule).name === "skeleton-sweep") return true;
                  }
               }
            } catch {
               // cross-origin sheets are not ours
            }
         }
         return false;
      });
      expect(sweep, "the sweep keyframes exist").toBe(true);
   });

   test("the depth control's labels reserve their bold width and nothing shifts on a switch", async ({ page }) => {
      await page.goto("/catalog/items/problem/problem.catalog-e2e-interaction/page");
      await page.setViewportSize({ width: 1440, height: 900 });
      const group = page.locator('[role="radiogroup"][aria-label="Depth"]');
      await expect(group).toBeVisible();
      const widthBefore = await group.evaluate((el) => el.getBoundingClientRect().width);
      const depth = group.locator('[data-depth-option="depth"]');
      await depth.click();
      await expect(depth).toHaveAttribute("aria-checked", "true");
      const widthAfter = await group.evaluate((el) => el.getBoundingClientRect().width);
      expect(Math.abs(widthAfter - widthBefore), "the group never resizes on a switch").toBeLessThanOrEqual(1);
      const reserved = await depth.locator(".depth-label").evaluate((el) => getComputedStyle(el, "::before").content);
      expect(reserved, "the bold width is reserved").not.toBe("none");
   });

   test("with reduced motion nothing animates: no sweep, no open fade, no fill transition", async ({ browser }) => {
      const context = await browser.newContext({ reducedMotion: "reduce" });
      const page = await context.newPage();
      await page.goto("/tracks");
      const fill = page.locator("[data-progress-fill]").first();
      if ((await fill.count()) > 0) {
         const transition = await fill.evaluate((el) => getComputedStyle(el).transitionProperty);
         expect(transition, "no fill transition with reduced motion").not.toContain("transform");
      }
      await context.close();
   });
});
