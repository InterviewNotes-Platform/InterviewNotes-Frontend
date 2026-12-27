import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { BILLING_API_ORIGIN, canonical, expect, item, test, track } from "./harness";

// The phone tab bar, placed once for the whole site (owner decision 2026-12-27): below 768 px on every page with
// the header's menu button hidden; from 768 to 1023 px the menu button stays and there is no tab bar. Exceptions
// only: Read mode, a full-screen diagram, the practice workspace during an attempt.
const CURRICULUM = track("p2-t4-curriculum");
const LESSON = item("lesson.p2-t4-foundations");
const bar = (page: Page) => page.getByRole("navigation", { name: "Sections" });
const menuButton = (page: Page) => page.getByRole("banner").getByRole("button", { name: "Menu" });

// The walk's routes span every shape of page the site serves a signed-out visitor.
const WALK = [
   "/",
   "/tracks",
   canonical(CURRICULUM.id),
   `${canonical(CURRICULUM.id)}/modules/${CURRICULUM.modules[0].key}`,
   canonical(LESSON.id),
   "/knowledge",
   "/practice",
   "/progress",
   "/pricing",
   "/help",
   "/about",
   "/login",
];

test.describe("at 390, signed out", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("one walk across the site's routes: the bar on every page, fixed, never hiding on scroll, the menu button hidden", async ({ page }) => {
      test.setTimeout(180000);
      for (const path of WALK) {
         await page.goto(path);
         // The Account control resolves with the sign-in check: wait for it before reading the bar.
         await expect(bar(page).getByRole("button", { name: "Account" }), `${path}: the Account tab`).toBeVisible();
         await expect(menuButton(page), `${path}: the menu button is hidden below 768`).toBeHidden();
         expect(
            await bar(page)
               .getByRole("link")
               .evaluateAll((links) => links.map((link) => [link.textContent, link.getAttribute("href")])),
            `${path}: the four section tabs`,
         ).toEqual([
            ["Home", "/"],
            ["Learn", "/tracks"],
            ["Practice", "/practice"],
            ["Progress", "/progress"],
         ]);
         for (const tab of await bar(page).locator("a, button").all()) {
            expect((await tab.boundingBox())!.height, `${path}: a 44 px tap target`).toBeGreaterThanOrEqual(44);
         }
         // Fixed, and never hiding on scroll: at the page bottom it is exactly where it was at the top.
         const atTop = (await bar(page).boundingBox())!.y;
         await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
         expect((await bar(page).boundingBox())!.y, `${path}: fixed under scrolling`).toBe(atTop);
         // The page keeps bottom space for the bar: the contentinfo ends above it rather than beneath it (the 2 px are the bar's top border and subpixel rounding).
         const footer = (await page.getByRole("contentinfo").count()) ? await page.getByRole("contentinfo").boundingBox() : null;
         if (footer) expect(footer.y + footer.height, `${path}: the bottom space`).toBeLessThanOrEqual(atTop + 2);
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `${path}: no sideways page scroll`).toBe(false);
      }
   });

   test("the signed-out Account tab opens the sheet — not /login — with Sign in carrying the return path", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
      await expect(bar(page).getByRole("link", { name: "Account" })).toHaveCount(0);
      await bar(page).getByRole("button", { name: "Account" }).click();
      const sheet = page.getByRole("dialog", { name: "Account" });
      await expect(sheet.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/login?redirect=${encodeURIComponent(canonical(CURRICULUM.id))}`);
      await expect(sheet.getByRole("link", { name: "Premium" })).toBeVisible();
      await expect(sheet.getByRole("link", { name: "Help" })).toBeVisible();
      await page.keyboard.press("Escape");
   });

   test("the sign-in return path follows a query that changed without navigating (Devin Review): Knowledge keeps its topic", async ({ page }) => {
      await page.goto("/knowledge");
      // A topic click rewrites the query in place — no navigation, no re-render of the bar.
      await page.getByRole("main").locator("a[href*='group=']").first().click();
      await expect(page).toHaveURL(/group=/);
      await bar(page).getByRole("button", { name: "Account" }).click();
      const sheet = page.getByRole("dialog", { name: "Account" });
      const href = await sheet.getByRole("link", { name: "Sign in" }).getAttribute("href");
      expect(href, "the live query is the return path, not the one at first render").toContain("group%3D");
      await page.keyboard.press("Escape");
   });

   test("the Learn mark follows the area, and the bar is axe-clean", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
      await expect(bar(page).getByRole("link", { name: "Learn" })).toHaveAttribute("aria-current", "page");
      const { violations } = await new AxeBuilder({ page }).include("[data-bottom-tabs]").analyze();
      expect(violations).toEqual([]);
   });

   test("carries no Search tab: Search stays in the phone header and opens the palette there", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(bar(page).getByRole("button", { name: "Search" })).toHaveCount(0);
      const search = page.getByRole("banner").getByRole("button", { name: /search/i });
      await search.click();
      await expect(page.getByRole("combobox", { name: "Search the library" })).toBeFocused();
      await page.keyboard.press("Escape");
      await expect(search).toBeFocused();
   });
});

test.describe("at 390, signed in as a Premium member", () => {
   test.use({ identity: "entitled", viewport: { width: 390, height: 844 } });

   test("the Account tab carries the member mark and the sheet the member rows (owner decision 2026-12-27)", async ({ page, request }) => {
      // "entitled" scripts content access only; the plan comes from the billing double, as in billing.spec.
      const scripted = await request.put(`${BILLING_API_ORIGIN}/__billing?status=active&plan=annual&scope=entitled`);
      expect(scripted.ok()).toBe(true);
      await page.goto("/tracks");
      // The tab resolves to the member look: the accessible name is exact, the ring and the star seal visible.
      const tab = bar(page).getByRole("button", { name: "Account, Premium member" });
      await expect(tab).toBeVisible();
      await tab.click();
      const sheet = page.getByRole("dialog", { name: "Account" });
      // The shared billing row first, one way to billing only, then Account — never a separate Billing row.
      const billing = sheet.getByRole("link", { name: /Premium membership/ });
      await expect(billing).toBeVisible();
      expect(await billing.getAttribute("href")).toBe("/account/billing");
      await expect(billing.getByText("Manage billing")).toBeVisible();
      await expect(sheet.getByRole("link", { name: "Billing", exact: true })).toHaveCount(0);
      await expect(sheet.getByRole("link", { name: "Account" })).toBeVisible();
      await page.keyboard.press("Escape");
   });

   test("the mark never shifts the bar: the tab keeps its box when the ring appears", async ({ page, request }) => {
      const scripted = await request.put(`${BILLING_API_ORIGIN}/__billing?status=active&plan=annual&scope=entitled`);
      expect(scripted.ok()).toBe(true);
      await page.goto("/tracks");
      const nav = page.locator("[data-bottom-tabs]");
      const before = await nav.boundingBox();
      const tab = bar(page).getByRole("button", { name: /Account/ });
      await expect(tab).toBeVisible();
      const after = await nav.boundingBox();
      expect(after?.height).toBe(before?.height);
      expect(after?.width).toBe(before?.width);
   });
});

test.describe("at 390, signed in", () => {
   test.use({ identity: "unentitled", viewport: { width: 390, height: 844 } });

   test("the Account sheet takes over everything only the menu holds", async ({ page }) => {
      await page.goto("/tracks");
      await bar(page).getByRole("button", { name: "Account" }).click();
      const sheet = page.getByRole("dialog", { name: "Account" });
      for (const name of ["Account", "Billing", "Premium", "Help", "Log out"]) {
         await expect(sheet.getByRole("link", { name }).or(sheet.getByRole("button", { name })), name).toBeVisible();
      }
      await expect(sheet.getByText("Theme", { exact: true })).toBeVisible();
      await page.keyboard.press("Escape");
   });
});

for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`the bar in ${colorScheme}`, () => {
      test.use({ viewport: { width: 390, height: 844 }, colorScheme });
      test("reads correctly", async ({ page }) => {
         await page.goto("/tracks");
         await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
         await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
         const [barBackground, pageBackground] = await page.evaluate(() => {
            const nav = document.querySelector("[data-bottom-tabs]")!;
            return [getComputedStyle(nav).backgroundColor, getComputedStyle(document.body).backgroundColor];
         });
         expect(barBackground).toBe(pageBackground);
      });
   });
}

test.describe("the breakpoints", () => {
   test("at 767 the bar is present and the menu button hidden; at 768 the menu button is present and the bar gone; at 1024 neither the bar nor the button", async ({ page }) => {
      await page.setViewportSize({ width: 767, height: 1024 });
      await page.goto(canonical(CURRICULUM.id));
      await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
      await expect(menuButton(page)).toBeHidden();

      await page.setViewportSize({ width: 768, height: 1024 });
      await expect(bar(page)).toBeHidden();
      await expect(menuButton(page)).toBeVisible();

      await page.setViewportSize({ width: 1024, height: 900 });
      await expect(bar(page)).toBeHidden();
      await expect(menuButton(page)).toBeHidden();
   });
});

test.describe("the exceptions", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("Read mode carries no tab bar, and Study mode carries it again", async ({ page }) => {
      await page.goto(canonical(LESSON.id));
      await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
      await page.getByRole("button", { name: "Reading preferences" }).click();
      await page.getByRole("radio", { name: "Read" }).click();
      await page.keyboard.press("Escape");
      await expect(bar(page)).toHaveCount(0);
      await page.getByRole("button", { name: "Reading preferences" }).click();
      await page.getByRole("radio", { name: "Study" }).click();
      await page.keyboard.press("Escape");
      await expect(bar(page).getByRole("button", { name: "Account" })).toBeVisible();
   });
});
