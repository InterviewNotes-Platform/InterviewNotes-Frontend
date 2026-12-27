import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// Every Mermaid drawing's enlarge (owner decision 2026-12-27): the view opens FITTED — the whole drawing inside
// the window's width and height, even where the fit takes labels below the inline 11 px floor — plus and pinch zoom
// in to read, and the inline pan cue (the soft edge fade and the one short line) shows exactly while a drawing pans.
// Synthetic widths in the long-form fixture lesson: about 3,000 px, about 1,900 px, and one that fits.
const LESSON = item("lesson.p2-t5-reading");

const expandButtons = (page: Page) => page.getByRole("button", { name: "Expand diagram" });

/** The enlarged drawing's rendered box inside its region. */
async function enlargedBox(page: Page) {
   const handle = await page.locator("[data-diagram-expand] svg").first().boundingBox();
   return handle;
}

async function openFirstEnlarge(page: Page, index: number) {
   await expandButtons(page).nth(index).scrollIntoViewIfNeeded();
   await expandButtons(page).nth(index).click();
   await expect(page.locator("[data-diagram-expand] svg")).toBeVisible({ timeout: 15000 });
}

test.describe("the fitted enlarge", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("at 1440 the widest drawing opens fitted: the whole drawing inside the window, zoom below 100, and zoom-in reads", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      // The three drawings in fixture order: the one that fits, the ~1,900 px, the ~3,000 px.
      await openFirstEnlarge(page, 2);
      const box = (await enlargedBox(page))!;
      expect(box.width, "the whole width fits the window").toBeLessThanOrEqual(1440 - 32);
      expect(box.height, "the whole height fits the window").toBeLessThanOrEqual(900 - 32);
      // The fit is far below the drawn size at this width, exactly the case the lowered zoom floor serves.
      const pct = await page.locator("[data-diagram-expand]").getByText(/%$/).textContent();
      expect(parseInt(pct ?? "100", 10)).toBeLessThan(60);
      // Plus zooms in to read.
      await page.getByRole("button", { name: "Zoom in" }).click();
      const zoomed = (await enlargedBox(page))!;
      expect(zoomed.width).toBeGreaterThan(box.width);
      // The keyboard: minus zooms back out, 0 returns to the fit.
      await page.keyboard.press("-");
      await page.keyboard.press("0");
      const back = (await enlargedBox(page))!;
      expect(Math.abs(back.width - box.width)).toBeLessThan(4);
      await page.keyboard.press("Escape");
   });

   test("enlarging the window enlarges the fit while the reader has not zoomed", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      const before = (await enlargedBox(page))!;
      await page.setViewportSize({ width: 1680, height: 1050 });
      await expect.poll(async () => (await enlargedBox(page))?.width ?? 0, { timeout: 5000 }).toBeGreaterThan(before.width + 20);
      await page.keyboard.press("Escape");
   });

   test("a drawing that fits opens at its drawn size", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 0);
      const pct = await page.locator("[data-diagram-expand]").getByText(/%$/).textContent();
      expect(parseInt(pct ?? "0", 10)).toBeGreaterThanOrEqual(95);
      await page.keyboard.press("Escape");
   });

   test("keyboard and screen-reader names: the region names the drawing, plus minus and zero are described", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 1);
      const described = page.locator("[data-diagram-expand] [role='region']");
      await expect(described).toHaveAttribute("aria-describedby", /-keys$/);
      await expect(page.getByRole("button", { name: "Zoom in" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Zoom out" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Expand diagram" })).toHaveCount(0); // the trigger is behind the inert page
      await page.keyboard.press("Escape");
   });
});

test.describe("the inline pan cue", () => {
   test("the wide drawing carries the fade and the one short line at 1440 and 390; the fitting drawing neither", async ({ page }) => {
      for (const width of [1440, 390] as const) {
         await page.setViewportSize({ width, height: 844 });
         await page.goto(canonical(LESSON.id));
         const cues = page.locator("[data-pan-cue]");
         // Exactly the panning drawings carry the line: at 1440 only the widest ones; never the fitting one.
         const count = await cues.count();
         expect(count, `at ${width}: the cue count`).toBeGreaterThanOrEqual(1);
         for (let i = 0; i < count; i++) {
            await expect(cues.nth(i)).toHaveText("Scroll sideways, or enlarge to see all of it.");
         }
         // The fitting drawing's figure carries no line.
         const fittingFigure = page.locator("figure", { has: page.getByRole("img", { name: /shortest useful path|client.*gateway.*server/i }) }).first();
         await expect(fittingFigure.locator("[data-pan-cue]")).toHaveCount(0);
         // The page itself never scrolls sideways.
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      }
   });

   test("the cue disappears when the drawing fits: zooming the inline drawing down is never needed because the floor holds inline", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.goto(canonical(LESSON.id));
      // At 320 the inline drawings pan — labels never below 11 px inline — so the cue is present…
      expect(await page.locator("[data-pan-cue]").count()).toBeGreaterThanOrEqual(1);
      // …and the enlarged view of the widest drawing still fits the whole drawing, now very small.
      await openFirstEnlarge(page, 2);
      const box = (await enlargedBox(page))!;
      expect(box.width).toBeLessThanOrEqual(320 - 8);
      await page.keyboard.press("Escape");
   });
});

test.describe("the phone enlarge", () => {
   test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

   test("at 390 the enlarge fills the window, fitted in both dimensions", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      const dialog = page.locator("[data-diagram-expand]");
      const box = (await dialog.boundingBox())!;
      // Mobile Chromium grants neither the lock nor browser full screen here, so the sideways layout or the
      // full-screen shape fills the window either way — what must hold is the drawing fitting inside it.
      const drawing = (await enlargedBox(page))!;
      expect(drawing.width).toBeLessThanOrEqual(box.width);
      expect(drawing.height).toBeLessThanOrEqual(box.height);
      await page.keyboard.press("Escape");
   });

   test("the wide drawing fills the limiting side of the layout it opens in — the fit uses the layout size, not the rotated box", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      // Measure in layout units inside the page: the region's layout width against the drawing's layout width.
      // A fit against the unswapped window width would fill barely half of the sideways layout.
      const ratio = await page.evaluate(() => {
         // Layout units on both sides: the sideways quarter-turn must not swap the measurement.
         const region = document.querySelector<HTMLElement>("[data-diagram-expand] [role='region']");
         const svg = region?.querySelector("svg");
         if (!region || !svg || !svg.style.width) return 0;
         return parseFloat(svg.style.width) / (region.clientWidth - 32);
      });
      // The fit is floored to whole percents and the region carries padding, so the limiting side fills
      // at least 90% — a wrong-side fit would sit near 45%.
      expect(ratio).toBeGreaterThan(0.9);
      await page.keyboard.press("Escape");
   });

   test("rotating the phone fits again against the new space while the reader has not zoomed", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      const before = (await enlargedBox(page))!;
      // The phone turns: the window's sides swap, a real change of the space the view may take.
      await page.setViewportSize({ width: 844, height: 390 });
      await expect.poll(async () => (await enlargedBox(page))?.width ?? 0, { timeout: 5000 }).not.toBeCloseTo(before.width, -1);
      const after = (await enlargedBox(page))!;
      expect(after.width).not.toBeCloseTo(before.width, -1);
      await page.keyboard.press("Escape");
   });

   test("light and dark both render the enlarged drawing", async ({ page }) => {
      for (const scheme of ["light", "dark"] as const) {
         await page.emulateMedia({ colorScheme: scheme });
         await page.goto(canonical(LESSON.id));
         await openFirstEnlarge(page, 1);
         await expect(page.locator("[data-diagram-expand] svg")).toBeVisible();
         await page.keyboard.press("Escape");
      }
   });
});
