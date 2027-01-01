import { expect, B1_ORIGIN, ITEM_API_ORIGIN, test } from "./harness";

/*
 * The design round's activation journey, run against the practice-on build: the gate the integrator ruled on —
 * no begin into a surface this deployment cannot host — means the design begin exists only where the practice
 * workspace exists and the behavioral begin only where the surface is API-backed. The ordinary reader build keeps the
 * practice flag off and, because the Prepare behavioral journey shares its compiled bundle, the in-browser fake source. Everything else is
 * the same harness double as the rest of the activation spec. Imaginary harness rows and identities only.
 */

test.use({ baseURL: B1_ORIGIN });

test.describe("signed in", () => {
   test.use({ identity: "unentitled_billing" });

   test.beforeEach(async ({ page }) => {
      const reseed = await page.request.put(`${ITEM_API_ORIGIN}/__prep-activation`);
      expect(reseed.ok()).toBe(true);
   });

   function acknowledgeLanding(traffic: import("./harness").Traffic) {
      traffic.acknowledgeConsoleError({
         reason: "the landing practice surface's own reads, which the activation slice does not wire and the harness does not serve",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404"),
      });
   }

   async function advancePast(page: import("@playwright/test").Page, sessions: string[]) {
      const headers = { Authorization: "Bearer e2e-unentitled-billing-access-token", "Content-Type": "application/json" };
      let keyCounter = 0;
      for (const session of sessions) {
         keyCounter += 1;
         const key = { "Idempotency-Key": `harnessadvance${Date.now()}${keyCounter}`.slice(0, 64) };
         const activation = session.endsWith("r1")
            ? await page.request.post(`${ITEM_API_ORIGIN}/me/prep/preparation/dsa/questions/IN-DSA-999/start`, { headers: { ...headers, ...key }, data: { preparation_mock_session_id: session } })
            : await page.request.post(`${ITEM_API_ORIGIN}/me/practice/attempts`, { headers: { ...headers, ...key }, data: { content_id: "problem.harness-design", mode: "self", target_seniority: "mid", preparation_mock_session_id: session } });
         expect(activation.ok()).toBe(true);
         const ended = await page.request.post(`${ITEM_API_ORIGIN}/me/prep/preparation/mock-sessions/${session}/abandon`, { headers });
         expect(ended.ok()).toBe(true);
      }
   }

   test("the design round begins through the practice surface's own start dialog", async ({ page, traffic }) => {
      acknowledgeLanding(traffic);
      // The rounds before it are activated and ended through the write seam directly, so the design round is
      // the current one — the chain's ordering is the cockpit's own, not this journey's subject.
      await advancePast(page, ["mixed-harness-2-r1"]);
      await page.goto("/practice/mocks/mixed-harness-2");
      const main = page.getByRole("main");

      // The design round begins through the practice surface's own start: the dialog opens, the level is
      // chosen, the create carries the round wrapper — interview format with the round's minutes.
      await main.getByRole("button", { name: "Begin the round" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("radio", { name: "Mid" }).click();
      await dialog.getByRole("button", { name: "Start practice" }).click();
      await expect(page).toHaveURL(/\/practice\/attempts\/harness-attempt-1/);

      // Back in the mock the design round is in progress — activated inside the create, never before.
      await page.goto("/practice/mocks/mixed-harness-2");
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();
   });


   test("the behavioral round begins and navigates to its own surface", async ({ page, traffic }) => {
      acknowledgeLanding(traffic);
      await advancePast(page, ["mixed-harness-2-r1", "mixed-harness-2-r2"]);
      await page.goto("/practice/mocks/mixed-harness-2");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "Begin the round" }).click();
      await expect(page).toHaveURL(/\/prepare\/behavioral/);
      await page.goto("/practice/mocks/mixed-harness-2");
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();
   });

});
