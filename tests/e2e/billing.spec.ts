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

   test("active annual account starts an explicit upgrade from billing, and the Lifetime upgrade stays closed while its allowance terms are unreadable", async ({ page, request }) => {
      await activeAnnual(request, "annual", PURCHASE_BILLING_API_ORIGIN);
      await page.route("https://checkout.stripe.com/**", (route) => route.fulfill({ status: 200, contentType: "text/html", body: "hosted checkout test double" }));
      await page.goto("/account/billing");

      await expect(page.getByRole("heading", { name: "Upgrade or renew" })).toBeVisible();
      await expect(page.getByText(/separate full-price payments/)).toBeVisible();
      // The Lifetime purchase path is closed everywhere while the allowance terms cannot be read (design re-check):
      // no control renders, in billing exactly as on Pricing.
      await expect(page.getByRole("button", { name: "Upgrade to Lifetime" })).toHaveCount(0);
      await page.getByRole("button", { name: "Upgrade to 3-year" }).click();
      await expect(page).toHaveURL(/^https:\/\/checkout\.stripe\.com\/c\/pay\/cs_test_fake\?plan=three_year/);

      const log = await (await request.get(`${PURCHASE_BILLING_API_ORIGIN}/__billing-log?scope=entitled`)).json();
      expect(log.join("\n")).toContain('POST /me/billing/checkout {"plan":"three_year","intent":"upgrade"}');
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
      const upgrade = page.getByRole("button", { name: "Upgrade to 3-year" });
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
               await expect(page.getByRole("button", { name: "Upgrade to 3-year" })).toBeVisible();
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

   test("paid Annual access without a live subscription: Pricing disables Buy Annual, keeps upgrades, and Billing shows the access end", async ({ page, request }) => {
      const control = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=active&plan=annual&renews=false&scope=entitled`);
      expect(control.ok()).toBe(true);

      await page.goto("/pricing");
      const buyAnnual = page.getByRole("button", { name: /Buy Annual/ });
      await expect(buyAnnual).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByRole("button", { name: /Buy 3-year/ })).toHaveAttribute("aria-disabled", "false");
      // The Lifetime purchase path is closed while its allowance terms are unreadable (design re-check),
      // on Pricing exactly as in billing; the other plans are unaffected.
      await expect(page.getByRole("button", { name: /Buy Lifetime/ })).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByText(/already runs on this account/)).toBeVisible();
      // No text on the page claims an active subscription for this account.
      await expect(page.getByText(/active Annual subscription/)).toHaveCount(0);

      await page.goto("/account/billing");
      await expect(page.getByText(/paid Annual access runs until/).first()).toBeVisible();
      await expect(page.getByText(/No active subscription renews it/).first()).toBeVisible();
      await expect(page.getByText(/renews automatically/)).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Upgrade to 3-year" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Upgrade to Lifetime" })).toHaveCount(0);
   });

   test("a renewing Annual account keeps the active-subscription wording and the disabled duplicate purchase", async ({ page, request }) => {
      await activeAnnual(request, "annual", PURCHASE_BILLING_API_ORIGIN);
      await page.goto("/pricing");
      await expect(page.getByRole("button", { name: /Buy Annual/ })).toHaveAttribute("aria-disabled", "true");
      await expect(page.getByText(/active Annual subscription/).first()).toBeVisible();
   });

   test("during the failed-renewal grace period Pricing keeps Buy Annual enabled", async ({ page, request }) => {
      const control = await request.put(`${PURCHASE_BILLING_API_ORIGIN}/__billing?status=past_due&plan=annual&renews=false&scope=entitled`);
      expect(control.ok()).toBe(true);
      await page.goto("/pricing");
      // Anchor on the status-loaded banner so the assertions cannot pass before the entitlement resolve.
      await expect(page.getByText("Renewal payment needs attention")).toBeVisible();
      await expect(page.getByRole("button", { name: /Buy Annual/ })).toHaveAttribute("aria-disabled", "false");
      await expect(page.getByText(/already runs on this account/)).toHaveCount(0);
   });
});

test.describe("premium entitlement mark", () => {
   test("a premium member carries the mark on the avatar trigger, with no header Premium element or upsell", async ({ page, request }) => {
      await activeAnnual(request);
      await page.goto("/tracks");
      const trigger = page.getByRole("banner").getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      // Approved option A: nothing renders in the header Premium slot for members.
      expect(await page.getByRole("banner").getByRole("link", { name: "Premium", exact: true }).count()).toBe(0);
      expect(await page.getByRole("banner").getByRole("link", { name: /billing/i }).count()).toBe(0);
      // Keyboard: the trigger is an ordinary focusable button in the header order.
      await trigger.focus();
      await expect(trigger).toBeFocused();
      await page.keyboard.press("Enter");
      const billing = page.getByRole("menuitem", { name: /Premium membership/ });
      await expect(billing).toBeVisible();
      expect(await billing.getAttribute("href")).toBe("/account/billing");
   });

   test("opening the menu with a mouse and clicking outside returns no focus and shows no ring", async ({ page, request }) => {
      await activeAnnual(request);
      await page.goto("/");
      const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      await trigger.click();
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeVisible();
      // Click outside the menu: the close is pointer-driven, so focus must not return to the trigger
      // and no focus-visible ring appears.
      await page.mouse.click(20, 500);
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeHidden();
      await page.waitForTimeout(400);
      const state = await trigger.evaluate((el) => ({
         focused: document.activeElement === el,
         focusVisible: el.matches(":focus-visible"),
         shadow: getComputedStyle(el).boxShadow,
      }));
      expect(state.focused).toBe(false);
      expect(state.focusVisible).toBe(false);
      expect(state.shadow).toBe("none");
   });

   test("keyboard open and Escape returns focus to the trigger with the ring", async ({ page, request }) => {
      await activeAnnual(request);
      await page.goto("/");
      const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      let focused = false;
      for (let press = 0; press < 25 && !focused; press += 1) {
         await page.keyboard.press("Tab");
         focused = await trigger.evaluate((el) => document.activeElement === el);
      }
      expect(focused, "the avatar trigger is reachable by keyboard tabbing").toBe(true);
      await page.keyboard.press("Enter");
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeHidden();
      // Keyboard close returns focus, and the focus-visible ring settles in after transition-all.
      await expect(trigger).toBeFocused();
      expect(await trigger.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
      await expect
         .poll(async () =>
            trigger.evaluate((el) => {
               const shadow = getComputedStyle(el).boxShadow;
               return shadow.split(/,(?![^(]*\))/).some((layer) => {
                  const color = layer.match(/rgba?\(([^)]*)\)/);
                  const spread = layer.match(/([\d.]+)px\s*$/);
                  if (!color || !spread || Number(spread[1]) <= 0) return false;
                  const parts = color[1].split(",");
                  const alpha = parts.length > 3 ? Number(parts[3]) : 1;
                  return alpha > 0.5;
               });
            }),
         )
         .toBe(true);
   });

   test("a click inside the open menu then Escape still returns focus and the ring to the avatar", async ({ page, request }) => {
      await activeAnnual(request);
      await page.goto("/");
      const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      await trigger.click();
      const menu = page.getByRole("menu");
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeVisible();
      // Click a non-interactive part of the open menu (the label/header area), then close with the keyboard:
      // the keydown switches the close back to keyboard-driven, so focus and the ring return.
      await menu.locator("div").first().click({ position: { x: 8, y: 4 }, force: true });
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeHidden();
      await expect(trigger).toBeFocused();
      expect(await trigger.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
      await expect
         .poll(async () =>
            trigger.evaluate((el) => {
               const shadow = getComputedStyle(el).boxShadow;
               return shadow.split(/,(?![^(]*\))/).some((layer) => {
                  const color = layer.match(/rgba?\(([^)]*)\)/);
                  const spread = layer.match(/([\d.]+)px\s*$/);
                  if (!color || !spread || Number(spread[1]) <= 0) return false;
                  const parts = color[1].split(",");
                  const alpha = parts.length > 3 ? Number(parts[3]) : 1;
                  return alpha > 0.5;
               });
            }),
         )
         .toBe(true);
   });

   test("the mark never appears for a free signed-in account, which keeps the pricing upsell and an unmarked avatar", async ({ page, request }) => {
      const response = await request.put(`${BILLING_API_ORIGIN}/__billing?status=none&scope=entitled`);
      expect(response.ok()).toBe(true);
      await page.goto("/tracks");
      await expect(page.getByRole("banner").getByRole("link", { name: "Premium", exact: true })).toHaveAttribute("href", "/pricing");
      expect(await page.getByRole("banner").getByRole("button", { name: "Account menu, Premium member" }).count()).toBe(0);
      const plainTrigger = page.getByRole("banner").getByRole("button", { name: "Account menu", exact: true });
      await expect(plainTrigger).toBeVisible();
      expect(await plainTrigger.locator(".border-premium").count()).toBe(0);
      expect(await plainTrigger.locator(".bg-premium").count()).toBe(0);
   });

   for (const scheme of ["light", "dark"] as const) {
      for (const width of [390, 768, 1440]) {
         test(`the premium member mark reads correctly in ${scheme} at ${width}`, async ({ page, request }) => {
            await activeAnnual(request);
            await page.setViewportSize({ width, height: 900 });
            await page.emulateMedia({ colorScheme: scheme });
            await page.goto("/tracks");
            if (width < 768) {
               // Below md the header's menu button is hidden and the row lives in the Account sheet
               // (owner decision 2026-12-27): the membership communication there is the row itself.
               await page.getByRole("button", { name: "Account" }).first().click();
               const row = page.getByRole("dialog", { name: "Account" }).getByRole("link", { name: /Premium membership/ });
               await expect(row).toBeVisible();
               expect(await row.getAttribute("href")).toBe("/account/billing");
            } else if (width < 1024) {
               // From md to lg the mark lives in the mobile drawer.
               await page.getByRole("button", { name: "Menu" }).click();
               const row = page.getByRole("link", { name: /Premium membership/ });
               await expect(row).toBeVisible();
               expect(await row.getAttribute("href")).toBe("/account/billing");
               await expect(row.locator(".border-premium").first()).toBeVisible();
            } else {
               const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
               await expect(trigger).toBeVisible();
               await expect(trigger.locator(".bg-premium")).toBeVisible();
               await trigger.focus();
               await page.keyboard.press("Enter");
               await expect(page.getByRole("menuitem", { name: /Premium membership/ })).toBeVisible();
            }
            expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)).toBe(false);
            await page.screenshot({ path: `test-results/premium-mark-${scheme}-${width}.png` });
         });
      }
   }
});

for (const colorScheme of ["light", "dark"] as const) {
   test(`the premium member mark keeps ring, seal and billing-row contrast in ${colorScheme}`, async ({ page, request }) => {
      await activeAnnual(request);
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      await trigger.focus();
      await page.keyboard.press("Enter");
      const billingItem = page.getByRole("menuitem", { name: /Premium membership/ });
      await expect(billingItem).toBeVisible();
      expect(await billingItem.getAttribute("href")).toBe("/account/billing");

      const ratios = await page.evaluate(() => {
         const luminance = (rgb: number[]): number => {
            const channel = rgb.map((v) => {
               const c = v / 255;
               return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
         };
         const parse = (color: string): number[] => color.match(/[\d.]+/g)!.map(Number);
         const effectiveBackground = (el: Element): number[] => {
            let node: Element | null = el;
            while (node) {
               const bg = parse(getComputedStyle(node).backgroundColor);
               if (bg.length >= 3 && (bg[3] ?? 1) > 0.9) return bg.slice(0, 3);
               node = node.parentElement;
            }
            return parse(getComputedStyle(document.body).backgroundColor).slice(0, 3);
         };
         const contrast = (fg: number[], bg: number[]): number => {
            const [l1, l2] = [luminance(fg), luminance(bg)];
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
         };
         const triggerButton = document.querySelector<HTMLElement>("button[aria-label='Account menu, Premium member']")!;
         const avatar = triggerButton.querySelector<HTMLElement>("span[class*='border-premium']")!;
         const seal = triggerButton.querySelector<HTMLElement>("span.bg-premium")!;
         const manageBilling = [...document.querySelectorAll<HTMLElement>("span")].find((el) => el.textContent === "Manage billing")!;
         return {
            ring: contrast(parse(getComputedStyle(avatar).borderColor).slice(0, 3), effectiveBackground(avatar)),
            seal: contrast(parse(getComputedStyle(seal).backgroundColor).slice(0, 3), effectiveBackground(seal.parentElement ?? seal)),
            manageBilling: contrast(parse(getComputedStyle(manageBilling).color).slice(0, 3), effectiveBackground(manageBilling)),
         };
      });
      expect(ratios.ring, `ring contrast in ${colorScheme}`).toBeGreaterThanOrEqual(3);
      expect(ratios.seal, `seal contrast in ${colorScheme}`).toBeGreaterThanOrEqual(3);
      expect(ratios.manageBilling, `Manage billing contrast in ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
   });

   test(`the avatar trigger keyboard focus ring reads at 3:1 or better in ${colorScheme}`, async ({ page, request }) => {
      await activeAnnual(request);
      await page.emulateMedia({ colorScheme });
      await page.goto("/");
      const trigger = page.getByRole("button", { name: "Account menu, Premium member" });
      await expect(trigger).toBeVisible();
      // Real keyboard input is the only reliable way to engage focus-visible modality: tab forward
      // through the header until the trigger holds focus (bounded; it is a few stops in).
      let focused = false;
      for (let press = 0; press < 25 && !focused; press += 1) {
         await page.keyboard.press("Tab");
         focused = await trigger.evaluate((el) => document.activeElement === el);
      }
      expect(focused, "the avatar trigger is reachable by keyboard tabbing").toBe(true);
      // transition-all animates the ring in: measuring mid-interpolation reads empty layers, so wait
      // until an opaque layer with real spread is present before reading colours.
      await expect
         .poll(async () =>
            trigger.evaluate((el) => {
               const shadow = getComputedStyle(el).boxShadow;
               return shadow.split(/,(?![^(]*\))/).some((layer) => {
                  const color = layer.match(/rgba?\(([^)]*)\)/);
                  const spread = layer.match(/([\d.]+)px\s*$/);
                  if (!color || !spread || Number(spread[1]) <= 0) return false;
                  const parts = color[1].split(",");
                  const alpha = parts.length > 3 ? Number(parts[3]) : 1;
                  return alpha > 0.5;
               });
            }),
         )
         .toBe(true);
      const measurement = await page.evaluate(() => {
         const luminance = (rgb: number[]): number => {
            const channel = rgb.map((v) => {
               const c = v / 255;
               return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
         };
         const parse = (color: string): number[] => color.match(/[\d.]+/g)!.map(Number);
         const effectiveBackground = (el: Element): number[] => {
            let node: Element | null = el;
            while (node) {
               const bg = parse(getComputedStyle(node).backgroundColor);
               if (bg.length >= 3 && (bg[3] ?? 1) > 0.9) return bg.slice(0, 3);
               node = node.parentElement;
            }
            return parse(getComputedStyle(document.body).backgroundColor).slice(0, 3);
         };
         const contrast = (fg: number[], bg: number[]): number => {
            const [l1, l2] = [luminance(fg), luminance(bg)];
            return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
         };
         const button = document.querySelector<HTMLElement>("button[aria-label='Account menu, Premium member']")!;
         const shadow = getComputedStyle(button).boxShadow;
         // ring-offset composes layered shadows: the ring itself is the widest layer (largest spread radius);
         // the narrower inner layer is the offset band in the background colour.
         let widest: { spread: number; color: string } | null = null;
         for (const layer of shadow.split(/,(?![^(]*\))/)) {
            const colorMatch = layer.match(/rgba?\([^)]*\)/);
            const spreadMatch = layer.match(/([\d.]+)px\s*(?:inset)?\s*$/);
            if (!colorMatch || !spreadMatch) continue;
            // Transparent empty-template layers are not a rendered ring: skip them.
            if ((parse(colorMatch[0])[3] ?? 1) < 0.5) continue;
            const spread = Number(spreadMatch[1]);
            if (!widest || spread > widest.spread) widest = { spread, color: colorMatch[0] };
         }
         return {
            shadow,
            ratio: widest ? contrast(parse(widest.color).slice(0, 3), effectiveBackground(button)) : 0,
         };
      });
      expect(measurement.shadow, `focus ring present in ${colorScheme}`).not.toBe("none");
      expect(measurement.ratio, `focus ring contrast in ${colorScheme}; shadow: ${measurement.shadow}`).toBeGreaterThanOrEqual(3);
   });
}

test("the Account sheet carries the billing row at least 44px tall", async ({ page, request }) => {
   await activeAnnual(request);
   await page.setViewportSize({ width: 390, height: 844 });
   await page.goto("/");
   // Below 768 px the sheet takes over everything only the menu held (owner decision 2026-12-27).
   await page.getByRole("button", { name: "Account" }).first().click();
   const sheet = page.getByRole("dialog", { name: "Account" });
   const row = sheet.getByRole("link", { name: /Premium membership/ });
   await expect(row).toBeVisible();
   expect(await row.getAttribute("href")).toBe("/account/billing");
   const box = await row.boundingBox();
   expect(box, "sheet row measurable").not.toBeNull();
   expect(box!.height).toBeGreaterThanOrEqual(44);
   // No element in the sheet carries the word "active".
   await expect(sheet).not.toContainText(/active/i);
});
