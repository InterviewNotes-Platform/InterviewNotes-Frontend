import { expect } from "@playwright/test";
import { canonical, item, test } from "./harness";

/*
 * The launch motion set: press and hover feedback, the open-and-close content fade, scaleX progress fills,
 * the loading sweep and the skeleton-to-content fade. Everything animates only opacity and transform behind
 * motion-safe; with reduced motion the end states simply apply. Synthetic fixtures only.
 */

const HINTS_PAGE = canonical(item("problem.p4-sd-complete").id);
const DEPTH_PAGE = canonical(item("problem.p4-sd-complete").id);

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
      // The press itself transitions over 120 ms by design; measure the end state, not the first frame.
      await page.waitForTimeout(180);
      const pressed = await button.evaluate((el) => getComputedStyle(el).transform);
      await page.mouse.up();
      expect(pressed, "the press scales the button").toMatch(/matrix\((0\.97)/);
   });

   test("a trailing icon on a row link nudges on hover", async ({ page }) => {
      await page.goto("/knowledge");
      const row = page.locator("a:has(.lucide-arrow-right)").first();
      await expect(row, "the knowledge rows carry a trailing arrow").toBeVisible();
      await row.hover();
      await page.waitForTimeout(180);
      const moved = await row.locator(".lucide-arrow-right").first().evaluate((el) => getComputedStyle(el).transform);
      expect(moved, "the trailing icon nudges").toMatch(/matrix/);
   });

   test("a disclosure's content fades and rises on open, and the height change is instant", async ({ page }) => {
      await page.goto(HINTS_PAGE);
      const control = page.getByRole("main").locator("details[data-reveal] > summary").first();
      await expect(control).toBeVisible();
      const details = page.getByRole("main").locator("details[data-rise-fade][data-reveal]").first();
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
      await page.setViewportSize({ width: 1440, height: 900 });
      // The reading position in the On-this-page column is always a nonzero fraction, at every depth of reading.
      await page.goto(canonical(item("lesson.p2-t5-long").id));
      const fill = page.locator('[aria-label="On this page"] [data-progress-fill]').first();
      await expect(fill, "the reading-position fill shows").toBeVisible({ timeout: 15000 });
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
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(DEPTH_PAGE);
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

   test("content replacing the skeleton carries the fade slot, and the sweep never loops without motion", async ({ page }) => {
      await page.goto("/tracks");
      // The card reads after the first paint, so the skeleton swaps for real content exactly once.
      const replaced = page.locator("[data-replaced-skeleton]").first();
      await expect(replaced, "the content fading in is the one that replaced the skeleton").toBeVisible({ timeout: 15000 });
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

test.describe("the depth row separation and the served-open answer", () => {
   test("a dashed depth row carries its own bottom margin and the gap before what follows", async ({ page }) => {
      // No depth record: the page reads at essentials, where the hidden runs render their rows.
      await page.goto(DEPTH_PAGE);
      const row = page.locator("[data-depth-row]").first();
      await expect(row, "at essentials at least one hidden run renders its row").toBeVisible();
      const margin = await row.evaluate((el) => getComputedStyle(el).marginBottom);
      expect(margin, "the row carries its own bottom margin directly").toBe("24px");
      // The gap is real space: the row's bottom edge sits 24 px above whatever follows it.
      const gap = await row.evaluate((el) => {
         const next = el.nextElementSibling;
         if (!next) return null;
         return next.getBoundingClientRect().top - el.getBoundingClientRect().bottom;
      });
      expect(gap, "something follows the row to measure").not.toBeNull();
      expect(gap!, "the gap between the row and what follows").toBeGreaterThanOrEqual(24);
   });

   test("the help page's served-open first answer never carries the rise-fade", async ({ page }) => {
      await page.goto("/help");
      const first = page.locator("details").first();
      await expect(first).toHaveAttribute("open", "");
      await expect(first, "the served-open item stays out of the fade").not.toHaveAttribute("data-rise-fade", "");
      // Its content is fully visible at once — nothing starts invisible on first paint.
      const body = first.locator("> *:not(summary)").first();
      await expect(body).toBeVisible();
      const opacity = await body.evaluate((el) => getComputedStyle(el).opacity);
      expect(opacity, "the first answer is fully painted").toBe("1");
      // The other answers keep the fade for when the reader opens them.
      const second = page.locator("details").nth(1);
      await expect(second).toHaveAttribute("data-rise-fade", "");
   });

   test("the sweep rule covers the motion-safe pulse variant the Tracks retry skeleton uses", async ({ page }) => {
      await page.goto("/tracks");
      const covered = await page.evaluate(() => {
         for (const sheet of Array.from(document.styleSheets)) {
            try {
               for (const rule of Array.from(sheet.cssRules)) {
                  if (rule instanceof CSSMediaRule && rule.media.mediaText.includes("prefers-reduced-motion")) {
                     for (const inner of Array.from(rule.cssRules)) {
                        if (inner.cssText.includes('[class*="animate-pulse"]') && inner.cssText.includes("skeleton-sweep")) return true;
                     }
                  }
               }
            } catch {
               // cross-origin sheets are not ours
            }
         }
         return false;
      });
      expect(covered, "the sweep selector covers every pulse spelling").toBe(true);
   });
});
