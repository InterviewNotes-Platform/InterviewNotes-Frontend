import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { BILLING_API_ORIGIN, expect, PURCHASE_BILLING_API_ORIGIN, PURCHASE_ORIGIN, test } from "./catalog/harness";

// P8 billing account UX: the browser receives only hosted Stripe URLs and a minimal local export. These tests use the
// synthetic API double; they are not Stripe sandbox or hosted acceptance evidence.
test.use({ identity: "entitled" });

async function activeAnnual(
   request: import("@playwright/test").APIRequestContext,
   plan = "annual",
   origin = BILLING_API_ORIGIN,
) {
   const response = await request.put(`${origin}/__billing?status=active&plan=${plan}&scope=entitled`);
   expect(response.ok()).toBe(true);
}

test("active annual account exposes portal management and the minimal export", async ({ page, request }) => {
   await activeAnnual(request);
   await page.route("https://billing.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "stripe portal test double" }));
   await page.goto("/account/billing");

   await expect(page.getByRole("heading", { level: 1, name: "Billing" })).toBeVisible();
   await expect(page.getByText("Premium is active")).toBeVisible();
   const manage = page.getByRole("button", { name: "Manage billing" });
   const exportButton = page.getByRole("button", { name: "Download billing history" });
   await expect(manage).toBeVisible();
   await expect(exportButton).toBeVisible();

   await manage.focus();
   await page.keyboard.press("Enter");
   await expect(page).toHaveURL(/^https:\/\/billing\.stripe\.com\/session\/bps_test_fake/);

   const log = await (await request.get(`${BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
   expect(log).toContain("POST /me/billing/portal");
});

test("the purchase-off build hides paid transition controls but keeps billing management", async ({ page, request }) => {
   await activeAnnual(request);
   await page.goto("/account/billing");

   await expect(page.getByText("Premium is active")).toBeVisible();
   await expect(page.getByRole("heading", { name: "Upgrade or renew" })).toHaveCount(0);
   await expect(page.getByRole("button", { name: /Upgrade to|Renew 3-year/ })).toHaveCount(0);
   await expect(page.getByRole("button", { name: "Manage billing" })).toBeVisible();
});

test("a canceling Annual account can resume renewal and shows the server-confirmed active state", async ({ page, request }) => {
   const response = await request.put(`${BILLING_API_ORIGIN}/__billing?status=canceling&scope=entitled`);
   expect(response.ok()).toBe(true);
   await page.goto("/account/billing");

   await expect(page.getByText("Cancellation is scheduled")).toBeVisible();
   await page.getByRole("button", { name: "Resume Annual renewal" }).click();
   await expect(page.getByText(/renews automatically/)).toBeVisible();
   await expect(page.getByRole("button", { name: "Resume Annual renewal" })).toHaveCount(0);

   const log = await (await request.get(`${BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
   expect(log).toContain("POST /me/billing/subscription/resume");
});

test("billing history downloads as JSON without provider object identifiers in the UI flow", async ({ page, request }) => {
   await activeAnnual(request);
   await page.goto("/account/billing");
   await expect(page.getByRole("button", { name: "Download billing history" })).toBeVisible();

   const downloadPromise = page.waitForEvent("download");
   await page.getByRole("button", { name: "Download billing history" }).click();
   const download = await downloadPromise;
   expect(download.suggestedFilename()).toBe("interviewnotes-billing-export.json");

   const log = await (await request.get(`${BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
   expect(log).toContain("GET /me/billing/export");
});

test("inline billing history viewer loads local records on demand without leaking provider IDs", async ({ page, request }) => {
   await activeAnnual(request);
   await page.goto("/account/billing");
   await page.getByRole("button", { name: "View billing history" }).click();
   await expect(page.getByText("Account billing history")).toBeVisible();
   const historyTable = page.locator("[data-billing-history-table]");
   await expect(historyTable).toBeVisible();
   expect(await historyTable.innerText()).not.toMatch(/\b(cus|sub|cs|in)_/);
   await page.getByRole("button", { name: "Hide billing history" }).click();
   await expect(page.locator("[data-billing-history-table]")).toHaveCount(0);
});

test("portal failure is an ambiguous management error, never a payment-state claim", async ({ page, request }) => {
   const response = await request.put(`${BILLING_API_ORIGIN}/__billing?checkout=badurl&status=active&scope=entitled`);
   expect(response.ok()).toBe(true);
   await page.goto("/account/billing");
   await page.getByRole("button", { name: "Manage billing" }).click();
   await expect(page.getByText("Billing management is temporarily unavailable")).toBeVisible();
   await expect(page.getByText("Premium is active")).toBeVisible();
   await expect(page.getByText(/payment did not complete/i)).toHaveCount(0);
});

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

async function tabTo(page: Page, locator: Locator) {
   for (let index = 0; index < 80; index++) {
      if (await locator.evaluate((element) => element === document.activeElement).catch(() => false)) return;
      await page.keyboard.press("Tab");
   }
   throw new Error("control was not reachable by keyboard within 80 Tab stops");
}

test.describe("purchase-enabled billing transitions", () => {
   test.use({ baseURL: PURCHASE_ORIGIN });

   test("active annual account starts an explicit Lifetime upgrade from billing", async ({ page, request }) => {
      await activeAnnual(request, "annual", PURCHASE_BILLING_API_ORIGIN);
      await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "hosted checkout test double" }));
      await page.goto("/account/billing");

      await expect(page.getByRole("heading", { name: "Upgrade or renew" })).toBeVisible();
      await expect(page.getByText(/separate full-price payments/)).toBeVisible();
      await page.getByRole("button", { name: "Upgrade to Lifetime" }).click();
      await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_fake\?plan=lifetime/);

      const log = await (await request.get(`${PURCHASE_BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
      expect(log.join("\n")).toContain('POST /me/billing/checkout {"plan":"lifetime","intent":"upgrade"}');
   });

   test("active 3-year account starts an explicit renewal from billing", async ({ page, request }) => {
      await activeAnnual(request, "three_year", PURCHASE_BILLING_API_ORIGIN);
      await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "hosted checkout test double" }));
      await page.goto("/account/billing");

      await expect(page.getByText(/adds 36 months to the end/)).toBeVisible();
      await page.getByRole("button", { name: "Renew 3-year access" }).click();
      await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_fake\?plan=three_year/);

      const log = await (await request.get(`${PURCHASE_BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
      expect(log.join("\n")).toContain('POST /me/billing/checkout {"plan":"three_year","intent":"renewal"}');
   });

   test("a refunded account has a truthful repurchase path and a keyboard-reachable support action", async ({ page, request }) => {
      const response = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=refunded&plan=three_year&scope=entitled`);
      expect(response.ok()).toBe(true);
      await page.goto("/account/billing");

      await expect(page.getByText(/processed refund ended this billing grant/)).toBeVisible();
      await expect(page.getByText(/choose a plan again from Pricing/)).toBeVisible();
      const support = page.getByRole("link", { name: "Contact billing support" });
      await expect(support).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      await expect(page.getByRole("link", { name: "See plans" })).toHaveAttribute("href", "/pricing");
      await tabTo(page, support);
      await expect(support).toBeFocused();

      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
   });

   test("billing management actions are reachable by keyboard in order", async ({ page, request }) => {
      await activeAnnual(request, "annual", PURCHASE_BILLING_API_ORIGIN);
      await page.goto("/account/billing");
      const upgrade = page.getByRole("button", { name: "Upgrade to Lifetime" });
      const manage = page.getByRole("button", { name: "Manage billing" });
      const exportButton = page.getByRole("button", { name: "Download billing history" });
      await expect(upgrade).toBeVisible();
      await expect(manage).toBeVisible();

      await tabTo(page, upgrade);
      await expect(upgrade).toBeFocused();
      await tabTo(page, manage);
      await expect(manage).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(exportButton).toBeFocused();
   });

   test("open dispute and cancellation recovery are explicit without offering checkout or resume", async ({ page, request }) => {
      const response = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&plan=annual&dispute=open&cancellation_pending=true&scope=entitled`);
      expect(response.ok()).toBe(true);
      await page.goto("/account/billing");

      await expect(page.getByText("Premium is active")).toBeVisible();
      await expect(page.locator("[data-payment-dispute='open']")).toContainText("checkout is unavailable");
      await expect(page.locator("[data-cancellation-pending='true']")).toContainText("may still renew");
      await expect(page.getByRole("heading", { name: "Upgrade or renew" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Resume Annual renewal" })).toHaveCount(0);
      const support = page.getByRole("link", { name: "Contact billing support" });
      await expect(support).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      await tabTo(page, support);
      await expect(support).toBeFocused();
   });

   for (const colorScheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test.describe(`active billing account, ${colorScheme} at ${width}px`, () => {
            test.use({ colorScheme, viewport: { width, height: 900 } });

            test("has no WCAG A or AA violation and no horizontal overflow", async ({ page, request }) => {
               await activeAnnual(request, "annual", PURCHASE_BILLING_API_ORIGIN);
               await page.goto("/account/billing");
               await expect(page.getByRole("button", { name: "Upgrade to Lifetime" })).toBeVisible();
               const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
               expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
               expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

               const disputed = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&plan=annual&dispute=open&cancellation_pending=true&scope=entitled`);
               expect(disputed.ok()).toBe(true);
               await page.goto("/account/billing");
               await expect(page.locator("[data-payment-dispute='open']")).toBeVisible();
               await expect(page.locator("[data-cancellation-pending='true']")).toBeVisible();
               await page.screenshot({ path: `test-results/billing-dispute-cancellation-${colorScheme}-${width}.png`, fullPage: true });
               const disputedScan = await new AxeBuilder({ page }).withTags(TAGS).analyze();
               expect(disputedScan.violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
               expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
            });
         });
      }
   }
});

test.describe("premium entitlement badge", () => {
   test("an active premium member sees the gold badge linking to billing and no purchase upsell", async ({ page, request }) => {
      await activeAnnual(request);
      await page.goto("/tracks");
      const badge = page.getByRole("banner").getByRole("link", { name: "Premium active — manage your billing" });
      await expect(badge).toBeVisible();
      await expect(badge).toHaveAttribute("href", "/account/billing");
      expect(await page.getByRole("banner").getByRole("link", { name: "Premium", exact: true }).count()).toBe(0);
      // Keyboard: the badge is an ordinary focusable link in the header order.
      await badge.focus();
      await expect(badge).toBeFocused();
   });

   test("the badge never appears for a free signed-in account, which keeps the pricing upsell", async ({ page, request }) => {
      const response = await request.put(`${BILLING_API_ORIGIN}/__billing?status=none&scope=entitled`);
      expect(response.ok()).toBe(true);
      await page.goto("/tracks");
      await expect(page.getByRole("banner").getByRole("link", { name: "Premium", exact: true })).toHaveAttribute("href", "/pricing");
      expect(await page.getByRole("banner").getByRole("link", { name: "Premium active — manage your billing" }).count()).toBe(0);
   });

   for (const scheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test(`the entitlement badge reads correctly in ${scheme} at ${width}`, async ({ page, request }) => {
            await activeAnnual(request);
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto("/tracks");
            // The desktop header hides below lg, where the entitlement lives in the mobile menu instead.
            if (width < 1024) {
               await page.getByRole("button", { name: "Menu" }).click();
            }
            const badge = page.getByRole("link", { name: "Premium active — manage your billing" });
            await expect(badge).toBeVisible();
            expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
            await page.screenshot({ path: `test-results/premium-badge-${scheme}-${width}.png` });
         });
      }
   }
});
