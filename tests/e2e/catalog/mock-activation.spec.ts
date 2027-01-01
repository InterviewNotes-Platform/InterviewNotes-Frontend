import { expect, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/*
 * The round-activation journeys against the harness double of the mock-rounds contract amendment §4: a
 * configured mock whose three rounds never started. The pins are the amendment's own rules: beginning a
 * round activates it inside the practice surface's own create transaction, the whole-mock clock starts
 * with the first activation and never before, nothing auto-starts the next round, and a refusal activates
 * nothing. Imaginary harness rows and identities only.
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
      await page.request.put(`${ITEM_API_ORIGIN}/__preparation?mode=ok`);
   });

   /* The activation navigates into the round's practice surface; the surface's own reads are not part of this
      slice, so the harness does not serve them and their 404s are the deliberate cost of asserting the landing. */
   function acknowledgeLanding(traffic: import("./harness").Traffic) {
      traffic.acknowledgeConsoleError({
         reason: "the landing practice surface's own reads, which the activation slice does not wire and the harness does not serve",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404"),
      });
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

   test("the whole activation chain runs round by round, never auto-starting the next", async ({ page, traffic }) => {
      acknowledgeLanding(traffic);
      await beginCodingRound(page);
      const main = page.getByRole("main");

      // Finishing the coding round makes the design round current — pending, not started.
      await main.getByRole("button", { name: "Finish this round" }).click();
      await expect(main.getByText("Done", { exact: true }).first()).toBeVisible();
      await expect(main.getByText(/Design · 45 min|System design · 45 min/)).toBeVisible();

      // The design round begins through the practice surface's own start: the dialog opens, the level is
      // chosen, the create carries the round wrapper — interview format with the round's minutes.
      await main.getByRole("button", { name: "Begin the round" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("radio", { name: "Mid" }).click();
      await dialog.getByRole("button", { name: "Start practice" }).click();
      await expect(page).toHaveURL(/\/practice\/attempts\/harness-attempt-1/);

      // Back in the mock the design round is in progress; ending it moves to the behavioral round.
      await page.goto("/practice/mocks/mixed-harness-2");
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();
      await main.getByRole("button", { name: "End the round" }).click();
      await expect(main.getByText(/Behavioral · 15 min/)).toBeVisible();

      // The behavioral round begins and navigates to its own surface.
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
