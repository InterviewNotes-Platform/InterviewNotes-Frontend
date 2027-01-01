import { expect, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

/**
 * The catalogue flashcard review against the harness double (JR-1 §3.2, the owner-chosen flip): Show answer
 * turns the card over — rotateY over 420 ms, both faces backface-hidden, the hidden face unreachable — the
 * three choices rise in their reserved space, the plain Next pill, the keyboard, and the end of the sitting.
 * Synthetic harness cards only; the feature is behind the preparation flashcards flag, on in the reader build.
 */

test.use({ baseURL: READER_ORIGIN });

const mode = async (page: import("@playwright/test").Page, value: "ok" | "empty" | "unavailable") => {
   const response = await page.request.put(`${ITEM_API_ORIGIN}/__preparation?mode=${value}`);
   expect(response.ok()).toBe(true);
};

/** The margin design's entry: the overview answers first, and Start opens the sitting. */
const startSitting = async (page: import("@playwright/test").Page) => {
   await expect(page.locator("[data-flashcards-start]")).toBeVisible({ timeout: 10000 });
   await page.locator("[data-flashcards-start]").click();
   await expect(page.locator("[data-flashcard-front]")).toBeVisible();
};

test.describe("the flashcard review", () => {
   test.use({ identity: "unentitled" });
   test.describe.configure({ mode: "serial" });

   test.beforeEach(async ({ page }) => {
      await mode(page, "ok");
   });

   test("Show answer turns the card: rotateY over 420 ms, backface-hidden faces, the hidden face unreachable", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      const front = page.locator("[data-flashcard-front]");
      const back = page.locator("[data-flashcard-back]");
      await expect(front).toBeVisible();
      // Before the turn: the back is inert and aria-hidden — unreachable by keyboard or screen reader.
      await expect(back).toHaveAttribute("aria-hidden", "true");
      await expect(back).toHaveAttribute("inert", "");
      // The flip mechanics: the ring preserves 3d, the faces hide their backs.
      const mechanics = await page.locator("[data-flashcard-flip]").evaluate((el) => {
         const ring = getComputedStyle(el);
         const faces = Array.from(el.children).map((face) => getComputedStyle(face as Element).backfaceVisibility);
         return { transformStyle: ring.transformStyle, duration: ring.transitionDuration, faces };
      });
      expect(mechanics.transformStyle).toBe("preserve-3d");
      expect(mechanics.duration).toBe("0.42s");
      expect(mechanics.faces).toEqual(["hidden", "hidden"]);

      await page.getByRole("button", { name: "Show answer" }).click();
      // After the turn: the ring is rotated, the back is reachable and the front is not.
      await expect(back).toHaveAttribute("aria-hidden", "false");
      await expect(front).toHaveAttribute("aria-hidden", "true");
      await expect(front).toHaveAttribute("inert", "");
      // The turn takes 420 ms: read the end state, never mid-transition (the same lesson as the press test).
      await page.waitForTimeout(500);
      const rotated = await page.locator("[data-flashcard-flip]").evaluate((el) => getComputedStyle(el).transform);
      expect(rotated, "the ring really turns").toMatch(/matrix3d/);
      // The three choices and nothing scored.
      await expect(page.getByRole("button", { name: "Again" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Almost" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Knew it" })).toBeVisible();
   });

   test("a choice shows the plain Next pill, then the next card shows its front", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      await page.getByRole("button", { name: "Show answer" }).click();
      await page.getByRole("button", { name: "Knew it" }).click();
      // A new card's knew_it is step 2: in 3 days — a plain count, never a streak or a score.
      await expect(page.locator("[data-flashcard-pill]")).toHaveText("Next: in 3 days");
      await expect(page.locator("[data-flashcard-pill]")).not.toContainText(/streak|mastered/i);
      // Then the next card arrives showing its front: the second harness card.
      await expect(page.locator("[data-flashcard-front]")).toContainText("Which condition favours", { timeout: 4000 });
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "true");
   });

   test("the keyboard: Space turns the card, the number keys choose", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      await page.keyboard.press(" ");
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "false");
      await page.keyboard.press("2");
      await expect(page.locator("[data-flashcard-pill]")).toBeVisible();
   });

   test("the sitting ends: Done for today, and the locked cards are a count and nothing more", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      await expect(page.getByText("2 more cards with Premium")).toBeVisible();
      for (let position = 0; position < 3; position += 1) {
         await page.getByRole("button", { name: "Show answer" }).click();
         await page.getByRole("button", { name: "Almost" }).click();
         if (position < 2) await expect(page.locator("[data-flashcard-pill]")).toBeHidden({ timeout: 4000 });
      }
      await expect(page.locator("[data-flashcards-done]")).toBeVisible({ timeout: 6000 });
      await expect(page.locator("[data-flashcards-done]")).toContainText("Done for today");
      // The date is the server's own due_on, written like the other dates ("15 Jan") — never browser arithmetic.
      await expect(page.locator("[data-flashcards-done]")).toContainText(/Next cards are due \d{1,2} [A-Z][a-z]{2}\./, { timeout: 6000 });
      await expect(page.locator("[data-flashcards-done]")).not.toContainText(/streak|mastered|in a row/i);
   });

   test("the margin: the overview groups under the Lesson, the log files beside the card, the done page writes the days", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      // The overview answers first — never the card — grouped under the Lesson, one tick a card.
      const overview = page.locator("[data-flashcards-overview]");
      await expect(overview).toBeVisible({ timeout: 10000 });
      await expect(overview).toContainText("3 cards");
      const groups = page.locator("[data-flashcards-group]");
      await expect(groups).toHaveCount(1);
      await expect(groups.first().locator(".fc-group-ticks i")).toHaveCount(3);
      await page.locator("[data-flashcards-start]").click();
      // The log in the margin: three ticks, the card in hand the long one, nothing filed yet.
      const log = page.locator("[data-flashcard-log]");
      await expect(log).toBeVisible();
      await expect(log.locator("li")).toHaveCount(3);
      await expect(log.locator(".fc-now")).toHaveCount(1);
      await expect(log.locator(".fc-was")).toHaveCount(0);
      // A choice files the card: the tick fills with its return step — a day count, never a grade.
      await page.getByRole("button", { name: "Show answer" }).click();
      await page.getByRole("button", { name: "Knew it" }).click();
      await expect(log.locator(".fc-was")).toHaveCount(1, { timeout: 4000 });
      await expect(log.locator(".fc-was").first()).toContainText("3 days");
      await expect(log.locator(".fc-was").first()).not.toContainText(/streak|mastered|score/i);
      // Through the sitting: the done page writes what comes back under the day it comes back.
      for (let position = 0; position < 2; position += 1) {
         await expect(page.locator("[data-flashcard-pill]")).toBeHidden({ timeout: 4000 });
         await page.getByRole("button", { name: "Show answer" }).click();
         await page.getByRole("button", { name: "Almost" }).click();
      }
      const done = page.locator("[data-flashcards-done]");
      await expect(done).toBeVisible({ timeout: 6000 });
      // Three rows — one a card — the margin carries the ladder's days, and never a score.
      await expect(done.locator("[data-flashcards-done-row]")).toHaveCount(3);
      await expect(done).toContainText("Tomorrow");
      await expect(done).not.toContainText(/correct|score|streak|mastered/i);
   });

   test("a failed save keeps the card on screen: no advance, nothing filed, the rating live", async ({ page, traffic }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      // The harness write endpoint is faulted at the double: every review write fails. The read is
      // browser-side, so the browser itself logs the intentionally failed response — exactly that line
      // is acknowledged, and every other error still fails.
      traffic.acknowledgeConsoleError({
         reason: "the intentionally failed review write this test scripts",
         matches: (error) => error.includes("Failed to load resource: the server responded with a status of 500"),
      });
      await page.route("**/me/prep/preparation/flashcards/**/reviews", (route) => route.fulfill({ status: 500, body: "{}" }));
      await page.getByRole("button", { name: "Show answer" }).click();
      await page.getByRole("button", { name: "Knew it" }).click();
      // The design record's correction: the card stays, no pill ever shows, nothing files in the log.
      await expect(page.getByText("It will come back.")).toBeVisible({ timeout: 6000 });
      await expect(page.locator("[data-flashcard-pill]")).toBeHidden();
      await expect(page.locator("[data-flashcard-front]")).toContainText("Why does the harness design place a queue");
      await expect(page.locator("[data-flashcard-log] .fc-was")).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Knew it" })).toBeEnabled();
   });

   test("with reduced motion the answer simply appears: no turn, the same reachability", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      const ring = page.locator("[data-flashcard-flip]");
      const duration = await ring.evaluate((el) => getComputedStyle(el).transitionDuration);
      // Chromium answers the disabled transition as 0s or its epsilon 1e-05s — either way there is no turn.
      expect(parseFloat(duration), "no turn with reduced motion").toBeLessThan(0.01);
      // The answer still appears in place of the question, reachable exactly as before.
      await page.getByRole("button", { name: "Show answer" }).click();
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "false");
      await expect(page.locator("[data-flashcard-front]")).toHaveAttribute("aria-hidden", "true");
   });

   test("the front reads in serif, the faces share one height, and the controls sit above the phone tab bar", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 667 });
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      const front = page.locator("[data-flashcard-front]");
      await expect(front).toBeVisible();
      // The serif reaches the card outside the reader scope.
      const family = await front.locator("p").first().evaluate((el) => getComputedStyle(el).fontFamily);
      expect(family, "the serif applies outside the reader scope").toMatch(/Iowan|Palatino|serif/);
      // Both faces share one height: the answer is longer than the question and nothing spills. Measure only
      // after the turn's end state; a mid-transition bounding box is a moving projection, not the layout.
      const ring = page.locator("[data-flashcard-flip]");
      type TurnEndElement = HTMLElement & { turnEnd?: Promise<void> };
      await ring.evaluate((el) => {
         (el as TurnEndElement).turnEnd = new Promise<void>((resolve) => {
            el.addEventListener(
               "transitionend",
               (event) => {
                  if ((event as TransitionEvent).propertyName === "transform") resolve();
               },
               { once: true },
            );
         });
      });
      await page.getByRole("button", { name: "Show answer" }).click();
      await ring.evaluate((el) => (el as TurnEndElement).turnEnd);
      const back = page.locator("[data-flashcard-back]");
      const frontBox = await front.boundingBox();
      const backBox = await back.boundingBox();
      expect(Math.abs((frontBox?.height ?? 0) - (backBox?.height ?? 0)), "the faces share one height").toBeLessThan(2);
      const textBox = await back.locator("p").first().boundingBox();
      expect((textBox?.height ?? 0) + (textBox?.y ?? 0), "the answer never spills out of the card").toBeLessThanOrEqual((backBox?.y ?? 0) + (backBox?.height ?? 0) + 1);
      // The sticky controls clear the phone tab bar: their bottom edge sits above the tab bar's top.
      const controls = page.locator("[data-flashcard-choices]");
      const controlsBox = await controls.boundingBox();
      const tabsBox = await page.locator("[data-bottom-tabs]").boundingBox();
      expect((controlsBox?.y ?? 0) + (controlsBox?.height ?? 0), "the choices sit above the tab bar").toBeLessThanOrEqual((tabsBox?.y ?? 0) + 1);
   });

   test("focus follows the sitting: the answer after the turn, the next Show answer after a choice", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      await page.getByRole("button", { name: "Show answer" }).click();
      // The answer itself carries the focus after the turn.
      const answerFocused = await page.locator("[data-flashcard-back]").evaluate((el) => el === document.activeElement || el.contains(document.activeElement));
      expect(answerFocused, "focus moves to the answer").toBe(true);
      await page.getByRole("button", { name: "Knew it" }).click();
      // After the pill's moment the next card's Show answer carries it.
      await expect(page.locator("[data-flashcard-pill]")).toBeHidden({ timeout: 4000 });
      const showFocused = await page.getByRole("button", { name: "Show answer" }).evaluate((el) => el === document.activeElement);
      expect(showFocused, "focus moves to the next card's Show answer").toBe(true);
   });

   test("Space on another control presses that control, never turns the card", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await startSitting(page);
      // Focus the Show answer button and press Space: the button presses — the flip happens exactly once,
      // through the button's own activation, not the document listener.
      await page.getByRole("button", { name: "Show answer" }).focus();
      await page.keyboard.press(" ");
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "false");
      // And a choice button under Space is a press, not a card turn.
      await page.getByRole("button", { name: "Almost" }).focus();
      await page.keyboard.press(" ");
      await expect(page.locator("[data-flashcard-pill]")).toBeVisible();
   });

   test("the From line names the item and links to its section; the back link carries the item's own title", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.catalog-e2e-sections");
      await startSitting(page);
      // The item's own title from the public catalog index, linked to the item at the source section.
      const from = page.locator("[data-flashcard-front] [data-flashcard-from]");
      await expect(from, "the From line shows once the index answers").toBeVisible({ timeout: 10000 });
      const link = from.getByRole("link", { name: "Mixed Access Knowledge" });
      await expect(link).toHaveAttribute("href", "/knowledge/catalog-e2e-sections#harness-parts");
      // The back link names the item itself, never a generic label.
      await expect(page.getByRole("link", { name: /Mixed Access Knowledge/ }).first()).toBeVisible();
      // And inline code in backticks renders as a code span, the backticks gone.
      await page.getByRole("button", { name: "Show answer" }).click();
      const code = page.locator("[data-flashcard-back] code", { hasText: "enqueue(job)" });
      await expect(code, "the backtick span renders as code").toBeVisible();
      await expect(page.locator("[data-flashcard-back]")).not.toContainText("`");
   });

   test("the entry points: Review n cards at the end of a Knowledge item, Due today on Progress", async ({ page }) => {
      // Knowledge end-of-item entry — the deck count, linked to the item-scoped sitting.
      await page.goto("/knowledge/catalog-e2e-sections");
      const entry = page.locator("[data-flashcard-entry]");
      await expect(entry, "the end-of-item entry shows for a signed-in reader").toBeVisible({ timeout: 10000 });
      await expect(entry.getByRole("link", { name: /Review 3 cards/ })).toBeVisible();
      // The Progress entry — one item of the sections nav beside the mistake notebook, the link the count itself.
      await page.goto("/progress");
      const item = page.locator("[data-flashcards-due-entry]");
      await expect(item, "the due entry shows for a signed-in reader").toBeVisible({ timeout: 10000 });
      await expect(item.getByRole("link", { name: /Due today: \d+ cards/ })).toHaveAttribute("href", "/progress/flashcards");
   });
});
