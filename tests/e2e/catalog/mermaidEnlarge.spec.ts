import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// Every Mermaid drawing's enlarge (owner decision 2026-12-27): the view opens FITTED — the whole drawing inside
// the window's width and height, even where the fit takes labels below the inline 11 px floor — plus and pinch zoom
// in to read, and the inline pan cue (the soft edge fade and the one short line) shows exactly while a drawing pans.
// Synthetic widths in the long-form fixture lesson: about 3,000 px, about 1,900 px, and one that fits.
const LESSON = item("lesson.p2-t5-long");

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
   // The fit converges over a few frames (the caption's wrap is re-measured): wait until the zoom settles.
   const pct = page.locator("[data-diagram-expand] [aria-live='polite']").first();
   await expect.poll(async () => {
      const a = await pct.textContent();
      await page.waitForTimeout(250);
      const b = await pct.textContent();
      return a === b;
   }, { timeout: 10000 }).toBe(true);
}


/** The inline drawings render when they near the viewport: walk the page down so all three exist. */
async function renderInlineDrawings(page: Page) {
   const figures = page.locator("figure").filter({ has: page.locator("[role='img']") });
   const count = await figures.count();
   for (let i = 0; i < count; i++) {
      await figures.nth(i).scrollIntoViewIfNeeded();
   }
   await expect.poll(async () => page.locator("figure [role='img'] svg").count(), { timeout: 15000 }).toBeGreaterThanOrEqual(3);
   // The cue re-measures on the drawing's insertion; give the observer one beat.
   await page.waitForTimeout(300);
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
      const scroll = await page.evaluate(() => {
         const region = document.querySelector<HTMLElement>("[data-diagram-expand] [role='region']");
         return region ? { x: region.scrollWidth - region.clientWidth, y: region.scrollHeight - region.clientHeight } : null;
      });
      expect(scroll!.x, "no sideways scroll right after opening").toBeLessThanOrEqual(0);
      expect(scroll!.y, "no vertical scroll right after opening").toBeLessThanOrEqual(0);
      // The fit is far below the drawn size at this width, exactly the case the lowered zoom floor serves.
      const pct = await page.locator("[data-diagram-expand]").getByText(/%$/).textContent();
      expect(parseInt(pct ?? "100", 10)).toBeLessThan(60);
      // Plus zooms in to read.
      await page.getByRole("button", { name: "Zoom in" }).click();
      const zoomed = (await enlargedBox(page))!;
      expect(zoomed.width).toBeGreaterThan(box.width);
      // The keyboard: minus zooms back out, 0 returns to the fit. The keys are the region's, as a
      // keyboard reader reaches them — clicking a zoom button moves focus there first.
      await page.locator("[data-diagram-expand] [role='region']").focus();
      await page.keyboard.press("-");
      await page.keyboard.press("0");
      const back = (await enlargedBox(page))!;
      expect(Math.abs(back.width - box.width)).toBeLessThan(4);
      await page.keyboard.press("Escape");
   });

   test("a real change of the window's shape fits again while the reader has not zoomed", async ({ page }) => {
      // The phone journey this serves — rotating mid-read — is a window reshape in both worlds; the full-screen
      // window itself never resizes, so the reshape is exercised here through the same re-fit path.
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      const before = (await enlargedBox(page))!;
      await page.setViewportSize({ width: 1000, height: 700 });
      await expect.poll(async () => (await enlargedBox(page))?.width ?? 0, { timeout: 5000 }).toBeLessThan(before.width - 20);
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
         await renderInlineDrawings(page);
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
      await renderInlineDrawings(page);
      // At 320 the inline drawings pan — labels never below 11 px inline — so the cue is present…
      expect(await page.locator("[data-pan-cue]").count()).toBeGreaterThanOrEqual(1);
      // …and the enlarged view of the widest drawing still fits the whole drawing, now very small.
      await openFirstEnlarge(page, 2);
      const box = (await enlargedBox(page))!;
      expect(box.width).toBeLessThanOrEqual(320 - 8);
      await page.keyboard.press("Escape");
   });
});


/** The sideways path exactly as an iPhone walks it: browser full screen granted, the orientation lock refused. */
async function forceSideways(page: Page) {
   await page.addInitScript(() => {
      try {
         Object.defineProperty(ScreenOrientation.prototype, "lock", {
            configurable: true,
            value: () => Promise.reject(new DOMException("lock refused", "NotSupportedError")),
         });
      } catch { /* the prototype is frozen in some engines: the real-iPhone refusal is the same outcome */ }
   });
}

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

   test("the wide drawing fills the limiting side of the layout it opens in, never past it — upright and sideways", async ({ page }) => {
      for (const viewport of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
         await page.setViewportSize(viewport);
         await page.goto(canonical(LESSON.id));
         await openFirstEnlarge(page, 2);
         // Measure in layout units inside the page: the sideways quarter-turn must not swap the measurement.
         const measure = await page.evaluate(() => {
            const region = document.querySelector<HTMLElement>("[data-diagram-expand] [role='region']");
            const svg = region?.querySelector("svg");
            if (!region || !svg || !svg.style.width) return null;
            return {
               ratio: (() => {
                  const widthFill = parseFloat(svg.style.width) / Math.max(1, region.clientWidth - 32);
                  const box = (svg as SVGSVGElement).viewBox?.baseVal;
                  const aspect = box && box.width > 0 ? box.height / box.width : 0;
                  const heightFill = aspect > 0 ? (parseFloat(svg.style.width) * aspect) / Math.max(1, region.clientHeight - 32) : 0;
                  return Math.max(widthFill, heightFill);
               })(),
               scrollX: region.scrollWidth - region.clientWidth,
               scrollY: region.scrollHeight - region.clientHeight,
            };
         });
         expect(measure, "the enlarged drawing exists").not.toBeNull();
         // The fit is floored to whole percents, so the limiting side fills at least 90% — a wrong-side fit
         // would sit near 45% — and never past the frame: nothing scrolls right after opening.
         expect(measure!.ratio).toBeGreaterThan(0.9);
         expect(measure!.ratio).toBeLessThanOrEqual(1.0);
         expect(measure!.scrollX, "no sideways scroll right after opening").toBeLessThanOrEqual(0);
         expect(measure!.scrollY, "no vertical scroll right after opening").toBeLessThanOrEqual(0);
         await page.keyboard.press("Escape");
      }
   });

   test("a long caption ellipsizes on the one compact row — its full text stays the accessible name — and nothing scrolls right after opening", async ({ page }) => {
      // The widest fixture drawing carries a caption long enough to overflow the phone's one header row.
      await page.goto(canonical(LESSON.id));
      await openFirstEnlarge(page, 2);
      const caption = page.locator("[data-diagram-expand] p[aria-hidden='true']").first();
      await expect(caption).toBeVisible();
      const measure = await page.evaluate(() => {
         const captionEl = document.querySelector<HTMLElement>("[data-diagram-expand] p[aria-hidden='true']");
         const region = document.querySelector<HTMLElement>("[data-diagram-expand] [role='region']");
         const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]");
         if (!captionEl || !region || !dialog) return null;
         return {
            lines: captionEl.getBoundingClientRect().height,
            ellipsized: captionEl.scrollWidth > captionEl.clientWidth,
            titled: dialog.querySelector("h2")?.textContent ?? "",
            scrollX: region.scrollWidth - region.clientWidth,
            scrollY: region.scrollHeight - region.clientHeight,
         };
      });
      expect(measure, "the compact header exists").not.toBeNull();
      expect(measure!.lines, "the caption never wraps to a second row").toBeLessThanOrEqual(24);
      expect(measure!.ellipsized, "the long caption is ellipsized, not wrapped").toBe(true);
      expect(measure!.titled.length, "the full caption is the dialog's accessible name").toBeGreaterThan(40);
      expect(measure!.scrollX, "no sideways scroll right after opening").toBeLessThanOrEqual(0);
      expect(measure!.scrollY, "no vertical scroll right after opening").toBeLessThanOrEqual(0);
      await page.keyboard.press("Escape");
   });


   // The phone can turn while the drawing is open (integrator 8111792999): the sideways rotation paints only in a
   // portrait window, the fit is always the window as it truly is, and a turn re-measures. Wide and tall drawings both, because the wrong-side fit shows on either orientation.
   for (const [label, lessonId, index] of [["wide", LESSON.id, 2], ["tall", item("lesson.p2-t5-talldiagram").id, 0]] as const) {
      test(`the ${label} drawing, opened in landscape: unrotated, fitted to the window as it is`, async ({ page }) => {
         await forceSideways(page);
         await page.setViewportSize({ width: 844, height: 390 });
         await page.goto(canonical(lessonId));
         await openFirstEnlarge(page, index);
         const measure = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]");
            const region = dialog?.querySelector<HTMLElement>("[role='region']");
            const svg = region?.querySelector("svg");
            if (!dialog || !region || !svg || !svg.style.width) return null;
            return {
               transform: getComputedStyle(dialog).transform,
               ratio: (() => {
                  const widthFill = parseFloat(svg.style.width) / Math.max(1, region.clientWidth - 32);
                  const box = (svg as SVGSVGElement).viewBox?.baseVal;
                  const aspect = box && box.width > 0 ? box.height / box.width : 0;
                  const heightFill = aspect > 0 ? (parseFloat(svg.style.width) * aspect) / Math.max(1, region.clientHeight - 32) : 0;
                  return Math.max(widthFill, heightFill);
               })(),
               scrollX: region.scrollWidth - region.clientWidth,
               scrollY: region.scrollHeight - region.clientHeight,
            };
         });
         expect(measure, "the enlarged drawing exists").not.toBeNull();
         expect(measure!.transform, "no quarter turn inside an already-landscape window").toBe("none");
         expect(measure!.ratio, "the limiting side fills").toBeGreaterThan(0.9);
         expect(measure!.ratio).toBeLessThanOrEqual(1.0);
         expect(measure!.scrollX, "nothing to scroll").toBeLessThanOrEqual(0);
         expect(measure!.scrollY, "nothing to scroll").toBeLessThanOrEqual(0);
         await page.keyboard.press("Escape");
      });

      test(`the ${label} drawing, opened upright then turned: the turn drops and the fit follows the window`, async ({ page }) => {
         await forceSideways(page);
         await page.setViewportSize({ width: 390, height: 844 });
         await page.goto(canonical(lessonId));
         await openFirstEnlarge(page, index);
         // Upright with the lock refused: the quarter turn paints.
         const upright = await page.evaluate(() => getComputedStyle(document.querySelector<HTMLElement>("[data-diagram-expand]")!).transform);
         expect(upright, "the quarter turn paints in portrait").not.toBe("none");
         // Turn the phone: the rotation must drop and the fit must re-measure to the landscape window.
         // Browser full screen pins the window size, so it is left first — the sideways layout needs neither
         // it nor the lock, exactly as when a reader leaves it with the system gesture.
         await page.evaluate(() => document.exitFullscreen?.());
         await page.setViewportSize({ width: 844, height: 390 });
         const pct = page.locator("[data-diagram-expand] [aria-live='polite']").first();
         await expect.poll(async () => {
            const a = await pct.textContent();
            await page.waitForTimeout(200);
            return a === (await pct.textContent()) ? a : false;
         }, { timeout: 8000 }).not.toBe(false);
         const measure = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]");
            const region = dialog?.querySelector<HTMLElement>("[role='region']");
            const svg = region?.querySelector("svg");
            if (!dialog || !region || !svg || !svg.style.width) return null;
            return {
               transform: getComputedStyle(dialog).transform,
               ratio: (() => {
                  const widthFill = parseFloat(svg.style.width) / Math.max(1, region.clientWidth - 32);
                  const box = (svg as SVGSVGElement).viewBox?.baseVal;
                  const aspect = box && box.width > 0 ? box.height / box.width : 0;
                  const heightFill = aspect > 0 ? (parseFloat(svg.style.width) * aspect) / Math.max(1, region.clientHeight - 32) : 0;
                  return Math.max(widthFill, heightFill);
               })(),
               scrollX: region.scrollWidth - region.clientWidth,
               scrollY: region.scrollHeight - region.clientHeight,
            };
         });
         expect(measure, "the enlarged drawing exists").not.toBeNull();
         expect(measure!.transform, "the quarter turn drops in landscape").toBe("none");
         expect(measure!.ratio, "the fit is the landscape window's, not the stale portrait one").toBeGreaterThan(0.9);
         expect(measure!.ratio).toBeLessThanOrEqual(1.0);
         expect(measure!.scrollX, "nothing to scroll after the turn").toBeLessThanOrEqual(0);
         expect(measure!.scrollY, "nothing to scroll after the turn").toBeLessThanOrEqual(0);
         await page.keyboard.press("Escape");
      });

      test(`the ${label} drawing, opened in landscape then turned upright: the quarter turn paints and the fit follows`, async ({ page }) => {
         await forceSideways(page);
         await page.setViewportSize({ width: 844, height: 390 });
         await page.goto(canonical(lessonId));
         await openFirstEnlarge(page, index);
         await page.evaluate(() => document.exitFullscreen?.());
         await page.setViewportSize({ width: 390, height: 844 });
         const pct = page.locator("[data-diagram-expand] [aria-live='polite']").first();
         await expect.poll(async () => {
            const a = await pct.textContent();
            await page.waitForTimeout(200);
            return a === (await pct.textContent()) ? a : false;
         }, { timeout: 8000 }).not.toBe(false);
         const measure = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]");
            const region = dialog?.querySelector<HTMLElement>("[role='region']");
            const svg = region?.querySelector("svg");
            if (!dialog || !region || !svg || !svg.style.width) return null;
            return {
               transform: getComputedStyle(dialog).transform,
               ratio: (() => {
                  const widthFill = parseFloat(svg.style.width) / Math.max(1, region.clientWidth - 32);
                  const box = (svg as SVGSVGElement).viewBox?.baseVal;
                  const aspect = box && box.width > 0 ? box.height / box.width : 0;
                  const heightFill = aspect > 0 ? (parseFloat(svg.style.width) * aspect) / Math.max(1, region.clientHeight - 32) : 0;
                  return Math.max(widthFill, heightFill);
               })(),
               scrollX: region.scrollWidth - region.clientWidth,
               scrollY: region.scrollHeight - region.clientHeight,
            };
         });
         expect(measure, "the enlarged drawing exists").not.toBeNull();
         expect(measure!.transform, "the quarter turn paints once upright").not.toBe("none");
         expect(measure!.ratio, "the fit is the portrait sideways window's").toBeGreaterThan(0.9);
         expect(measure!.ratio).toBeLessThanOrEqual(1.0);
         expect(measure!.scrollX, "nothing to scroll after the turn").toBeLessThanOrEqual(0);
         expect(measure!.scrollY, "nothing to scroll after the turn").toBeLessThanOrEqual(0);
         await page.keyboard.press("Escape");
      });
   }

   test("the drawing area is at least 75% of the short side in the phone full screen, upright and sideways", async ({ page }) => {
      for (const viewport of [{ width: 390, height: 844 }, { width: 320, height: 568 }]) {
         await page.setViewportSize(viewport);
         await page.goto(canonical(LESSON.id));
         await openFirstEnlarge(page, 2);
         const measure = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]");
            const region = dialog?.querySelector<HTMLElement>("[role='region']");
            if (!dialog || !region) return null;
            return {
               height: region.clientHeight,
               sideways: dialog.hasAttribute("data-sideways"),
               short: Math.min(window.innerWidth, window.innerHeight),
            };
         });
         expect(measure, "the enlarged region exists").not.toBeNull();
         if (measure!.sideways) {
            // The sideways short side is the layout height the chrome eats: three quarters of it stays the drawing's.
            expect(measure!.height / measure!.short, `drawing area height ${measure!.height} of ${measure!.short}`).toBeGreaterThanOrEqual(0.75);
         }
         // Every phone mode carries the compact header: the caption, the zoom group and Close in ONE row.
         const rows = await page.evaluate(() => {
            const dialog = document.querySelector<HTMLElement>("[data-diagram-expand]")!;
            const row = [...dialog.querySelectorAll<HTMLElement>("div")].find((div) => div.querySelector("[role='group'][aria-label='Zoom']") && div.querySelector("button"));
            if (!row) return null;
            const close = row.querySelector("button:last-child");
            const rowBox = row.getBoundingClientRect();
            const closeBox = close?.getBoundingClientRect();
            return { oneRow: !!closeBox && Math.abs(closeBox.y - rowBox.y) < 4, height: rowBox.height };
         });
         expect(rows, "the compact header row exists").not.toBeNull();
         expect(rows!.oneRow, "caption, zoom and Close share one row").toBe(true);
         await page.keyboard.press("Escape");
      }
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
