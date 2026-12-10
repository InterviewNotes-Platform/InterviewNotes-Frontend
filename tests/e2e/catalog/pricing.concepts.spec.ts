import AxeBuilder from "@axe-core/playwright";
import { expect, PURCHASE_BILLING_API_ORIGIN, PURCHASE_ORIGIN, test } from "./harness";

// Workstream B/C: interactive Premium page concepts (/pricing/concepts), covering Free and existing Premium states,
// keyboard concept switching, WCAG 2.1 A/AA across 390/768/1440 px in light and dark modes, and local simulated checkout.
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

test("review-only /pricing/concepts returns 404 by default on the production server", async ({ request }) => {
   const response = await request.get("/pricing/concepts");
   expect(response.status()).toBe(404);
});

test.describe("Production /pricing (purchase-on, signed-out guest)", () => {
   test.use({ baseURL: PURCHASE_ORIGIN, identity: "signed-out" });

   test("routes guest Sign in back to /pricing instead of /pricing/concepts", async ({ page }) => {
      await page.goto("/pricing");
      const banner = page.locator('[data-account-entitlement="signed-out"]');
      await expect(banner).toBeVisible();
      await expect(banner.getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login?redirect=%2Fpricing");
   });
});

test.describe("Production /pricing (purchase-on, existing Premium account)", () => {
   test.use({ baseURL: PURCHASE_ORIGIN, identity: "entitled" });

   test("shows active account banner, duplicate-purchase explanation, and commercial terms", async ({ page, request }) => {
      const scripted = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&plan=annual&scope=entitled`);
      expect(scripted.ok()).toBe(true);
      await page.goto("/pricing");

      await expect(page.locator('[data-account-entitlement="active"]')).toContainText("Annual · Active");
      await expect(page.locator('[data-account-entitlement="active"]')).toContainText(/already have an active Annual subscription/);
      await expect(page.getByRole("heading", { level: 2, name: "Before you buy: access, renewals, and billing" })).toBeVisible();
   });
});

test.describe("Premium concepts (purchase-on, Free account)", () => {
   test.use({ baseURL: PURCHASE_ORIGIN, identity: "unentitled" });

   test.beforeEach(async ({ request }) => {
      const scripted = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=none&scope=unentitled`);
      expect(scripted.ok()).toBe(true);
   });

   test("switches all four concepts via keyboard and click, updates personalized fit, and starts checkout", async ({ page, request }) => {
      await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "hosted checkout test double" }));
      await page.goto("/pricing/concepts");

      await expect(page.getByRole("heading", { level: 1, name: "Explore four interactive Premium experiences" })).toBeVisible();
      await expect(page.getByText("Current plan: Free")).toBeVisible();

      // Concept 1 -> ArrowRight -> Concept 2
      const tab1 = page.getByRole("tab", { name: "1. Product-value-led" });
      await tab1.focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.locator('[data-concept-panel="comparison"]')).toBeVisible();

      // Concept 3: Personalized
      await page.getByRole("tab", { name: "3. Personalized by learner needs" }).click();
      await expect(page.locator('[data-recommended-plan="annual"]')).toBeVisible();
      await page.getByRole("button", { name: /Multi-year progression/ }).click();
      await expect(page.locator('[data-recommended-plan="three_year"]')).toBeVisible();

      // Concept 4: Technical & Behavioral prep + contextual prompt preview
      await page.getByRole("tab", { name: "4. Technical & Behavioral prep" }).click();
      await page.getByRole("button", { name: "Behavioral V2" }).click();
      await expect(page.locator('[data-upgrade-prompt="behavioral"]')).toBeVisible();

      // Checkout entry wired to existing API
      await page.getByRole("button", { name: "Buy 3-year, $100 USD, one payment" }).click();
      await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_fake\?plan=three_year/);

      const log = await (await request.get(`${PURCHASE_BILLING_API_ORIGIN}/__billing-log?scope=unentitled`)).json();
      expect(log).toContain('POST /me/billing/checkout {"plan":"three_year"}');
   });

   for (const colorScheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test.describe(`/pricing/concepts Free, ${colorScheme} at ${width}px`, () => {
            test.use({ colorScheme, viewport: { width, height: 900 } });

            test("has no WCAG A or AA violation and no horizontal overflow", async ({ page }) => {
               await page.goto("/pricing/concepts");
               await expect(page.getByText("Current plan: Free")).toBeVisible();
               const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
               expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
               expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            });
         });
      }
   }
});

test.describe("Premium concepts (purchase-on, existing Premium account)", () => {
   test.use({ baseURL: PURCHASE_ORIGIN, identity: "entitled" });

   test("explains duplicate-purchase protection and links to Account Billing", async ({ page, request }) => {
      const scripted = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&plan=annual&scope=entitled`);
      expect(scripted.ok()).toBe(true);
      await page.goto("/pricing/concepts?concept=comparison");

      await expect(page.getByText("Annual · Active")).toBeVisible();
      await expect(page.getByText(/Pricing blocks duplicate purchases/)).toBeVisible();
      await expect(page.getByRole("link", { name: "Manage in Account Billing" })).toHaveAttribute("href", "/account/billing");
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
   });
});
