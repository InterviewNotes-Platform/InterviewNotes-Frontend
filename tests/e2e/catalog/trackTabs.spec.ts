import type { Page } from "@playwright/test";
import { canonical, expect, item, test, track } from "./harness";

// FE-3 §6.1, AC-8: the Track tab bar on /tracks, a Track page and the reader.
const CURRICULUM = track("p2-t4-curriculum");
const LEVELS = track("behavioral-interview-preparation");
const LESSON = item("lesson.p2-t4-foundations");

const tabs = (page: Page) => page.getByRole("navigation", { name: "Tracks", exact: true });
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
// Whether the current tab is wholly inside the row that scrolls it.
const currentInView = (page: Page) =>
   tabs(page)
      .locator("[aria-current]")
      .evaluate((link) => {
         const own = link.getBoundingClientRect();
         const row = link.closest("ul")!.getBoundingClientRect();
         return own.left >= row.left - 1 && own.right <= row.right + 1;
      });

test("each tab is a plain link named by the full Track title, and only the current one is marked", async ({ page }) => {
   await page.goto("/tracks");
   await expect(tabs(page).locator("[aria-current]")).toHaveCount(0);
   const link = tabs(page).getByRole("link", { name: LEVELS.title, exact: true });
   await expect(link).toHaveAttribute("href", canonical(LEVELS.id));
   await expect(link).toHaveText("Behavioral");

   await link.click();
   await expect(page).toHaveURL(canonical(LEVELS.id));
   await expect(tabs(page).locator("[aria-current]")).toHaveCount(1);
   await expect(tabs(page).getByRole("link", { name: LEVELS.title, exact: true })).toHaveAttribute("aria-current", "page");
});

test("in the reader the current Track is marked as the section, and the tab leads back to it", async ({ page }) => {
   await page.goto(canonical(LESSON.id));
   const current = tabs(page).locator("[aria-current]");
   await expect(current).toHaveAccessibleName(CURRICULUM.title);
   await expect(current).toHaveAttribute("aria-current", "true");
   await current.click();
   await expect(page).toHaveURL(canonical(CURRICULUM.id));
});

for (const width of [390, 768, 1440]) {
   test(`at ${width} the current tab is visible on load and nothing overflows the page`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(canonical(CURRICULUM.id));
      await expect.poll(() => currentInView(page)).toBe(true);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
      expect(await overflows(page)).toBe(false);
      expect((await tabs(page).locator("[aria-current]").boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await tabs(page).locator("ul").evaluate((row) => getComputedStyle(row).scrollBehavior)).toBe("auto");
   });
}

for (const scheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test(`FE-3R tinted pills are visibly tinted and readable in ${scheme} at ${width}`, async ({ page }) => {
         await page.setViewportSize({ width, height: 900 });
         await page.emulateMedia({ colorScheme: scheme });
         await page.goto("/tracks");
         const inactiveFacts = await tabs(page).evaluate((nav) => {
            const links = [...nav.querySelectorAll<HTMLAnchorElement>("a")];
            const inactive = links.find((link) => link.getAttribute("href") === "/tracks/behavioral-interview-preparation")!;
            const style = getComputedStyle(inactive);
            return {
               background: style.backgroundColor,
               borderRadius: style.borderRadius,
               color: style.color,
               icons: nav.querySelectorAll("[data-slot=track-icon] svg").length,
               links: links.length,
            };
         });

         await page.goto(canonical(LEVELS.id));
         const facts = await tabs(page).evaluate((nav) => {
            const current = nav.querySelector<HTMLAnchorElement>("[aria-current]")!;
            const style = getComputedStyle(current);
            return {
               current: {
                  background: style.backgroundColor,
                  borderRadius: style.borderRadius,
                  boxShadow: style.boxShadow,
                  color: style.color,
                  fontWeight: Number(style.fontWeight),
               },
            };
         });

         expect(inactiveFacts.icons).toBe(inactiveFacts.links);
         expect(parseFloat(facts.current.borderRadius)).toBeGreaterThanOrEqual(20);
         expect(parseFloat(inactiveFacts.borderRadius)).toBeGreaterThanOrEqual(20);
         expect(facts.current.fontWeight).toBeGreaterThanOrEqual(600);
         expect(facts.current.boxShadow).not.toBe("none");
         if (scheme === "light") {
            expect(facts.current.background).toBe("rgb(217, 103, 154)");
            expect(facts.current.color).toBe("rgb(28, 25, 21)");
            expect(inactiveFacts.background).toBe("rgb(248, 228, 238)");
            expect(inactiveFacts.color).toBe("rgb(160, 53, 100)");
         } else {
            expect(facts.current.background).toBe("rgb(217, 103, 154)");
            expect(facts.current.color).toBe("rgb(18, 16, 13)");
            expect(inactiveFacts.background).toBe("rgb(53, 25, 42)");
            expect(inactiveFacts.color).toBe("rgb(240, 163, 198)");
         }
         expect(await overflows(page)).toBe(false);
         await page.screenshot({ path: `test-results/track-tabs-${scheme}-${width}.png` });
      });
   }
}
