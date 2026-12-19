import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { canonical, expect, item, test, track } from "./harness";

// FE-3 §8.4: the phone's section bar, on the Track pages only.
const CURRICULUM = track("p2-t4-curriculum");
const LESSON = item("lesson.p2-t4-foundations");
const bar = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const PAGES = ["/tracks", canonical(CURRICULUM.id), `${canonical(CURRICULUM.id)}/modules/${CURRICULUM.modules[0].key}`];

test.describe("at 390", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   for (const path of PAGES) {
      test(`${path}: three tabs that cover nothing, with no axe violation`, async ({ page }) => {
         await page.goto(path);
         await expect(bar(page).getByRole("link", { name: "Tracks" })).toHaveAttribute("aria-current", "page");
         for (const tab of await bar(page).locator("a, button").all()) {
            expect((await tab.boundingBox())!.height).toBeGreaterThanOrEqual(44);
         }
         await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
         const footer = (await page.getByRole("contentinfo").boundingBox())!;
         expect(footer.y + footer.height).toBeLessThanOrEqual((await bar(page).boundingBox())!.y + 1);
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
         const { violations } = await new AxeBuilder({ page }).include("[data-bottom-tabs]").analyze();
         expect(violations).toEqual([]);
      });
   }

   test("Search opens the palette and Escape returns to the tab", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      const search = bar(page).getByRole("button", { name: "Search" });
      await search.click();
      await expect(page.getByRole("combobox", { name: "Search the library" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(search).toBeFocused();
   });

   test("is not on a Lesson, the homepage or Knowledge", async ({ page }) => {
      for (const path of [canonical(LESSON.id), "/", "/knowledge"]) {
         await page.goto(path);
         await expect(bar(page)).toHaveCount(0);
      }
   });
});

test("is hidden from 768", async ({ page }) => {
   await page.setViewportSize({ width: 768, height: 1024 });
   await page.goto(canonical(CURRICULUM.id));
   await expect(bar(page)).toBeHidden();
});
