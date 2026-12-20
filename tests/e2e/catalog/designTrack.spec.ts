import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { canonical, expect, item, test, track } from "./harness";

// FE-3R A3: system-design Tracks put worked designs first, in numbered subdomain paths.
// `zz` ids/slugs keep these additive rows after the older fixture's first-page catalog assertions in the API's id ordering.
const DESIGN = track("genai-system-design");
const FIRST = item("problem.zz-fe3r-document-assistant");
const PREMIUM = item("problem.zz-fe3r-semantic-search");
const SUPPORT = item("lesson.zz-fe3r-retrieval-support");
const MODULE = DESIGN.modules[0];

const main = (page: Page) => page.getByRole("main");
const outline = (page: Page) => page.getByRole("navigation", { name: `${DESIGN.title} outline` });
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

test("server-renders the design-first roadmap, direct design cards and collapsed supporting Lessons", async ({ page }) => {
   const response = await page.goto(canonical(DESIGN.id));
   expect(response?.status()).toBe(200);
   expect(await response!.text()).toContain("Synthetic design-first Track marker.");

   await expect(main(page).getByRole("heading", { level: 1, name: DESIGN.title })).toBeVisible();
   await expect(main(page).getByRole("link", { name: "Start the Track", exact: true })).toHaveAttribute("href", canonical(FIRST.id));

   const map = main(page).getByRole("navigation", { name: "Jump to a subdomain" });
   await expect(map.getByRole("link", { name: /Retrieval and Generation/ })).toHaveAttribute("href", "#retrieval-and-generation");
   await expect(map.getByRole("link", { name: /Serving and Operations/ })).toHaveAttribute("href", "#serving-and-operations");

   const retrieval = outline(page).getByRole("group", { name: "Retrieval and Generation" });
   await expect(retrieval.getByRole("heading", { level: 3, name: FIRST.title })).toBeVisible();
   await expect(retrieval.getByRole("link", { name: FIRST.title, exact: true })).toHaveAttribute("href", canonical(FIRST.id));
   await expect(retrieval.getByText(FIRST.summary)).toBeVisible();
   await expect(retrieval.getByText("Start here", { exact: true })).toBeVisible();
   await expect(retrieval.getByText("Premium", { exact: true })).toBeVisible();
   await expect(retrieval.getByText("Free", { exact: true }).first()).toBeVisible();
   expect(await retrieval.locator('[data-slot="architecture-thumb"]').count()).toBe(2);
   expect(await main(page).getByText("Start here", { exact: true }).count()).toBe(1);

   const support = retrieval.locator("details", { hasText: "Supporting lessons" });
   await expect(support).not.toHaveJSProperty("open", true);
   await expect(retrieval.getByRole("link", { name: SUPPORT.title })).toBeHidden();
   await support.locator("summary").click();
   await expect(retrieval.getByRole("link", { name: SUPPORT.title })).toBeVisible();
   await expect(retrieval.getByRole("link", { name: SUPPORT.title })).toHaveAttribute("href", canonical(SUPPORT.id));
});


test("server-renders the subdomain page with worked designs first and Lessons as supporting", async ({ page }) => {
   const href = `${canonical(DESIGN.id)}/modules/${MODULE.key}`;
   const response = await page.goto(href);
   expect(response?.status()).toBe(200);
   expect(await response!.text()).toContain("Worked designs");

   await expect(main(page).getByRole("heading", { level: 1, name: MODULE.title })).toBeVisible();
   const designs = main(page).getByRole("region", { name: "Worked designs", exact: true });
   await expect(designs.getByRole("heading", { level: 3, name: FIRST.title })).toBeVisible();
   await expect(designs.getByRole("link", { name: FIRST.title, exact: true })).toHaveAttribute("href", canonical(FIRST.id));
   await expect(designs.getByText(FIRST.summary)).toBeVisible();
   expect(await designs.locator('[data-slot="architecture-thumb"]').count()).toBe(2);

   const supportToggle = main(page).getByRole("button", { name: /Supporting lessons/ });
   await expect(supportToggle).toHaveAttribute("aria-expanded", "false");
   const support = main(page).getByRole("region", { name: "Supporting lessons", exact: true });
   await expect(support.getByRole("link", { name: SUPPORT.title })).toBeHidden();
   await supportToggle.click();
   await expect(support.getByRole("link", { name: SUPPORT.title })).toHaveAttribute("href", canonical(SUPPORT.id));
   await expect(main(page).getByRole("region", { name: "Practice", exact: true })).toHaveCount(0);
});

test("jump chips use native same-page anchors without custom scrolling", async ({ page }) => {
   await page.goto(canonical(DESIGN.id));
   const target = main(page).getByRole("navigation", { name: "Jump to a subdomain" }).getByRole("link", { name: /Serving and Operations/ });
   await target.click();
   await expect(page).toHaveURL(new RegExp(`${canonical(DESIGN.id)}#serving-and-operations$`));
   await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);
   expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).toBe("auto");
});

test("the premium design keeps its public card but never prefetches its locked target", async ({ page, traffic }) => {
   await page.goto(canonical(DESIGN.id));
   await expect(outline(page).getByRole("link", { name: PREMIUM.title, exact: true })).toBeVisible();
   await page.waitForTimeout(500);
   expect(traffic.requests.map((url) => new URL(url).pathname)).not.toContain(canonical(PREMIUM.id));
});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440] as const) {
      test.describe(`${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("has no page overflow, keeps the path readable and captures the rendered design roadmap", async ({ page }) => {
            await page.goto(canonical(DESIGN.id));
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            await expect(outline(page).getByRole("heading", { level: 3, name: FIRST.title })).toBeVisible();
            expect(await overflows(page)).toBe(false);
            expect(await outline(page).locator("li").first().evaluate((row) => getComputedStyle(row).scrollBehavior)).toBe("auto");
            await page.screenshot({ path: `test-results/design-track-${colorScheme}-${width}.png`, fullPage: true });

            await page.goto(`${canonical(DESIGN.id)}/modules/${MODULE.key}`);
            await expect(main(page).getByRole("region", { name: "Worked designs", exact: true }).getByRole("heading", { level: 3, name: FIRST.title })).toBeVisible();
            expect(await overflows(page)).toBe(false);
            await page.screenshot({ path: `test-results/design-module-${colorScheme}-${width}.png`, fullPage: true });
         });
      });
   }
}

test("keyboard focus reaches a design card with a visible ring, and axe reports no violations", async ({ page }) => {
   await page.setViewportSize({ width: 768, height: 900 });
   await page.goto(canonical(DESIGN.id));
   const card = outline(page).getByRole("link", { name: FIRST.title, exact: true });
   for (let count = 0; count < 50 && !(await card.evaluate((node) => node === document.activeElement)); count++) await page.keyboard.press("Tab");
   await expect(card).toBeFocused();
   expect(await card.evaluate((node) => getComputedStyle(node).outlineStyle !== "none" || getComputedStyle(node).boxShadow !== "none")).toBe(true);

   const results = await new AxeBuilder({ page }).include("main").analyze();
   expect(results.violations).toEqual([]);
});
