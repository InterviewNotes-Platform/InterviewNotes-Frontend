import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { canonical, expect, item, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

// FE-3 §5.2: the homepage's Continue card, on the build that has the Prepare flag on and the item-state double as its API.
const LESSON = item("lesson.p3-seq-one");
const card = (page: Page) => page.getByRole("region", { name: "Continue learning" });
const indexReads = (urls: string[]) => urls.filter((url) => new URL(url).pathname === "/api/search-index");

test.use({ baseURL: READER_ORIGIN });

/** The learner's recent list, answered for this page only, so tests running beside this one cannot change it. */
const list = (ids: string[], completedAt: string | null) => ({
   headers: { "access-control-allow-origin": "*" },
   json: {
      items: ids.map((id) => ({ content_id: id, completed_at: completedAt, last_visited_at: "2026-01-02T00:00:00Z", bookmarked_at: null, note: null, version: 1 })),
      total: ids.length,
      limit: 100,
      offset: 0,
   },
});
const visited = async (page: Page, ids: string[], completed: string[] = []) => {
   await page.route(`${ITEM_API_ORIGIN}/me/prep/item-state/recent**`, (route) => route.fulfill(list(ids, null)));
   await page.route(`${ITEM_API_ORIGIN}/me/prep/item-state/completed**`, (route) => route.fulfill(list(completed, "2026-01-02T00:00:00Z")));
};

test.describe("signed in", () => {
   test.use({ identity: "unentitled" });

   for (const width of [390, 768, 1440]) {
      test(`${width}: offers the last visited Lesson between the hero and the Tracks, with no axe violation`, async ({ page }) => {
         await page.setViewportSize({ width, height: 900 });
         await visited(page, [LESSON.id]);
         await page.goto("/");
         await expect(card(page).getByRole("heading", { name: LESSON.title })).toBeVisible();
         await expect(card(page).getByRole("link", { name: "Continue reading" })).toHaveAttribute("href", canonical(LESSON.id));
         await expect(card(page).getByRole("progressbar", { name: "Track progress" })).toHaveAttribute("aria-valuetext", /^0 of \d+ steps completed$/);
         const hero = (await page.locator("section[aria-labelledby='home-heading']").boundingBox())!;
         const own = (await card(page).boundingBox())!;
         expect(own.y).toBeGreaterThanOrEqual(hero.y + hero.height - 1);
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
         const { violations } = await new AxeBuilder({ page }).include("[aria-label='Continue learning']").analyze();
         expect(violations).toEqual([]);
      });
   }

   test("is absent for a learner with nothing visited", async ({ page }) => {
      await visited(page, []);
      await page.goto("/");
      // The Track cards' percentages read the index after load; let it finish.
      await page.waitForLoadState("networkidle");
      await expect(page.locator("[data-continue-pending]")).toHaveCount(0);
      await expect(card(page)).toHaveCount(0);
   });
});

test.describe("the Track cards", () => {
   test.use({ identity: "unentitled" });

   for (const width of [390, 768, 1440]) {
      // FE-3 §5.3: a bar with "n of m done", in the card's own action row.
      test(`${width}: progress arrives as "n of m done" without growing a card`, async ({ page }) => {
         await page.setViewportSize({ width, height: 900 });
         let release = () => {};
         const held = new Promise<void>((resolve) => (release = resolve));
         await visited(page, []);
         await page.route(`${ITEM_API_ORIGIN}/me/prep/item-state/completed**`, async (route) => {
            await held;
            await route.fulfill(list([LESSON.id], "2026-01-02T00:00:00Z"));
         });
         await page.goto("/");
         const cards = page.locator("li > a[data-track]");
         await expect(cards.first()).toBeVisible();
         const heights = () => cards.evaluateAll((links) => links.map((link) => (link as HTMLElement).offsetHeight));
         const before = await heights();
         release();
         const progress = page.locator('[data-slot="card-progress"]');
         await expect(progress.first()).toHaveText(/^\d+ of \d+ done$/);
         expect(await heights()).toEqual(before);
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
      });
   }
});

test("a signed-out visitor gets no card and no index read", async ({ page }) => {
   const urls: string[] = [];
   page.on("request", (request) => urls.push(request.url()));
   await page.goto("/");
   await page.waitForLoadState("networkidle");
   await expect(card(page)).toHaveCount(0);
   expect(indexReads(urls)).toEqual([]);
   expect(urls.filter((url) => url.startsWith(ITEM_API_ORIGIN))).toEqual([]);
});
