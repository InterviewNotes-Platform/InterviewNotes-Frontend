import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { canonical, CANARY, expect, PURCHASE_BILLING_API_ORIGIN, PURCHASE_ORIGIN, test, type Identity } from "./harness";

// P8-T32/T33 regression and accessibility coverage for the purchase-enabled build. The build and billing double are local;
// hosted checkout URLs are intercepted, so no browser traffic reaches Stripe and this is not Stripe sandbox evidence.
test.use({ baseURL: PURCHASE_ORIGIN });

const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];
const PREMIUM_LESSON = canonical("lesson.catalog-e2e-premium");

async function tabTo(page: Page, locator: Locator) {
   for (let index = 0; index < 80; index++) {
      if (await locator.evaluate((element) => element === document.activeElement).catch(() => false)) return;
      await page.keyboard.press("Tab");
   }
   throw new Error("control was not reachable by keyboard within 80 Tab stops");
}

test("/pricing with purchase on shows one buy action per accepted plan and no form", async ({ page }) => {
   expect((await page.goto("/pricing"))?.status()).toBe(200);
   const main = page.getByRole("main");
   await expect(main.locator('[data-purchase-entry="on"]')).toHaveCount(1);
   await expect(main.getByText("Checkout is not connected in this build, so no payment can be made yet.")).toHaveCount(0);
   await expect(main.getByRole("button")).toHaveText(["Buy Annual, $50 USD per year", "Buy 3-year, $100 USD, one payment", "Buy Lifetime, $150 USD, one payment"]);
   await expect(main.locator("form")).toHaveCount(0);
});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`/pricing purchase-on, ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("has no WCAG A or AA violation and no horizontal overflow", async ({ page }) => {
            await page.goto("/pricing");
            await expect(page.getByRole("button", { name: "Buy Annual, $50 USD per year" })).toBeVisible();
            const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
            expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
            expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
         });
      });
   }
}

test.describe("checkout start", () => {
   test.use({ identity: "unentitled_billing" });

   test("can start Annual checkout by keyboard; the browser receives only the hosted URL", async ({ page, request }) => {
      await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "hosted checkout test double" }));
      await page.goto("/pricing");
      const buy = page.getByRole("button", { name: "Buy Annual, $50 USD per year" });
      await expect(buy).toBeVisible();

      await tabTo(page, buy);
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_fake\?plan=annual/);
      expect(await page.content()).not.toMatch(/card number|cvc|cvv|expiry/i);

      const log = await (await request.get(`${PURCHASE_BILLING_API_ORIGIN}/__billing-log?scope=unentitled_billing`)).json();
      expect(log).toContain('POST /me/billing/checkout {"plan":"annual"}');
   });

   test("a cancelled return is only a cancellation notice and makes no payment claim", async ({ page }) => {
      await page.goto("/pricing?checkout=cancelled");
      const notice = page.getByRole("status").filter({ hasText: "You left checkout before finishing." });
      await expect(notice).toBeVisible();
      await expect(notice).not.toContainText(/payment (failed|did not complete)|not charged/i);
      await expect(page.getByRole("button", { name: "Buy Annual, $50 USD per year" })).toBeEnabled();
   });
});

test.describe("checkout return", () => {
   test.use({ identity: "unentitled_billing" });

   test("active status focuses a truthful confirmation and is axe-clean", async ({ page, request }) => {
      const scripted = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&scope=unentitled_billing`);
      expect(scripted.ok()).toBe(true);
      await page.goto("/pricing/return?session_id=cs_test_fake");
      const heading = page.getByRole("heading", { level: 1, name: "Premium is active" });
      await expect(heading).toBeVisible();
      await expect(heading).toBeFocused();
      await expect(page.getByRole("link", { name: "Billing details" })).toHaveAttribute("href", "/account/billing");
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
   });

   test("an unconfirmed return keeps Premium inactive and exposes check-again plus support actions", async ({ page, request }) => {
      const scripted = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=pending&scope=unentitled_billing`);
      expect(scripted.ok()).toBe(true);
      await page.clock.install();
      await page.goto("/pricing/return?session_id=cs_test_fake");
      await expect(page.getByText(/Still waiting for confirmation/)).toBeVisible();
      await page.clock.fastForward(46_000);

      const heading = page.getByRole("heading", { level: 1, name: "We have not confirmed a payment yet" });
      await expect(heading).toBeVisible();
      await expect(heading).toBeFocused();
      await expect(page.getByText(/never send card details/)).toBeVisible();
      await expect(page.getByText(/Premium is active/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Check again" })).toBeVisible();
      await expect(page.getByRole("link", { name: "Contact billing support" })).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
      expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
   });
});

for (const identity of ["signed-out", "unentitled"] as const satisfies Identity[]) {
   test.describe(`a locked Premium Lesson as ${identity}, purchase on`, () => {
      test.use({ identity });

      test("links to /pricing, which opens, and never states unavailability", async ({ page }) => {
         await page.goto(PREMIUM_LESSON);
         const notice = page.getByRole("main").getByRole("status");
         await expect(notice).toContainText("This is Premium content.");
         await expect(notice).not.toContainText("Paid access is not available yet.");
         expect(await page.content()).not.toContain(CANARY);
         await notice.getByRole("link", { name: "See Premium plans and prices" }).click();
         await expect(page).toHaveURL(/\/pricing$/);
         await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      });
   });
}
