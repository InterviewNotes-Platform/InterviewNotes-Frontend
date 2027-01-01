import { expect, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/*
 * The round-activation journeys against the harness double of the mock-rounds contract amendment §4: a
 * configured mock whose three rounds never started. The pins are the amendment's own rules: beginning a
 * round activates it inside the practice surface's own create transaction, the whole-mock clock starts
 * with the first activation and never before, nothing auto-starts the next round, and a refusal activates
 * nothing. Imaginary harness rows and identities only.
 */

test.use({ baseURL: READER_ORIGIN });

test.describe("signed in", () => {
   test.use({ identity: "unentitled_billing" });

   test.beforeEach(async ({ page }) => {
      // The activation rows reseed through their own control: a mode reset anywhere else never touches them,
      // and this spec never resets the shared rows the other journeys are reading.
      const reseed = await page.request.put(`${ITEM_API_ORIGIN}/__prep-activation`);
      expect(reseed.ok()).toBe(true);
   });

   /* The activation navigates into the round's practice surface; the surface's own reads are not part of this
      slice, so the harness does not serve them and their 404s are the deliberate cost of asserting the landing. */
   function acknowledgeLanding(traffic: import("./harness").Traffic) {
      traffic.acknowledgeConsoleError({
         reason: "the landing practice surface's own reads, which the activation slice does not wire and the harness does not serve",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404"),
      });
   }

   /* Ends rounds without the screen: each is activated through its own write route and then abandoned, the
      same seam the cockpit's finish/end controls use, so the round after them becomes the current one. */
   async function advancePast(page: import("@playwright/test").Page, sessions: string[]) {
      // A fresh key per call: the write ledger replays a repeated key instead of executing, and this setup means to execute every time.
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

   async function beginCodingRound(page: import("@playwright/test").Page) {
      await page.goto("/practice/mocks/mixed-harness-2");
      const main = page.getByRole("main");
      await expect(main.getByText(/clock starts when you begin the first round/)).toBeVisible();
      await main.getByRole("button", { name: "Begin the round" }).click();
      // The activation navigates to the round's own surface; the round never starts by itself.
      await expect(page).toHaveURL(/\/prepare\/dsa\/questions\/IN-DSA-999/);
      await page.goto("/practice/mocks/mixed-harness-2");
   }

   test("the coding round begins, the clock starts, and the round reads in progress", async ({ page, traffic }) => {
      acknowledgeLanding(traffic);
      await beginCodingRound(page);
      const main = page.getByRole("main");
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();
      await expect(main.getByRole("timer")).toBeVisible();
      await expect(main.getByText(/clock starts when you begin the first round/)).toHaveCount(0);
      // The rounds not yet reached still read as they were — nothing started them.
      await expect(main.getByText("Not started", { exact: true }).first()).toBeVisible();
   });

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

   test("the same begin journey reads on a phone", async ({ page, traffic }) => {
      acknowledgeLanding(traffic);
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/practice/mocks/mixed-harness-2");
      const main = page.getByRole("main");
      await expect(main.getByRole("button", { name: "Begin the round" })).toBeVisible();
      await main.getByRole("button", { name: "Begin the round" }).click();
      await expect(page).toHaveURL(/\/prepare\/dsa\/questions\/IN-DSA-999/);
      await page.goto("/practice/mocks/mixed-harness-2");
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();
   });
});
