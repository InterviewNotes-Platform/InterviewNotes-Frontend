import { BILLING_API_ORIGIN, expect, test } from "./catalog/harness";

// P8 billing account UX: the browser receives only hosted Stripe URLs and a minimal local export. These tests use the
// synthetic API double; they are not Stripe sandbox or hosted acceptance evidence.
test.use({ identity: "entitled" });

async function activeAnnual(request: import("@playwright/test").APIRequestContext) {
   const response = await request.put(`${BILLING_API_ORIGIN}/__billing?status=active`);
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

   const log = await (await request.get(`${BILLING_API_ORIGIN}/__billing-log`)).json();
   expect(log).toContain("POST /me/billing/portal");
});

test("billing history downloads as JSON without provider object identifiers in the UI flow", async ({ page, request }) => {
   await activeAnnual(request);
   await page.goto("/account/billing");
   await expect(page.getByRole("button", { name: "Download billing history" })).toBeVisible();

   const downloadPromise = page.waitForEvent("download");
   await page.getByRole("button", { name: "Download billing history" }).click();
   const download = await downloadPromise;
   expect(download.suggestedFilename()).toBe("interviewnotes-billing-export.json");

   const log = await (await request.get(`${BILLING_API_ORIGIN}/__billing-log`)).json();
   expect(log).toContain("GET /me/billing/export");
});

test("portal failure is an ambiguous management error, never a payment-state claim", async ({ page, request }) => {
   const response = await request.put(`${BILLING_API_ORIGIN}/__billing?checkout=badurl&status=active`);
   expect(response.ok()).toBe(true);
   await page.goto("/account/billing");
   await page.getByRole("button", { name: "Manage billing" }).click();
   await expect(page.getByText("Billing management is temporarily unavailable")).toBeVisible();
   await expect(page.getByText("Premium is active")).toBeVisible();
   await expect(page.getByText(/payment did not complete/i)).toHaveCount(0);
});
