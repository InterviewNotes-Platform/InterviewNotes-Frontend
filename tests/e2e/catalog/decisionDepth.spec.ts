import { canonical, expect, item, test } from "./harness";

/**
 * VT-1 P9 (specs#479 comment 8106979735): the decision-cards depth switch in the reader, driven by the
 * synthetic fixture payload of `problem.catalog-e2e-interaction`, which is clearly provisional and
 * carries no real design content. Essentials shows the first card, Standard the first three, All every
 * card; the switch sits above the first card and after the last one, the two in step; picking more from
 * the bottom keeps the reader's place, picking fewer brings the bottom switch to the middle of the screen.
 */
const INTERACTION = item("problem.catalog-e2e-interaction");
const FLOWSCALE = item("problem.catalog-e2e-flowscale");
const route = canonical(INTERACTION.id);

// The pins mean the request lane where the decisions live with every part visible; Reference keeps the
// depth control from hiding anything, exactly as the sibling interaction spec arranges it.
test.beforeEach(async ({ page }) => {
   await page.addInitScript(() => {
      try {
         window.localStorage.setItem("in-depth", "reference");
      } catch {
         // Storage can be refused; the pins then see Essentials instead, which is not what they mean.
      }
   });
});

async function gotoCards(page: import("@playwright/test").Page, target: string) {
   await page.goto(target);
   const follow = page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Follow a request" });
   try {
      await follow.waitFor({ state: "visible", timeout: 10_000 });
      await follow.press("Enter");
      await expect(follow).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
   } catch {
      // No lanes on this item: the core view is the only view.
   }
   await expect(page.getByText("Decisions in this design")).toBeVisible();
}

test.describe("the decision-cards depth switch (VT-1 P9)", () => {
   test.beforeEach(async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
   });

   test("Essentials is the default: the first card only, the hidden count named, both switches in step", async ({ page }) => {
      await gotoCards(page, route);
      const switches = page.locator("[data-decision-tier-switch]");
      await expect(switches).toHaveCount(2);
      // Above the first card and after the last one: the top switch precedes the first card, the bottom follows it.
      const order = await page.evaluate(() => {
         const top = document.querySelector('[data-decision-tier-switch="top"]');
         const bottom = document.querySelector('[data-decision-tier-switch="bottom"]');
         const cards = Array.from(document.querySelectorAll("[data-decision-card]"));
         if (!top || !bottom || cards.length === 0) return null;
         return {
            topBeforeFirst: top.compareDocumentPosition(cards[0]) === Node.DOCUMENT_POSITION_FOLLOWING,
            bottomAfterLast: cards[cards.length - 1].compareDocumentPosition(bottom) === Node.DOCUMENT_POSITION_FOLLOWING,
         };
      });
      expect(order?.topBeforeFirst, "the top switch sits above the first card").toBe(true);
      expect(order?.bottomAfterLast, "the bottom switch sits after the last card").toBe(true);
      await expect(page.locator("[data-decision-card]")).toHaveCount(1);
      await expect(page.locator("[data-decision-hidden-count]")).toHaveText("4 more decisions. Choose Standard or All, here or at the top.");
      for (const group of await switches.all()) {
         await expect(group.getByRole("button", { name: "Essentials" })).toHaveAttribute("aria-pressed", "true");
         await expect(group.getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "false");
         await expect(group.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "false");
      }
      // The card carries the comparison inline, the decision as the question.
      const card = page.locator("[data-decision-card]").first();
      await expect(card.getByRole("button", { name: "Synthetic admission control" })).toBeVisible();
      await expect(card.getByText("Used here", { exact: true })).toBeVisible();
      await expect(card.getByText("Pick it when")).toBeVisible();
   });

   test("Standard from the top switch shows the first three cards and both switches move together", async ({ page }) => {
      await gotoCards(page, route);
      const top = page.locator('[data-decision-tier-switch="top"]');
      await top.getByRole("button", { name: "Standard" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(3);
      await expect(page.locator("[data-decision-hidden-count]")).toHaveText("2 more decisions. Choose Standard or All, here or at the top.");
      // In step: the bottom switch reads Standard too.
      const bottom = page.locator('[data-decision-tier-switch="bottom"]');
      await expect(bottom.getByRole("button", { name: "Standard" })).toHaveAttribute("aria-pressed", "true");
      await expect(bottom.getByRole("button", { name: "Essentials" })).toHaveAttribute("aria-pressed", "false");
      // The authored order: admission, retries, storage.
      const titles = await page.locator("[data-decision-card] > button").allTextContents();
      expect(titles).toEqual(["Synthetic admission control", "Synthetic retry policy", "Synthetic state storage"]);
   });

   test("All shows every card and the hidden count is gone", async ({ page }) => {
      await gotoCards(page, route);
      await page.locator('[data-decision-tier-switch="top"]').getByRole("button", { name: "All" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(5);
      await expect(page.locator("[data-decision-hidden-count]")).toHaveCount(0);
   });

   test("picking more from the bottom switch keeps the reader's place: nothing above moves, the first new card starts where the switch was", async ({ page }) => {
      await gotoCards(page, route);
      const bottom = page.locator('[data-decision-tier-switch="bottom"]');
      await bottom.scrollIntoViewIfNeeded();
      const before = await page.evaluate(() => {
         const card = document.querySelector("[data-decision-card]")!.getBoundingClientRect();
         const sw = document.querySelector('[data-decision-tier-switch="bottom"]')!.getBoundingClientRect();
         return { cardTop: card.top, switchTop: sw.top, scrollY: window.scrollY };
      });
      await bottom.getByRole("button", { name: "Standard" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(3);
      const after = await page.evaluate(() => {
         const cards = Array.from(document.querySelectorAll("[data-decision-card]"));
         return {
            firstTop: cards[0].getBoundingClientRect().top,
            firstNewTop: cards[1].getBoundingClientRect().top,
            scrollY: window.scrollY,
         };
      });
      expect(after.scrollY, "the page itself does not scroll").toBe(before.scrollY);
      expect(Math.abs(after.firstTop - before.cardTop), "the card already read does not move").toBeLessThanOrEqual(1);
      // The first new card starts where the switch was, within a line of tolerance for the gap rows.
      expect(Math.abs(after.firstNewTop - before.switchTop), "the first new card starts where the switch was").toBeLessThanOrEqual(24);
   });

   test("picking fewer from the bottom switch brings that switch to the middle of the screen", async ({ page }) => {
      await gotoCards(page, route);
      // Open everything first, scroll the bottom switch into view, then cut back to Essentials.
      await page.locator('[data-decision-tier-switch="top"]').getByRole("button", { name: "All" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(5);
      const bottom = page.locator('[data-decision-tier-switch="bottom"]');
      await bottom.scrollIntoViewIfNeeded();
      await bottom.getByRole("button", { name: "Essentials" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(1);
      // Wait for the scroll to settle, then the switch's centre is the screen's middle band.
      await page.waitForTimeout(700);
      const measure = await page.evaluate(() => {
         const rect = document.querySelector('[data-decision-tier-switch="bottom"]')!.getBoundingClientRect();
         return { centre: rect.top + rect.height / 2, middle: window.innerHeight / 2 };
      });
      expect(Math.abs(measure.centre - measure.middle), "the bottom switch sits in the middle of the screen").toBeLessThanOrEqual(120);
   });

   test("keyboard: the switch choices take focus and Enter picks, in both light and dark at desktop and 390 px", async ({ page }) => {
      for (const colorScheme of ["light", "dark"] as const) {
         for (const width of [1440, 390] as const) {
            await page.emulateMedia({ colorScheme });
            await page.setViewportSize({ width, height: 900 });
            await gotoCards(page, route);
            const choice = page.locator('[data-decision-tier-switch="top"]').getByRole("button", { name: "All" });
            await choice.focus();
            await expect(choice).toBeFocused();
            await page.keyboard.press("Enter");
            await expect(page.locator("[data-decision-card]")).toHaveCount(5);
            await expect(choice).toHaveAttribute("aria-pressed", "true");
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            expect(overflow, `no sideways scroll at ${width} ${colorScheme}`).toBeLessThanOrEqual(0);
            // Reset for the next round.
            await page.evaluate(() => window.localStorage.removeItem("in-depth"));
         }
      }
   });

   test("reduced motion: the fewer-pick still centres the bottom switch, instantly", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await gotoCards(page, route);
      await page.locator('[data-decision-tier-switch="top"]').getByRole("button", { name: "All" }).click();
      const bottom = page.locator('[data-decision-tier-switch="bottom"]');
      await bottom.scrollIntoViewIfNeeded();
      await bottom.getByRole("button", { name: "Essentials" }).click();
      await expect(page.locator("[data-decision-card]")).toHaveCount(1);
      // Instant: no settle wait — the measurement is taken immediately.
      const measure = await page.evaluate(() => {
         const rect = document.querySelector('[data-decision-tier-switch="bottom"]')!.getBoundingClientRect();
         return { centre: rect.top + rect.height / 2, middle: window.innerHeight / 2 };
      });
      expect(Math.abs(measure.centre - measure.middle), "the bottom switch sits in the middle of the screen").toBeLessThanOrEqual(120);
   });

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [1440, 390] as const) {
      test(`visual evidence: the decision cards at ${width} ${colorScheme}`, async ({ page }, testInfo) => {
         await page.emulateMedia({ colorScheme });
         await page.setViewportSize({ width, height: 900 });
         await gotoCards(page, route);
         // Standard: three cards, both switches and the hidden count on screen together.
         await page.locator('[data-decision-tier-switch="top"]').getByRole("button", { name: "Standard" }).click();
         await expect(page.locator("[data-decision-card]")).toHaveCount(3);
         const block = page.locator("[data-flow-decisions]");
         await block.scrollIntoViewIfNeeded();
         await page.screenshot({ path: testInfo.outputPath(`decision-cards-${width}-${colorScheme}.png`) });
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow, "no sideways scroll").toBeLessThanOrEqual(0);
      });
   }
}

   test("a one-card design renders no switch: it would change nothing", async ({ page }) => {
      await gotoCards(page, canonical(FLOWSCALE.id));
      await expect(page.locator("[data-decision-card]")).toHaveCount(1);
      await expect(page.locator("[data-decision-tier-switch]")).toHaveCount(0);
      await expect(page.locator("[data-decision-hidden-count]")).toHaveCount(0);
   });
});
