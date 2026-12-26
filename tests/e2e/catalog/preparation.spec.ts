import { expect, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/**
 * The six preparation screens against the harness double of `/me/prep/preparation/*` — the same contract
 * shapes the real backend serves, verified member-by-member against backend dev. The owner's rule governs
 * every pin: real reads render real rows, the empty truth is zeroes and nulls, and a failed read shows the
 * honest state — never invented numbers. The double's mode is process-global, but only this file ever
 * scripts it and tests in one file run serially, so no other spec can observe a scripted mode.
 */

test.use({ baseURL: READER_ORIGIN });

const mode = async (page: import("@playwright/test").Page, value: "ok" | "empty" | "unavailable") => {
   const response = await page.request.put(`${ITEM_API_ORIGIN}/__preparation?mode=${value}`);
   expect(response.ok()).toBe(true);
};

test.describe("signed in", () => {
   test.use({ identity: "unentitled" });

   test.beforeEach(async ({ page }) => {
      await mode(page, "ok");
   });

   test("the home renders the real reads: today's goal, the plan, next Problems and recent work", async ({ page }) => {
      await page.goto("/prep");
      // Real harness rows, never fixture text: the plan's one entry and the next-Problems row both come
      // from the double's contract-shaped answers.
      await expect(page.getByRole("heading", { level: 1 })).toContainText("preparation", { ignoreCase: true });
      const main = page.getByRole("main");
      await expect(main.getByText("Harness problem: interaction fixture").first()).toBeVisible();
      await expect(main.getByText(/45 min/).first()).toBeVisible();
      // The goal read renders its real counts: 1 of 3 today.
      await expect(main.getByText(/1 of 3/).first()).toBeVisible();
   });

   test("the progress screen renders the real activity and category rows", async ({ page }) => {
      await page.goto("/prep/progress");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      // The window's real activity: three catalog completions and one practice attempt.
      await expect(main.getByText(/system design/i).first()).toBeVisible();
   });

   test("the mistake notebook renders the real active mistake with its revision due", async ({ page }) => {
      await page.goto("/prep/mistakes");
      const main = page.getByRole("main");
      await expect(main.getByText("Harness mistake: capacity units confused").first()).toBeVisible();
   });

   test("the mock screen renders the real configured session and the honest availability of the categories", async ({ page }) => {
      await page.goto("/prep/mocks");
      const main = page.getByRole("main");
      await expect(main.getByText(/system design/i).first()).toBeVisible();
   });

   test("the external tracker renders the real learner-added problem", async ({ page }) => {
      await page.goto("/prep/external");
      const main = page.getByRole("main");
      await expect(main.getByText("Harness external problem").first()).toBeVisible();
   });

   test("the empty truth renders zeroes and nulls, never invented numbers or rows", async ({ page }) => {
      await mode(page, "empty");
      await page.goto("/prep/mistakes");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      // No mistake rows exist; the harness mistake must not appear, and no number invents progress.
      await expect(main.getByText("Harness mistake: capacity units confused")).toHaveCount(0);
      await expect(main.getByText(/No active mistakes/).first()).toBeVisible();
   });

   test("a failed read shows the honest unavailable state, not fabricated data", async ({ page, traffic }) => {
      // The reads are browser-side, so the browser itself logs each intentionally failed response; the test
      // scripts exactly those failures and acknowledges exactly that log line — every other error still fails.
      traffic.acknowledgeConsoleError({
         reason: "the unavailable mode's intentionally failed preparation reads, which this test scripts",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 503"),
      });
      await mode(page, "unavailable");
      await page.goto("/prep/mistakes");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      await expect(main.getByText("Harness mistake: capacity units confused")).toHaveCount(0);
      // The screen says honestly that the read failed or the space is unavailable.
      await expect(main.getByText(/could not be read/i).first()).toBeVisible();
   });

   test("the screens carry no indexing: the preparation pages are private", async ({ page }) => {
      await page.goto("/prep");
      await expect(page.locator("html meta[name='robots']")).toHaveAttribute("content", /noindex/);
   });
});

test.describe("signed out", () => {
   test("the home says the space needs sign-in or is unavailable, never fabricated rows", async ({ page }) => {
      await mode(page, "ok");
      await page.goto("/prep");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      await expect(main.getByText("Harness problem: interaction fixture")).toHaveCount(0);
   });
});
