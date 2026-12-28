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

test.describe("the flashcard review", () => {
   test.use({ identity: "unentitled" });
   test.describe.configure({ mode: "serial" });

   test.beforeEach(async ({ page }) => {
      await mode(page, "ok");
   });

   test("Show answer turns the card: rotateY over 420 ms, backface-hidden faces, the hidden face unreachable", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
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
      await expect(page.locator("[data-flashcard-front]")).toBeVisible();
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
      await expect(page.locator("[data-flashcard-front]")).toBeVisible();
      await page.keyboard.press(" ");
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "false");
      await page.keyboard.press("2");
      await expect(page.locator("[data-flashcard-pill]")).toBeVisible();
   });

   test("the sitting ends: Done for today, and the locked cards are a count and nothing more", async ({ page }) => {
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      await expect(page.locator("[data-flashcard-front]")).toBeVisible();
      await expect(page.getByText("2 more cards with Premium")).toBeVisible();
      for (let position = 0; position < 3; position += 1) {
         await page.getByRole("button", { name: "Show answer" }).click();
         await page.getByRole("button", { name: "Almost" }).click();
         if (position < 2) await expect(page.locator("[data-flashcard-pill]")).toBeHidden({ timeout: 4000 });
      }
      await expect(page.locator("[data-flashcards-done]")).toBeVisible({ timeout: 6000 });
      await expect(page.locator("[data-flashcards-done]")).toContainText("Done for today.");
      await expect(page.locator("[data-flashcards-done]")).not.toContainText(/streak|mastered|in a row/i);
   });

   test("with reduced motion the answer simply appears: no turn, the same reachability", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/progress/flashcards?item=knowledge.harness-flashcards");
      const ring = page.locator("[data-flashcard-flip]");
      await expect(page.locator("[data-flashcard-front]")).toBeVisible();
      const duration = await ring.evaluate((el) => getComputedStyle(el).transitionDuration);
      // Chromium answers the disabled transition as 0s or its epsilon 1e-05s — either way there is no turn.
      expect(parseFloat(duration), "no turn with reduced motion").toBeLessThan(0.01);
      // The answer still appears in place of the question, reachable exactly as before.
      await page.getByRole("button", { name: "Show answer" }).click();
      await expect(page.locator("[data-flashcard-back]")).toHaveAttribute("aria-hidden", "false");
      await expect(page.locator("[data-flashcard-front]")).toHaveAttribute("aria-hidden", "true");
   });

   test("the entry points: Review n cards at the end of a Knowledge item, Due today on Progress", async ({ page }) => {
      // Knowledge end-of-item entry — the deck count, linked to the item-scoped sitting.
      await page.goto("/knowledge/catalog-e2e-sections");
      const entry = page.locator("[data-flashcard-entry]");
      await expect(entry, "the end-of-item entry shows for a signed-in reader").toBeVisible({ timeout: 10000 });
      await expect(entry.getByRole("link", { name: /Review 3 cards/ })).toBeVisible();
      // The Progress quiet row — the due count, one row in the quiet style.
      await page.goto("/progress");
      const row = page.locator("[data-flashcards-due-entry]");
      await expect(row, "the due row shows for a signed-in reader").toBeVisible({ timeout: 10000 });
      await expect(row).toContainText(/Due today: \d+ cards/);
      await expect(row.getByRole("link", { name: "Review" })).toHaveAttribute("href", "/progress/flashcards");
   });
});
