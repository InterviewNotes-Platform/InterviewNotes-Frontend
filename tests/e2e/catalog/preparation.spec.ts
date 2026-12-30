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

const preparationAuth = { authorization: "Bearer e2e-unentitled-access-token" };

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

   test("skills over time renders real evidence rows and exact support wording without practice-off destination links", async ({ page }) => {
      await page.goto("/progress/skills");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { level: 1, name: "Skills over time" })).toBeVisible();
      await expect(main.getByRole("button", { name: /Architecture/ })).toBeVisible();
      await expect(main.getByText("Splitting the harness system").first()).toBeVisible();
      await expect(main.getByText("Part was there before your first hint. Part was written or changed after it.").first()).toBeVisible();
      // The ordinary reader build deliberately has Practice off: the evidence remains readable, but the
      // attempt destinations would be 404s and therefore are not links here.
      await expect(main.getByText("Practice review is not available.").first()).toBeVisible();
      await expect(main.getByRole("link", { name: "Written feedback is ready" })).toHaveCount(0);
      await expect(main.getByRole("link", { name: "Compare" })).toHaveCount(0);
      await expect(main.getByText("problem.catalog-e2e-interaction")).toHaveCount(0);
      await expect(main.getByText(/\d+%|ready for interviews/i)).toHaveCount(0);
   });


   test.describe("on the practice-enabled build", () => {
      test.use({ baseURL: B1_ORIGIN });

      test("skills over time links attempt-specific review destinations", async ({ page }) => {
         await page.goto("/progress/skills");
         const main = page.getByRole("main");
         await expect(main.getByRole("heading", { level: 1, name: "Skills over time" })).toBeVisible();
         await expect(main.getByRole("link", { name: "Written feedback is ready" }).first()).toHaveAttribute("href", "/practice/attempts/11111111-1111-4111-8111-111111111111");
         await expect(main.getByRole("link", { name: "Compare" }).first()).toHaveAttribute("href", "/practice/attempts/11111111-1111-4111-8111-111111111111/compare");
      });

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

   test("a manual mistake still saves when the server refuses mistake drafts", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({
         reason: "the expected 404 when a composer first reads a missing mistake draft",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404"),
      });
      traffic.acknowledgeConsoleError({
         reason: "the pre-051 draft refusal this test scripts",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 422"),
      });
      const pre051 = await page.request.put(`${ITEM_API_ORIGIN}/__preparation?mode=ok&drafts=pre051`);
      expect(pre051.ok()).toBe(true);
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "Record a mistake" }).click();
      const refusedDraft = page.waitForResponse((response) => response.url().includes("/drafts/mistake%3Anew") && response.request().method() === "PUT" && response.status() === 422);
      await main.getByLabel(/What went wrong/).fill("Harness mistake: pre-051 typed text");
      await main.getByLabel(/Next time I will/).fill("Harness pre-051 detail.");
      await refusedDraft;
      await expect(main.getByLabel(/What went wrong/)).toHaveValue("Harness mistake: pre-051 typed text");
      await expect(main.getByLabel(/Next time I will/)).toHaveValue("Harness pre-051 detail.");
      await main.getByRole("button", { name: "Save mistake" }).click();
      await expect(main.getByRole("button", { name: /Harness mistake: pre-051 typed text/ })).toBeVisible();
   });

   test("the mistake notebook renders the real active mistake as an expandable trail stop", async ({ page }) => {
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      const stop = main.getByRole("button", { name: /Harness mistake: capacity units confused/ });
      await expect(stop).toBeVisible();
      await stop.click();
      await expect(main.getByText("Harness detail text.")).toBeVisible();
      await expect(main.getByRole("button", { name: /Got it/ })).toBeVisible();
   });

   test("the Today trail renders the real goal events and revision stop with the approved confidence words", async ({ page }) => {
      await page.goto("/progress/today");
      const main = page.getByRole("main");
      await expect(main.getByRole("heading", { name: "Today" })).toBeVisible();
      await expect(main.getByRole("heading", { name: "1 of 3 today" })).toBeVisible();
      await expect(main.getByText("4 of 15 this week")).toBeVisible();
      await expect(main.getByRole("button", { name: /Harness mistake: capacity units confused/ })).toBeVisible();
      await main.getByRole("button", { name: /Harness mistake: capacity units confused/ }).click();
      await main.getByRole("button", { name: /Got it/ }).click();
      for (const word of ["Not at all", "A little", "Fairly", "Mostly", "Very"]) await expect(main.getByRole("button", { name: new RegExp(`^${word}`) })).toBeVisible();
      await expect(main.getByText("Overdue")).toHaveCount(0);
      await expect(main.getByRole("link", { name: "All mistakes" })).toHaveAttribute("href", "/progress/mistakes");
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

   test("the mistakes trail creates, edits, revisits, puts away and deletes one manual mistake", async ({ page, traffic }) => {
      traffic.acknowledgeConsoleError({
         reason: "the expected 404 when a composer first reads a missing mistake draft",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404"),
      });
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await main.getByRole("button", { name: "Record a mistake" }).click();
      const createDraftPut = page.waitForResponse((response) => response.url().includes("/drafts/mistake%3Anew") && response.request().method() === "PUT" && response.ok());
      await main.getByLabel(/What went wrong/).fill("Harness mistake: forgot backpressure");
      await main.getByLabel(/Next time I will/).fill("Harness write detail.");
      await main.getByLabel(/^Topics/).fill("scaling, capacity");
      await createDraftPut;
      const createDraftPath = `${ITEM_API_ORIGIN}/me/prep/preparation/drafts/mistake%3Anew`;
      expect((await page.request.get(createDraftPath, { headers: preparationAuth })).status()).toBe(200);
      await main.getByRole("button", { name: "Save mistake" }).click();

      const written = main.getByRole("button", { name: /Harness mistake: forgot backpressure/ }).first();
      await expect(written).toBeVisible();
      expect((await page.request.get(createDraftPath, { headers: preparationAuth })).status()).toBe(404);
      const activeMistakes = (await (await page.request.get(`${ITEM_API_ORIGIN}/me/prep/preparation/mistakes?status=active&limit=100`, { headers: preparationAuth })).json()) as { items: { title: string; id: string }[] };
      const mistakeId = activeMistakes.items.find((row) => row.title === "Harness mistake: forgot backpressure")?.id;
      expect(mistakeId).toBeTruthy();
      await written.click();
      await main.getByRole("button", { name: "Edit", exact: true }).click();
      const editDraftPut = page.waitForResponse((response) => response.url().includes(`/drafts/mistake%3A${mistakeId}`) && response.request().method() === "PUT" && response.ok());
      await main.getByLabel(/What went wrong/).fill("Harness mistake: edited backpressure");
      await editDraftPut;
      const editDraftPath = `${ITEM_API_ORIGIN}/me/prep/preparation/drafts/mistake%3A${mistakeId}`;
      expect((await page.request.get(editDraftPath, { headers: preparationAuth })).status()).toBe(200);
      await main.getByRole("button", { name: "Save", exact: true }).click();

      const edited = main.getByRole("button", { name: /Harness mistake: edited backpressure/ }).first();
      expect((await page.request.get(editDraftPath, { headers: preparationAuth })).status()).toBe(404);
      await expect(edited).toBeVisible();
      // Saving an edit returns to the same already-open stop; reopen it only when the heading button is collapsed.
      if ((await edited.getAttribute("aria-expanded")) !== "true") await edited.click();
      await main.getByRole("button", { name: /Not yet/ }).click();
      await expect(main.getByRole("button", { name: /Not yet/ })).toHaveCount(0);

      await edited.click();
      await main.getByRole("button", { name: "Put away" }).click();
      await expect(main.getByRole("heading", { name: "Put away" })).toBeVisible();
      await edited.click();
      await main.getByRole("button", { name: "Edit", exact: true }).click();
      await main.getByRole("button", { name: "Delete", exact: true }).click();
      await main.getByRole("button", { name: "Delete for good?" }).click();
      await expect(main.getByRole("button", { name: /Harness mistake: edited backpressure/ })).toHaveCount(0);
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
      const revisionPath = `${ITEM_API_ORIGIN}/me/prep/preparation/mistakes/5f9a0a2e-0000-4000-8000-00000000e2e1/revision-completions`;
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

   test("the signed-in home carries the S7 Next-up island before Tracks with the harness reasons in server order", async ({ page }) => {
      await page.goto("/");
      const main = page.getByRole("main");
      const nextUp = main.locator('[data-s7-next-up]');
      await expect(nextUp.getByRole("heading", { name: "Next up", exact: true })).toBeVisible();
      await expect(nextUp.getByText("Harness problem: interaction fixture")).toBeVisible();
      await expect(nextUp.getByText("Mistake to revisit")).toBeVisible();
      await expect(nextUp.getByText("Less practised kind")).toBeVisible();
      await expect(nextUp.getByText("Or try")).toBeVisible();
      await expect(nextUp.getByText("Harness problem: second practice fixture")).toHaveCount(0);
      await expect(nextUp.getByText("Premium")).toHaveCount(0);
      const reasonText = await nextUp.locator('ul[aria-label="Why this one"]').first().innerText();
      for (const [left, right] of [
         ["Architecture", "Sizing"],
         ["Sizing", "Mistake to revisit"],
         ["Mistake to revisit", "Less practised kind"],
      ]) expect(reasonText.indexOf(left)).toBeLessThan(reasonText.indexOf(right));
      const islandText = await nextUp.innerText();
      expect(islandText.indexOf("Harness problem: interaction fixture")).toBeLessThan(islandText.indexOf("Harness problem: third practice fixture"));
      // The private island precedes the public Tracks; the signed-out test below proves the public page is unchanged.
      const positions = await main.evaluate((node) => {
         const island = node.querySelector('[data-s7-next-up]');
         const tracks = node.querySelector('[data-home-tracks], #tracks');
         return island && tracks ? island.compareDocumentPosition(tracks) : null;
      });
      expect(positions).not.toBeNull();
      expect(positions! & 4).toBeTruthy(); // Node.DOCUMENT_POSITION_FOLLOWING
   });

   test("the S7 topic overview and exact skill-topic view use the harness rows and filter only matching weak labels", async ({ page }) => {
      await page.goto("/progress");
      const main = page.getByRole("main");
      const topics = main.locator('[data-s7-topics]');
      await expect(topics.getByRole("heading", { name: "Topics", exact: true })).toBeVisible();
      await expect(topics.getByText("Architecture").first()).toBeVisible();
      await expect(topics.getByText("Needs work").first()).toBeVisible();
      await expect(topics.getByText("From your own notes")).toBeVisible();
      await expect(topics.getByText("capacity").first()).toBeVisible();

      await topics.getByRole("button", { name: /Architecture: Needs work/ }).first().click();
      await expect(topics.getByRole("heading", { name: "Architecture", exact: true })).toBeVisible();
      await expect(topics.locator('[data-s7-skill-evidence]').getByText("AI review")).toBeVisible();
      await expect(topics.locator('[data-s7-skill-evidence]').getByText("Flagged in 2 practices")).toBeVisible();
      await expect(topics.locator('[data-s7-practise-it]').getByText("Harness problem: interaction fixture")).toBeVisible();
      await expect(topics.locator('[data-s7-practise-it]').getByText("Harness problem: second practice fixture")).toHaveCount(0);
   });

   test("the S7 own-topic view stays separate from skill evidence and Problem suggestions", async ({ page }) => {
      await page.goto("/progress");
      const main = page.getByRole("main");
      const topics = main.locator('[data-s7-topics]');
      await topics.getByRole("button", { name: /capacity/ }).first().click();
      await expect(topics.getByText("Your own note")).toBeVisible();
      await expect(topics.getByRole("heading", { name: "capacity", exact: true })).toBeVisible();
      await expect(topics.getByText("Mistakes for this note are in your mistake notebook.")).toBeVisible();
      await expect(topics.getByText("AI review")).toHaveCount(0);
      await expect(topics.getByText("Practise it")).toHaveCount(0);
      await expect(topics.getByRole("link", { name: "See your mistakes" })).toHaveAttribute("href", "/progress/mistakes");
   });

   test("the empty truth renders zeroes and nulls, never invented numbers or rows", async ({ page }) => {
      await mode(page, "empty");
      await page.goto("/progress/mistakes");
      const main = page.getByRole("main");
      await expect(main).toBeVisible();
      // No mistake rows exist; the harness mistake must not appear, and no number invents progress.
      await expect(main.getByText("Harness mistake: capacity units confused")).toHaveCount(0);
      await expect(main.getByText(/No mistakes noted/).first()).toBeVisible();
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
      for (const path of ["/progress", "/progress/today", "/progress/mistakes", "/progress/skills", "/practice/mocks", "/practice/coding"]) {
         await page.goto(path);
         await expect(page.locator("html meta[name='robots']")).toHaveAttribute("content", /noindex/);
      }
   });
});

test.describe("signed in with Premium", () => {
   test.use({ identity: "entitled" });

   test.beforeEach(async ({ page }) => {
      await mode(page, "ok");
   });

   test("the S7 Next-up island shows an entitled Premium candidate with only the small tag", async ({ page }) => {
      await page.goto("/");
      const nextUp = page.getByRole("main").locator('[data-s7-next-up]');
      await expect(nextUp.getByText("Harness problem: interaction fixture")).toBeVisible();
      await expect(nextUp.getByText("Harness problem: second practice fixture")).toBeVisible();
      await expect(nextUp.getByText("Premium")).toBeVisible();
      const islandText = await nextUp.innerText();
      expect(islandText.indexOf("Harness problem: interaction fixture")).toBeLessThan(islandText.indexOf("Harness problem: second practice fixture"));
      expect(islandText.indexOf("Harness problem: second practice fixture")).toBeLessThan(islandText.indexOf("Harness problem: third practice fixture"));
   });
});

test.describe("signed out", () => {
   test("the screens show the sign-in state with a redirect back, never fabricated rows (integrator review point 3)", async ({ page }) => {
      await mode(page, "ok");
      for (const path of ["/progress", "/progress/today", "/progress/mistakes", "/progress/skills", "/practice/mocks", "/practice/coding"]) {
         await page.goto(path);
         const main = page.getByRole("main");
         await expect(main).toBeVisible();
         // No harness row is ever fabricated for a signed-out reader…
         await expect(main.getByText("Harness problem: interaction fixture")).toHaveCount(0);
         // …and the answer is sign-in with a redirect back to exactly this path — not a retry that cannot help.
         await expect(main.getByRole("link", { name: "Sign in" }).first()).toHaveAttribute("href", `/login?redirect=${encodeURIComponent(path)}`);
      }
   });

   test("the signed-out public homepage has no S7 private island or harness preparation data", async ({ page }) => {
      await mode(page, "ok");
      await page.goto("/");
      await expect(page.locator('[data-s7-next-up]')).toHaveCount(0);
      await expect(page.getByText("Harness problem: interaction fixture")).toHaveCount(0);
   });
});
