import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { canonical, expect, item, test, track } from "./harness";

// FE-3R A3: the optional design-first curriculum map uses simple subdomain columns and an in-place details panel.
const DESIGN = track("genai-system-design");
const FIRST = item("problem.zz-fe3r-document-assistant");
const PREMIUM = item("problem.zz-fe3r-semantic-search");
const MAP_HREF = `${canonical(DESIGN.id)}/map`;

const main = (page: Page) => page.getByRole("main");
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("the Track roadmap links the optional map, which server-renders subdomain columns and design tiles", async ({ page }) => {
   const response = await page.goto(canonical(DESIGN.id));
   expect(response?.status()).toBe(200);
   const mapLink = main(page).getByRole("link", { name: "Curriculum map", exact: true });
   await expect(mapLink).toHaveAttribute("href", MAP_HREF);
   await mapLink.click();
   await expect(page).toHaveURL(new RegExp(`${MAP_HREF}$`));
   await expect(main(page).getByRole("heading", { level: 1, name: "Curriculum map" })).toBeVisible();

   const mapResponse = await page.goto(MAP_HREF);
   expect(mapResponse?.status()).toBe(200);
   expect(await mapResponse!.text()).toContain("How to read it");
   await expect(main(page).getByRole("heading", { level: 1, name: "Curriculum map" })).toBeVisible();
   await expect(main(page).getByRole("link", { name: "Back to the roadmap" })).toHaveAttribute("href", canonical(DESIGN.id));
   await expect(main(page).getByRole("heading", { name: /Retrieval and Generation/ })).toContainText("2 designs");
   await expect(main(page).getByRole("button", { name: new RegExp(FIRST.title) })).toBeVisible();
   await expect(main(page).getByRole("button", { name: new RegExp(PREMIUM.title) })).toContainText("Premium");
   expect(await main(page).locator('[data-slot="architecture-thumb"]').count()).toBe(0);
   expect(await main(page).getByText(/Supporting lessons/).count()).toBe(0);
});

test("selecting a tile updates the side panel in place; only Open design navigates", async ({ page }) => {
   await page.goto(MAP_HREF);
   const tile = main(page).getByRole("button", { name: new RegExp(FIRST.title) });
   await tile.click();
   await expect(tile).toHaveAttribute("aria-pressed", "true");
   await expect(page).toHaveURL(new RegExp(`${MAP_HREF}$`));
   await tile.click();
   await expect(tile).toHaveAttribute("aria-pressed", "false");
   await tile.click();
   await expect(tile).toHaveAttribute("aria-pressed", "true");

   const panel = main(page).getByRole("complementary");
   await expect(panel.getByRole("heading", { name: FIRST.title })).toBeVisible();
   await expect(panel.getByText(FIRST.summary)).toBeVisible();
   await page.screenshot({ path: "test-results/curriculum-map-selected.png", fullPage: true });
   const open = panel.getByRole("link", { name: "Open design", exact: true });
   await expect(open).toHaveAttribute("href", canonical(FIRST.id));
   await panel.getByRole("button", { name: "Clear", exact: true }).click();
   await expect(tile).toHaveAttribute("aria-pressed", "false");
   await expect(panel.getByText(/Columns are the Track’s subdomains/)).toBeVisible();

   await tile.click();
   await panel.getByRole("link", { name: "Open design", exact: true }).click();
   await expect(page).toHaveURL(new RegExp(`${canonical(FIRST.id)}$`));
});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440] as const) {
      test.describe(`${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("keeps the curriculum map readable without page overflow", async ({ page }) => {
            await page.goto(MAP_HREF);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            await expect(main(page).getByRole("button", { name: new RegExp(FIRST.title) })).toBeVisible();
            expect(await overflows(page)).toBe(false);
            await page.screenshot({ path: `test-results/curriculum-map-${colorScheme}-${width}.png`, fullPage: true });
         });
      });
   }
}

test("keyboard selection keeps focus on the tile, shows a visible ring and passes axe", async ({ page }) => {
   await page.setViewportSize({ width: 768, height: 900 });
   await page.goto(MAP_HREF);
   const tile = main(page).getByRole("button", { name: new RegExp(FIRST.title) });
   for (let count = 0; count < 50 && !(await tile.evaluate((node) => node === document.activeElement)); count++) await page.keyboard.press("Tab");
   await expect(tile).toBeFocused();
   expect(await tile.evaluate((node) => getComputedStyle(node).outlineStyle !== "none" || getComputedStyle(node).boxShadow !== "none")).toBe(true);
   await page.keyboard.press("Enter");
   await expect(tile).toBeFocused();
   await expect(tile).toHaveAttribute("aria-pressed", "true");
   const panel = main(page).getByRole("complementary");
   await expect(panel.getByRole("heading", { name: FIRST.title })).toBeVisible();
   const open = panel.getByRole("link", { name: "Open design", exact: true });
   const clear = panel.getByRole("button", { name: "Clear", exact: true });
   await expect(open).toBeVisible();
   await expect(clear).toBeVisible();
   expect((await open.boundingBox())!.height).toBeGreaterThanOrEqual(44);
   expect((await clear.boundingBox())!.height).toBeGreaterThanOrEqual(44);
   await page.screenshot({ path: "test-results/curriculum-map-selected-keyboard.png", fullPage: true });
   const results = await new AxeBuilder({ page }).include("main").analyze();
   expect(results.violations).toEqual([]);
   await clear.focus();
   await page.keyboard.press("Enter");
   await expect(tile).toHaveAttribute("aria-pressed", "false");
   await expect(tile).toBeFocused();
});
