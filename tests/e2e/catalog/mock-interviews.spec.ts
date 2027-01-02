import { expect, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/*
 * The Earlier-mocks journeys against the harness double of the mock-rounds contract: one open mixed mock
 * with a round that ran, one running and one never started, plus the legacy single. The pins are the
 * amendment's own rules: the open mock is offered, never silently replaced; ending never removes the mock
 * and its never-started rounds read so; deleting asks first, says the practice work is kept and removes
 * only the mock. Imaginary harness rows only — no prompt or quality wording anywhere.
 */

test.use({ baseURL: READER_ORIGIN });

const mode = async (page: import("@playwright/test").Page, value: "ok" | "empty" | "unavailable" | "unified-off" | "unified-missing") => {
   const response = await page.request.put(`${ITEM_API_ORIGIN}/__preparation?mode=${value}`);
   expect(response.ok()).toBe(true);
};

test.describe("signed in", () => {
   test.use({ identity: "unentitled" });

   test.beforeEach(async ({ page }) => {
      await mode(page, "ok");
   });

   test("the list offers the open mock, the rail picks one, and the pane shows its rounds as activity only", async ({ page }) => {
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toContainText("Mock interviews");
      await expect(main.getByText(/You have a mock open/)).toBeVisible();
      await expect(main.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/practice/mocks/mixed-harness-1");

      // The rail holds the mixed mock and the legacy single in one list.
      const rail = main.getByRole("navigation", { name: "Earlier mocks" });
      await rail.getByRole("button", { name: /Harness rehearsal/ }).click();

      // The pane shows the rounds in order, each with its state as activity — never quality.
      const pane = main.getByRole("region", { name: /Harness rehearsal/ });
      await expect(pane.getByText(/System design · 45 min/)).toBeVisible();
      await expect(pane.getByText(/Behavioral · 15 min/)).toBeVisible();
      await expect(pane.getByText(/Low-level design · 45 min/)).toBeVisible();
      await expect(pane.getByText("In progress", { exact: true })).toBeVisible();
      await expect(main.getByText(/score|mastery|rank/i)).toHaveCount(0);
   });

   test("ending the mock asks first, then the mock stays in the list with its never-started round reading so", async ({ page }) => {
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: "Harness rehearsal" })).toBeVisible();

      // The end control asks first, and the ask says what is kept.
      await main.getByRole("button", { name: "End the mock" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText(/stays in Earlier mocks/)).toBeVisible();
      await dialog.getByRole("button", { name: "Keep it open" }).click();
      await expect(dialog).not.toBeVisible();
      await expect(main.getByText("In progress", { exact: true })).toBeVisible();

      // Confirming ends the mock: the running round reads Stopped, the never-started round reads Never
      // started, the one that ran stays Done — and the mock is still here, not deleted.
      await main.getByRole("button", { name: "End the mock" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "End the mock" }).click();
      await expect(main.getByText(/ended early/)).toBeVisible();
      await expect(main.getByText("Never started", { exact: true })).toBeVisible();
      await expect(main.getByText("Stopped", { exact: true })).toBeVisible();
      await expect(main.getByText("Done", { exact: true }).first()).toBeVisible();
      await expect(main.getByRole("button", { name: "End the mock" })).toHaveCount(0);

      // Back in the list the mock is still there and no longer offered as open.
      await main.getByRole("link", { name: "Back to Earlier mocks" }).click();
      await expect(page).toHaveURL(/\/practice\/mocks$/);
      await expect(main.getByRole("button", { name: /Harness rehearsal/ })).toBeVisible();
      await expect(main.getByText(/You have a mock open/)).toHaveCount(0);
   });

   test("the stopped drawing of an ended design round reads read-only and continues as a separate new attempt", async ({ page }) => {
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: "Harness rehearsal" })).toBeVisible();

      // End the mock so the rounds read in their ended states.
      await main.getByRole("button", { name: "End the mock" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "End the mock" }).click();
      await expect(main.getByText(/ended early/)).toBeVisible();

      // The design round that ran offers its stopped drawing; the behavioral round never does.
      const drawingButtons = main.getByRole("button", { name: "The drawing you stopped with" });
      await expect(drawingButtons).toHaveCount(1);
      await drawingButtons.click();

      // The capture renders read-only and labels itself as never the answer.
      await expect(main.getByText(/cannot be edited here, and it is not the answer/)).toBeVisible();
      await expect(main.getByText("Harness service", { exact: true })).toBeVisible();
      await expect(main.getByText("Harness store", { exact: true })).toBeVisible();

      // Continuation asks first and then lands on the separate new attempt.
      await main.getByRole("button", { name: "Continue as new practice" }).click();
      await expect(main.getByText(/nothing about the mock or its evaluation carries over/)).toBeVisible();
      await main.getByRole("button", { name: "Start the new attempt" }).click();
      await expect(page).toHaveURL(/\/practice\/attempts\/harness-attempt-copy/);
   });

   test("deleting asks first, says the practice work is kept, and removes only the mock", async ({ page }) => {
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: "Harness rehearsal" })).toBeVisible();
      await main.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog.getByText(/never removes your work/)).toBeVisible();
      await dialog.getByRole("button", { name: "Delete this mock" }).click();
      await expect(page).toHaveURL(/\/practice\/mocks$/);
      await expect(main.getByRole("button", { name: /Harness rehearsal/ })).toHaveCount(0);
      // The legacy single survives: deleting the mixed mock touched nothing else.
      await expect(main.getByRole("navigation", { name: "Earlier mocks" }).getByRole("button")).not.toHaveCount(0);
   });

   test("the delete from the list pane removes the mock after the same honest ask", async ({ page }) => {
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await main.getByRole("navigation", { name: "Earlier mocks" }).getByRole("button", { name: /Harness rehearsal/ }).click();
      const pane = main.getByRole("region", { name: /Harness rehearsal/ });
      await expect(pane).toBeVisible();
      await pane.getByRole("button", { name: "Delete" }).click();
      const dialog = page.getByRole("alertdialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Keep it" }).click();
      await expect(dialog).not.toBeVisible();
      await expect(main.getByRole("button", { name: /Harness rehearsal/ })).toBeVisible();
      await pane.getByRole("button", { name: "Delete" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "Delete this mock" }).click();
      await expect(main.getByRole("button", { name: /Harness rehearsal/ })).toHaveCount(0);
   });

   test("the empty truth says there are no mocks yet, and the unavailable read fails honestly", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the deliberate unavailable-mode 503 read this test performs", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 503") });
      await mode(page, "empty");
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await expect(main.getByText(/No mock interviews yet/)).toBeVisible();
      await mode(page, "unavailable");
      await page.reload();
      await expect(main.getByText(/could not be read/)).toBeVisible();
      await mode(page, "ok");
   });

   test("setting up from a served ready mock creates one atomic mock and starts no clock", async ({ page }) => {
      await page.goto("/practice/mocks/new");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1 })).toContainText("Set up a mock interview");
      const rail = main.getByRole("navigation", { name: "Ready mocks" });
      // Exactly the two served harness presets — never more, never invented.
      await expect(rail.getByRole("button")).toHaveCount(2);
      await rail.getByRole("button", { name: /Harness mixed rehearsal/ }).click();
      const pane = main.getByRole("region", { name: "Your rounds" });
      await expect(pane.getByText(/3 rounds, 120 min in all/)).toBeVisible();

      // Customise before start: move the story round first, trim the coding round to 30 minutes.
      await pane.getByRole("button", { name: "Move round 3 earlier" }).click();
      await pane.getByRole("button", { name: "Move round 2 earlier" }).click();
      await pane.getByRole("combobox", { name: "Minutes for round 3" }).selectOption("30");
      await pane.getByRole("button", { name: "Create the mock" }).click();
      await expect(page).toHaveURL(/\/practice\/mocks$/);
      // The new mock waits as set up, not started — creation never starts the clock.
      await expect(main.getByRole("button", { name: /A mock interview/ }).first()).toBeVisible();
      await expect(main.getByText(/Set up, not started/).first()).toBeVisible();
   });

   test("building your own mix round by round and removing one again", async ({ page }) => {
      await page.goto("/practice/mocks/new");
      const main = page.getByRole("main");
      const pane = main.getByRole("region", { name: "Your rounds" });
      await expect(pane.getByText(/Pick a ready mock or add a round/)).toBeVisible();
      await pane.getByRole("button", { name: "Coding" }).click();
      await pane.getByRole("button", { name: "Behavioral" }).click();
      await expect(pane.getByText(/2 rounds, 60 min in all/)).toBeVisible();
      await pane.getByRole("button", { name: "Remove round 1" }).click();
      await expect(pane.getByText(/1 round, 15 min in all/)).toBeVisible();
      await expect(pane.getByText(/You choose the story inside the round itself/)).toBeVisible();
   });

   test("the new-mock entry leads from Earlier mocks into set-up", async ({ page }) => {
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await main.getByRole("link", { name: "New mock" }).click();
      await expect(page).toHaveURL(/\/practice\/mocks\/new$/);
      await expect(main.getByRole("heading", { level: 1 })).toContainText("Set up a mock interview");
   });


   test("the running mock keeps one clock, offers finish and end for the live round, and never starts the next round by itself", async ({ page }) => {
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      const cockpit = main.getByRole("region", { name: "This mock while it runs" });
      await expect(cockpit).toBeVisible();

      // One continuous clock counts down; nothing about it blocks the round.
      await expect(cockpit.getByRole("timer")).toContainText(/5\d:/);
      await expect(cockpit.getByText(/left on the whole mock/)).toBeVisible();

      // The live Behavioral round offers finish and end; the never-started round offers nothing yet.
      await expect(cockpit.getByRole("button", { name: "Finish this round" })).toBeVisible();
      await expect(cockpit.getByRole("button", { name: "End the round" })).toBeVisible();
      await expect(cockpit.getByRole("button", { name: "Skip this round" })).toHaveCount(0);

      // Finishing reads the mock back: the round reads Done, the next round becomes current and pending
      // with its skip offered — and nothing about it started by itself.
      await cockpit.getByRole("button", { name: "Finish this round" }).click();
      await expect(cockpit.getByText("Done").first()).toBeVisible();
      await expect(cockpit.getByRole("button", { name: "Skip this round" })).toBeVisible();
      // The round reads Not started: nothing began it. The deliberate Begin control is the activation slice's
      // own path — present, inert until the learner chooses it, never fired by finishing the round before it.
      await expect(cockpit.getByText("Not started", { exact: true })).toBeVisible();

      // Skipping the last round ends the mock itself: the cockpit closes and the round reads Skipped in
      // the looking-back list — nothing about the next round ever started, because there is none.
      await cockpit.getByRole("button", { name: "Skip this round" }).click();
      await expect(main.getByText("Skipped")).toBeVisible();
   });

   test("ending the round stops it without touching the practice work", async ({ page }) => {
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      const cockpit = main.getByRole("region", { name: "This mock while it runs" });
      await expect(cockpit).toBeVisible();
      await cockpit.getByRole("button", { name: "End the round" }).click();
      await expect(cockpit.getByText("Stopped")).toBeVisible();
   });


   test("looking back writes the learner's own lines, ticks what to fix and previews the exact copy text", async ({ page }) => {
      // End the mock first: looking back belongs to the after-state, and both rounds that ran offer it.
      await page.goto("/practice/mocks/mixed-harness-1");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "End the mock" }).click();
      await page.getByRole("alertdialog").getByRole("button", { name: "End the mock" }).click();
      const looking = main.getByRole("region", { name: "Looking back" });
      await expect(looking).toBeVisible();

      // Round 1 ran and offers the three sections; the never-started round offers nothing.
      await expect(looking.getByText("Round 1: System design · 45 min")).toBeVisible();
      await expect(looking.getByText("Round 2: Behavioral · 15 min")).toBeVisible();
      await expect(looking.getByText(/Round 3/)).toHaveCount(0);
      await expect(looking.getByText("What went well").first()).toBeVisible();

      // Writing a line posts it against the round and shows it in the learner's own words.
      const toFix = looking.getByRole("region", { name: "What to fix — round 1" });
      await toFix.getByLabel("Add a line to What to fix").fill("Harness line: I lost the thread in the middle");
      await toFix.getByRole("button", { name: "Add" }).click();
      await expect(looking.getByText("Harness line: I lost the thread in the middle")).toBeVisible();

      // The tick is the learner's own bookkeeping, and removing asks no quality meaning of it.
      await looking.getByLabel('Mark "Harness line: I lost the thread in the middle" as worked on').click();
      await expect(looking.getByText("Harness line: I lost the thread in the middle")).toHaveClass(/line-through/);

      // The copy control shows the exact text before anything is copied.
      await looking.getByRole("button", { name: "Copy for my own AI" }).click();
      await expect(looking.getByText(/Exactly this text goes to your clipboard/)).toBeVisible();
      await expect(looking.getByText(/Harness line: I lost the thread in the middle \(worked on\)/)).toBeVisible();
      await looking.getByRole("button", { name: "Close" }).click();

      // Removing a line takes it away.
      await looking.getByLabel('Remove "Harness line: I lost the thread in the middle"').click();
      await expect(looking.getByText("Harness line: I lost the thread in the middle")).toHaveCount(0);
   });

   test.describe("on a phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });

      test("every control is reachable at the phone width: rail, pane, end and delete", async ({ page }) => {
         await page.goto("/practice/mocks");
         const main = page.getByRole("main");
         await main.getByRole("navigation", { name: "Earlier mocks" }).getByRole("button", { name: /Harness rehearsal/ }).click();
         const pane = main.getByRole("region", { name: /Harness rehearsal/ });
         await expect(pane.getByRole("button", { name: "Delete" })).toBeVisible();
         await expect(pane.getByRole("link", { name: "Open this mock" })).toBeVisible();
         // Nothing overflows the viewport: the widest content stays inside 390px.
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow).toBeLessThanOrEqual(1);

         await page.goto("/practice/mocks/mixed-harness-1");
         await expect(main.getByRole("button", { name: "End the mock" })).toBeVisible();
         await expect(main.getByRole("button", { name: "Delete" })).toBeVisible();
         const phoneOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(phoneOverflow).toBeLessThanOrEqual(1);
      });

      test("every set-up control stays reachable at the phone width, including Remove", async ({ page }) => {
         await page.goto("/practice/mocks/new");
         const main = page.getByRole("main");
         const rail = main.getByRole("navigation", { name: "Ready mocks" });
         await rail.getByRole("button", { name: /Harness mixed rehearsal/ }).click();
         const pane = main.getByRole("region", { name: "Your rounds" });
         // The 960px cut-off fault of the preview, pinned absent at the phone width: every round's Remove,
         // move and minutes controls are visible and inside the viewport.
         await expect(pane.getByRole("button", { name: "Remove round 1" })).toBeVisible();
         await expect(pane.getByRole("button", { name: "Move round 1 later" })).toBeVisible();
         await expect(pane.getByRole("combobox", { name: "Minutes for round 1" })).toBeVisible();
         await expect(pane.getByRole("button", { name: "Create the mock" })).toBeVisible();
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow).toBeLessThanOrEqual(1);
      });

      test("the open stopped-drawing panel stays inside the phone width", async ({ page }, testInfo) => {
         await page.goto("/practice/mocks/mixed-harness-1");
         const main = page.getByRole("main");
         await main.getByRole("button", { name: "End the mock" }).click();
         await page.getByRole("alertdialog").getByRole("button", { name: "End the mock" }).click();
         await expect(main.getByText(/ended early/)).toBeVisible();

         await main.getByRole("button", { name: "The drawing you stopped with" }).click();
         await expect(main.getByText(/cannot be edited here, and it is not the answer/)).toBeVisible();
         await expect(main.getByText("Harness service", { exact: true })).toBeVisible();
         await expect(main.getByRole("button", { name: "Continue as new practice" })).toBeVisible();

         // The panel, its drawing and the continuation control all render inside 390px.
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow).toBeLessThanOrEqual(1);
         const panel = await main.getByTestId("mock-round-drawing").boundingBox();
         expect(panel, "drawing panel measurable").not.toBeNull();
         expect(panel!.x, "panel inside the viewport on the left").toBeGreaterThanOrEqual(-1);
         expect(panel!.x + panel!.width, "panel inside the viewport on the right").toBeLessThanOrEqual(390 + 1);

         // The confirmation row and its buttons stay inside the width as well.
         await main.getByRole("button", { name: "Continue as new practice" }).click();
         await expect(main.getByText(/nothing about the mock or its evaluation carries over/)).toBeVisible();
         await expect(main.getByRole("button", { name: "Start the new attempt" })).toBeVisible();
         const confirmOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(confirmOverflow).toBeLessThanOrEqual(1);
         await page.screenshot({ path: testInfo.outputPath("mock-round-drawing-390.png"), fullPage: false });
      });
   });

   test("where the unified list answers feature-disabled the page renders the single-mock list unchanged", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the deliberate preparation_feature_disabled 403 this test scripts", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 403") });
      await mode(page, "unified-off");
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await expect(main.getByText(/Timed practice you configure yourself/)).toBeVisible();
      // The legacy row reads exactly as the single-mock list always showed it — no rail, no multi-round entries.
      await expect(main.getByText(/System design · 45 min/)).toBeVisible();
      await expect(main.getByText("Completed", { exact: true })).toBeVisible();
      await expect(main.getByRole("navigation", { name: "Earlier mocks" })).toHaveCount(0);
      await expect(main.locator('a[href="/practice/mocks/new"]')).toHaveCount(0);
   });

   test("where the unified list is absent the page renders the single-mock list unchanged", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({ reason: "the deliberate absent-route 404 this test scripts", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
      await mode(page, "unified-missing");
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await expect(main.getByText(/Timed practice you configure yourself/)).toBeVisible();
      await expect(main.getByText("Completed", { exact: true })).toBeVisible();
      await expect(main.getByRole("navigation", { name: "Earlier mocks" })).toHaveCount(0);
   });
});
