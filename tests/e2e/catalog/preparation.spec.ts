import { expect, B1_ORIGIN, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/**
 * The preparation surfaces against the harness double of `/me/prep/preparation/*` — the same contract
 * shapes the real backend serves, verified member-by-member against backend dev — at their design-ruled
 * places (comment 8104874391): the merged `/progress` home, `/progress/mistakes`, `/practice/mocks` and
 * `/practice/coding`. The owner's rule governs every pin: real reads render real rows, the empty truth is
 * zeroes and nulls, and a failed read shows the honest state — never invented numbers. The double's mode
 * is process-global, but only this file ever scripts it and tests in one file run serially, so no other
 * spec can observe a scripted mode.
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

   test("the progress home renders the real reads: today's goal, the plan, evidence, next Problems and recent work", async ({ page }) => {
      await page.goto("/progress");
      await expect(page.getByRole("heading", { level: 1 })).toContainText("Progress");
      const main = page.getByRole("main");
      // Real harness rows, never fixture text: the plan's one entry and the next-Problems row both come
      // from the double's contract-shaped answers.
      await expect(main.getByText("Harness problem: interaction fixture").first()).toBeVisible();
      await expect(main.getByText("Next activity · 45 min")).toBeVisible();
      // The goal read renders its real counts: 1 of 3 today.
      await expect(main.getByText(/1 of 3/).first()).toBeVisible();
      // Progress as evidence is a section of the same page, not another address. Weak rows open only the
      // existing next-problem and mistake-notebook surfaces; there is no invented combined queue or score.
      await expect(main.getByText(/system design/i).first()).toBeVisible();
      await expect(main.getByRole("link", { name: "See next Problems for architecture" })).toHaveAttribute("href", "/progress#progress-next-heading");
      await expect(main.getByRole("link", { name: "Open mistake notebook for capacity" })).toHaveAttribute("href", "/progress/mistakes");
      // The way into the mistake notebook is here.
      await expect(main.getByRole("link", { name: "Mistake notebook", exact: true })).toHaveAttribute("href", "/progress/mistakes");
      await main.getByRole("link", { name: "See next Problems for architecture" }).click();
      await expect(page.locator("#progress-next-heading")).toBeFocused();
   });

   test("skills over time renders real evidence rows, exact support wording and attempt-specific links", async ({ page }) => {
      await page.goto("/progress/skills");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: "Skills over time" })).toBeVisible();
      await expect(main.getByRole("button", { name: /Architecture/ })).toBeVisible();
      await expect(main.getByText("Splitting the harness system").first()).toBeVisible();
      await expect(main.getByText("Part was there before your first hint. Part was written or changed after it.").first()).toBeVisible();
      await expect(main.getByRole("link", { name: "Written feedback is ready" }).first()).toHaveAttribute("href", "/practice/attempts/11111111-1111-4111-8111-111111111111");
      await expect(main.getByRole("link", { name: "Compare" }).first()).toHaveAttribute("href", "/practice/attempts/11111111-1111-4111-8111-111111111111/compare");
      await expect(main.getByText("problem.catalog-e2e-interaction")).toHaveCount(0);
      await expect(main.getByText(/\d+%|ready for interviews/i)).toHaveCount(0);
   });


   test.describe("on the practice-enabled build", () => {
      test.use({ baseURL: B1_ORIGIN });

      test("compare attempts renders own review first and immutable written feedback separately", async ({ page }) => {
         await page.goto("/practice/attempts/11111111-1111-4111-8111-111111111111/compare/22222222-2222-4222-8222-222222222222");
         const main = page.getByRole("main");
         await expect(main.getByRole("heading", { level: 1, name: "Compare attempts" })).toBeVisible();
         await expect(main.getByRole("tab", { name: "Your review" })).toHaveAttribute("aria-selected", "true");
         await expect(main.getByText("Prior exposure recorded")).toBeVisible();
         await expect(main.getByText("Met").first()).toBeVisible();
         await expect(main.getByText(/stronger than|weaker than/i)).toHaveCount(0);
         await main.getByRole("tab", { name: "Written feedback" }).click();
         await expect(main.getByText("Earlier harness feedback comment.")).toBeVisible();
         await expect(main.getByText("Later harness feedback comment.")).toBeVisible();
         await expect(main.getByText("The way AI checks an attempt changed. Read each one on its own.").first()).toBeVisible();
      });
   });

   test("the progress home carries the ordinary skills-over-time link", async ({ page }) => {
      await page.goto("/progress");
      await expect(page.getByRole("main").getByRole("link", { name: "Skills over time", exact: true })).toHaveAttribute("href", "/progress/skills");
   });

   test("the mistake notebook renders the real active mistake with its revision due", async ({ page }) => {
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await expect(main.getByText("Harness mistake: capacity units confused").first()).toBeVisible();
      await expect(main.getByText("Nothing resolved yet — resolved mistakes stay here as exportable history.")).toBeVisible();
   });

   test("the goal editor saves through the preparation profile and the cards re-read", async ({ page }) => {
      await page.goto("/progress");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "Change goals" }).click();
      await main.getByLabel("Daily goal").fill("4");
      await main.getByLabel("Weekly goal").fill("12");
      await main.getByRole("button", { name: "Save goals" }).click();
      await expect(main.getByText(/of 4/).first()).toBeVisible();
      await expect(main.getByText(/of 12/).first()).toBeVisible();
   });

   test("the mistake notebook saves a manual mistake, resolves it and records a revision outcome", async ({ page }) => {
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "Record a mistake" }).click();
      await main.getByLabel("Title").fill("Harness mistake: forgot backpressure");
      await main.getByLabel(/Detail/).fill("Harness write detail.");
      await main.getByLabel(/Topics/).fill("scaling, capacity");
      await main.getByRole("button", { name: "Save mistake" }).click();
      const written = main.locator('section[aria-labelledby="mistakes-active"] li', { hasText: "Harness mistake: forgot backpressure" }).first();
      await expect(written).toBeVisible();
      await expect(written.getByText("Topics: scaling, capacity")).toBeVisible();

      await written.getByRole("button", { name: "Mark resolved" }).click();
      await expect(main.locator("li", { hasText: "Harness mistake: forgot backpressure" }).getByRole("button", { name: "Make active again" }).first()).toBeVisible();

      await main.getByLabel(/Confidence \(1–5, optional\)/).first().selectOption("5");
      await main.getByRole("button", { name: /revision as remembered/ }).first().click();
      await expect(main.getByText(/due 2027-01-02/).first()).toBeVisible();
   });


   test("the preparation write double replays the same key and refuses a changed body under it", async ({ page }) => {
      const token = "e2e-unentitled-access-token";
      const mistakeBody = { title: "Harness idempotent mistake", detail: "", topic_keys: ["caching"], source_kind: "manual", status: "active" };
      const mistakeKey = "mc0123456789abcdef";
      const mistakeHeaders = { authorization: `Bearer ${token}`, "idempotency-key": mistakeKey };
      const firstMistake = await page.request.post(`${ITEM_API_ORIGIN}/me/prep/preparation/mistakes`, { headers: mistakeHeaders, data: mistakeBody });
      expect(firstMistake.status()).toBe(201);
      const replayedMistake = await page.request.post(`${ITEM_API_ORIGIN}/me/prep/preparation/mistakes`, { headers: mistakeHeaders, data: mistakeBody });
      expect(replayedMistake.status()).toBe(200);
      expect((await replayedMistake.json()).id).toBe((await firstMistake.json()).id);
      const changedMistake = await page.request.post(`${ITEM_API_ORIGIN}/me/prep/preparation/mistakes`, { headers: mistakeHeaders, data: { ...mistakeBody, title: "Changed under the same key" } });
      expect(changedMistake.status()).toBe(409);
      const mistakes = await page.request.get(`${ITEM_API_ORIGIN}/me/prep/preparation/mistakes?status=active`, { headers: { authorization: `Bearer ${token}` } });
      expect((await mistakes.json()).items.filter((row: { title: string }) => row.title === "Harness idempotent mistake")).toHaveLength(1);

      const revisionBody = { outcome: "successful", confidence: 5 };
      const revisionKey = "rc0123456789abcdef";
      const revisionHeaders = { authorization: `Bearer ${token}`, "idempotency-key": revisionKey };
      const revisionPath = `${ITEM_API_ORIGIN}/me/prep/preparation/mistakes/mistake-harness-1/revision-completions`;
      const firstRevision = await page.request.post(revisionPath, { headers: revisionHeaders, data: revisionBody });
      expect(firstRevision.status()).toBe(201);
      const replayedRevision = await page.request.post(revisionPath, { headers: revisionHeaders, data: revisionBody });
      expect(replayedRevision.status()).toBe(200);
      expect((await replayedRevision.json()).id).toBe((await firstRevision.json()).id);
      const changedRevision = await page.request.post(revisionPath, { headers: revisionHeaders, data: { ...revisionBody, confidence: 4 } });
      expect(changedRevision.status()).toBe(409);
   });

   test("the mock screen renders the real configured session and the honest availability of the categories", async ({ page }) => {
      await page.goto("/practice/mocks");
      const main = page.getByRole("main");
      await expect(main.getByText(/system design/i).first()).toBeVisible();
   });

   test("the practice-done-elsewhere tracker renders the real learner-added problem", async ({ page }) => {
      await page.goto("/practice/coding");
      const main = page.getByRole("main");
      await expect(main.getByText("Harness external problem").first()).toBeVisible();
   });

   test("the practice area page carries the way in: mocks and practice done elsewhere", async ({ page }) => {
      await page.goto("/practice");
      const main = page.getByRole("main");
      // The area page's quiet rows carry the way in — one row each, the row's button is the link.
      await expect(main.getByText("Mock interviews")).toBeVisible();
      await expect(main.locator('a[href="/practice/mocks"]').first()).toBeVisible();
      await expect(main.getByText("Coding roadmap")).toBeVisible();
      await expect(main.locator('a[href="/practice/coding"]').first()).toBeVisible();
   });

   test("the empty truth renders zeroes and nulls, never invented numbers or rows", async ({ page }) => {
      await mode(page, "empty");
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      // No mistake rows exist; the harness mistake must not appear, and no number invents progress.
      await expect(main.getByText("Harness mistake: capacity units confused")).toHaveCount(0);
      await expect(main.getByText(/No mistakes recorded/).first()).toBeVisible();
   });

   test("a failed read shows the honest unavailable state in its own section, not fabricated data", async ({ page, traffic }) => {
      // The reads are browser-side, so the browser itself logs each intentionally failed response; the test
      // scripts exactly those failures and acknowledges exactly that log line — every other error still fails.
      traffic.acknowledgeConsoleError({
         reason: "the unavailable mode's intentionally failed preparation reads, which this test scripts",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 503"),
      });
      await mode(page, "unavailable");
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      await expect(main.getByText("Harness mistake: capacity units confused")).toHaveCount(0);
      // The sections say honestly that the read failed.
      await expect(main.getByText(/could not be read/i).first()).toBeVisible();
   });

   test("the screens carry no indexing: the preparation surfaces are private", async ({ page }) => {
      for (const path of ["/progress", "/progress/mistakes", "/progress/skills", "/practice/mocks", "/practice/coding"]) {
         await page.goto(path);
         await expect(page.locator("html meta[name='robots']")).toHaveAttribute("content", /noindex/);
      }
   });
});

test.describe("signed out", () => {
   test("the screens show the sign-in state with a redirect back, never fabricated rows (integrator review point 3)", async ({ page }) => {
      await mode(page, "ok");
      for (const path of ["/progress", "/progress/mistakes", "/progress/skills", "/practice/mocks", "/practice/coding"]) {
         await page.goto(path);
         const main = page.getByRole("main");
         await expect(main).toBeVisible();
         // No harness row is ever fabricated for a signed-out reader…
         await expect(main.getByText("Harness problem: interaction fixture")).toHaveCount(0);
         // …and the answer is sign-in with a redirect back to exactly this path — not a retry that cannot help.
         await expect(main.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute("href", `/login?redirect=${encodeURIComponent(path)}`);
      }
   });
});
