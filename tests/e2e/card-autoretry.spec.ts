import { STARTING_API_ORIGIN, STARTING_ORIGIN, expect, purgeSnapshots, sessionCookie, test } from "./catalog/harness";

// The ungated area cards retry by themselves while the API starts (S2): the starting page's own delays, one polite
// status line, the manual retry beside it — and the card comes back by itself once the API answers. The fake API's
// health answer is held until the test wakes it, exactly as the list-page gate tests simulate.
// The card reads the catalog, not the health probe: failing the catalog reads is what a starting API means for
// the card. The faults, never the health answer, are what this test holds and releases.
const wake = async (request: import("@playwright/test").APIRequestContext) => {
   await request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/items*", status: 503 } });
   await request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/tracks*", status: 503 } });
};
const awake = async (request: import("@playwright/test").APIRequestContext) => {
   await request.delete(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/items*" } });
   await request.delete(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/tracks*" } });
};

test.describe("the area card's automatic retry while the API starts (production mode)", () => {
   test.use({ baseURL: STARTING_ORIGIN });
   test.describe.configure({ mode: "serial", timeout: 120_000 });
   test.afterEach(({ request }) => awake(request));

   test("the card retries by itself with the polite status line and recovers when the API wakes", async ({ browser, request }) => {
      const context = await browser.newContext({ baseURL: STARTING_ORIGIN });
      const page = await context.newPage();
      try {
         // A copy written by any earlier starting-server test would serve first and no cold failure would exist.
         await purgeSnapshots(request, STARTING_ORIGIN);
         await wake(request);
         await page.goto("/tracks");
         // the card's reads fail against the starting API: the failure state with the manual retry…
         const card = page.locator("[data-next-step-card]");
         await expect(card.getByRole("button", { name: "Try again" })).toBeVisible({ timeout: 30_000 });
         // …and the one polite status line promising the automatic retry
         await expect(card.getByRole("status")).toContainText("Trying again automatically in 15 seconds");
         // the API wakes during the first wait; the retry fires at 15 s and the card recovers by itself
         await awake(request);
         await expect(card.locator("[data-card-meter]")).toBeVisible({ timeout: 30_000 });
         // recovered: no failure line remains
         await expect(card.getByRole("button", { name: "Try again" })).toHaveCount(0);
      } finally {
         await context.close();
      }
   });

   test("the Progress card waits through the retry before any Tracks failure is shown", async ({ browser, request }) => {
      const context = await browser.newContext({ baseURL: STARTING_ORIGIN });
      await context.addCookies([sessionCookie("unentitled", STARTING_ORIGIN)]);
      const page = await context.newPage();
      try {
         // The cold-instance premise is explicit: no earlier copy may answer through the injected failure.
         await purgeSnapshots(request, STARTING_ORIGIN);
         await wake(request);
         await page.goto("/progress");
         const card = page.locator("[data-next-step-card]");
         // The first cold failure is still a waiting card: the countdown is honest, and the failure title is not shown.
         await expect(card.getByRole("status")).toContainText("Trying again automatically in 15 seconds", { timeout: 30_000 });
         await expect(card.getByText("Couldn't load Tracks right now.")).toHaveCount(0);
         // The API wakes during the first wait; the retry fires at 15 s and the card arrives without the failure ever appearing.
         await awake(request);
         await expect(card.getByText("Start reading")).toBeVisible({ timeout: 30_000 });
         await expect(card.getByText("Couldn't load Tracks right now.")).toHaveCount(0);
      } finally {
         await context.close();
      }
   });
});
