import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { canonical, expect, item, test, track } from "./harness";

// The phone's one menu (spec §5.6, design check 2026-12-27): Home, Learn, Practice, Progress and Account,
// on the same pages as before. Search stays in the phone header.
const CURRICULUM = track("p2-t4-curriculum");
const LESSON = item("lesson.p2-t4-foundations");
const bar = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const PAGES = ["/tracks", canonical(CURRICULUM.id), `${canonical(CURRICULUM.id)}/modules/${CURRICULUM.modules[0].key}`];

test.describe("at 390", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   for (const path of PAGES) {
      test(`${path}: five tabs with the menu's links, the Learn mark, and no axe violation`, async ({ page }) => {
         await page.goto(path);
         // The Account tab resolves with the sign-in check: wait for it before reading the list.
         await expect(bar(page).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/login");
         expect(
            await bar(page)
               .getByRole("link")
               .evaluateAll((links) => links.map((link) => [link.textContent, link.getAttribute("href")])),
         ).toEqual([
            ["Home", "/"],
            ["Learn", "/tracks"],
            ["Practice", "/practice"],
            ["Progress", "/progress"],
            ["Account", "/login"],
         ]);
         await expect(bar(page).getByRole("link", { name: "Learn" })).toHaveAttribute("aria-current", "page");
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

   test("carries no Search tab: Search stays in the phone header and opens the palette there", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(bar(page).getByRole("button", { name: "Search" })).toHaveCount(0);
      const search = page.getByRole("banner").getByRole("button", { name: /search/i });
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
