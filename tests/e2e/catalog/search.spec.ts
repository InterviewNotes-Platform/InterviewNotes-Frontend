import AxeBuilder from "@axe-core/playwright";
import { test as plain, type Page } from "@playwright/test";
import { CANARY, canonical, expect, expectNoCanary, item, test, track } from "./harness";

// FE-3 §8.1, AC-15 to AC-17: the search palette and its public index.
const CURRICULUM = track("p2-t4-curriculum");
const LESSON = item("lesson.p2-t4-foundations");
const PREMIUM = item("lesson.p2-t4-premium-depth");

const trigger = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Search the library" });
const input = (page: Page) => page.getByRole("combobox", { name: "Search the library" });
const results = (page: Page) => page.getByRole("listbox", { name: "Results" });
const indexReads = (page: Page) => {
   const reads: string[] = [];
   page.on("request", (request) => new URL(request.url()).pathname === "/api/search-index" && reads.push(request.url()));
   return reads;
};

test("the index is public metadata only, and the same signed in or out", async ({ request, page }) => {
   const response = await request.get("/api/search-index");
   expect(response.status()).toBe(200);
   expect(response.headers()["cache-control"]).toBe("no-store");
   expect(response.headers()["set-cookie"]).toBeUndefined();
   const text = await response.text();
   expect(text).not.toContain(CANARY);
   const index = JSON.parse(text) as { items: Record<string, unknown>[] };
   for (const row of index.items) {
      expect(Object.keys(row).sort()).toEqual(["access", "content_id", "href", "placements", "slug", "summary", "tags", "title", "type"]);
   }
   const ids = index.items.map((row) => row.content_id);
   expect(new Set(ids).size, "an item is listed twice").toBe(ids.length);
   await page.goto(canonical(CURRICULUM.id));
   expect(await page.evaluate(async () => (await fetch("/api/search-index")).text())).toBe(text);
});

test("nothing is fetched until the palette opens, and then once", async ({ page }) => {
   const reads = indexReads(page);
   await page.goto("/");
   await page.waitForLoadState("networkidle");
   expect(reads).toEqual([]);
   for (let round = 0; round < 2; round++) {
      await trigger(page).click();
      await expect(results(page)).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(input(page)).toHaveCount(0);
   }
   expect(reads).toHaveLength(1);
});

test("⌘K or Ctrl+K opens it, Escape returns focus, and the page behind is inert", async ({ page }) => {
   await page.goto(canonical(CURRICULUM.id));
   const before = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Tracks" });
   for (const chord of ["Meta+k", "Control+k"]) {
      await before.focus();
      await page.keyboard.press(chord);
      await expect(input(page)).toBeFocused();
      expect(await page.locator("#main-content").evaluate((el) => el.closest("[inert]") !== null)).toBe(true);
      await page.keyboard.press("Escape");
      await expect(before).toBeFocused();
   }
});

test("search, choose with the keyboard and open the item's one route", async ({ page, traffic }) => {
   const route = canonical(CURRICULUM.id);
   await page.goto(route);
   await trigger(page).click();
   await input(page).fill(PREMIUM.title);
   const option = results(page).getByRole("option", { name: new RegExp(PREMIUM.title) }).first();
   await expect(option).toHaveAttribute("href", canonical(PREMIUM.id));
   await expect(option).toContainText("Premium");
   await expect(option).toContainText(`${CURRICULUM.title} · Module 2 · Lesson`);
   await expectNoCanary(page, traffic, route, "signed-out");

   await input(page).fill(LESSON.title);
   await expect(input(page)).toHaveAttribute("aria-activedescendant", /option-0$/);
   await page.keyboard.press("Enter");
   await expect(page).toHaveURL(canonical(LESSON.id));
   await expect(input(page)).toHaveCount(0);
});

test("This Track only narrows to the Track the palette was opened from, and no match says so", async ({ page }) => {
   await page.goto(canonical(CURRICULUM.id));
   await trigger(page).click();
   await input(page).fill("a");
   const narrow = page.getByRole("button", { name: "This Track only" });
   await narrow.click();
   await expect(narrow).toHaveAttribute("aria-pressed", "true");
   for (const option of await results(page).getByRole("option").all()) await expect(option).toContainText(CURRICULUM.title);

   await input(page).fill("zzzz-nothing");
   await expect(page.getByRole("dialog").getByText('No matches for "zzzz-nothing".', { exact: false })).toBeVisible();
});

// The plain Playwright test: aborting a chunk is expected to log errors, which the catalog harness rejects.
plain("a palette that cannot load says so in the dialog, and Try again recovers", async ({ page }) => {
   const errors: string[] = [];
   page.on("pageerror", (error) => errors.push(error.message));
   await page.goto(canonical(CURRICULUM.id));
   await page.waitForLoadState("networkidle");
   // Nothing but the palette's own code is left to load.
   await page.route("**/_next/static/**/*.js", (route) => route.abort());
   await trigger(page).click();
   await expect(page.getByRole("dialog").getByRole("alert")).toContainText("Search isn't available right now.");
   await page.unroute("**/_next/static/**/*.js");
   await page.getByRole("button", { name: "Try again" }).click();
   await expect(input(page)).toBeFocused();
   expect(errors).toEqual([]);
});

for (const [width, height] of [
   [390, 844],
   [768, 1024],
   [1024, 768],
   [1440, 900],
]) {
   test.describe(`at ${width}`, () => {
      test.use({ viewport: { width, height } });

      test("the header holds the button and the dialog fits, with no axe violation", async ({ page }) => {
         await page.goto(canonical(CURRICULUM.id));
         const box = (await trigger(page).boundingBox())!;
         expect(box.x + box.width).toBeLessThanOrEqual(width);
         if (width < 1024) expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
         await trigger(page).click();
         await input(page).fill("a");
         await expect(results(page)).toBeVisible();
         const dialog = (await page.getByRole("dialog").boundingBox())!;
         if (width < 768) expect(dialog).toMatchObject({ x: 0, y: 0, width, height });
         else expect(dialog.width).toBeLessThanOrEqual(640);
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
         const { violations } = await new AxeBuilder({ page }).include("[data-search-palette]").analyze();
         expect(violations).toEqual([]);
      });
   });
}
