import { canonical, expect, item, test } from "./harness";

/**
 * The Lesson surface of the flow diagram (RD-1 §6b with the design answers of 8076956664): the served
 * `educational_interactions` array, enhancement exactly at the fallback anchor, the same layout and views
 * for concept_flow — driven by the synthetic `lesson.catalog-e2e-conceptflow` fixture, which is clearly
 * provisional and carries no real educational content.
 *
 * Migration account: concept_flow carries no decision or core view (by the design ruling), and the failure
 * drill, the recovery scenario picker, the authored state labels, the inspector panel with its scales_with
 * shape and the "Show steps as text" toggle have no home in §6b — their pins are retired with the surfaces
 * while the components stay in the codebase unchanged. The scenario/inspector-driven step and part views,
 * the transport invariants and the anchor mechanics carry over, rewritten here.
 */
const LESSON = item("lesson.catalog-e2e-conceptflow");
const PLAIN = item("lesson.catalog-e2e-free");
const route = canonical(LESSON.id);
const CARD = "#architecture-card-interaction-lesson-catalog-e2e-conceptflow-figure-a";

test.describe("lesson concept_flow surface", () => {
   test.beforeEach(async ({ page }) => {
      // The wide diagram needs a frame of at least 640 px; with the Track sidebar auto-expanded the
      // default viewport falls under that and the design's narrow list correctly replaces it.
      await page.setViewportSize({ width: 1440, height: 900 });
   });

   test("the flow diagram replaces exactly the anchored mermaid fence inside its owning chapter", async ({ page }) => {
      await page.goto(route);
      const card = page.locator(CARD);
      await expect(card).toBeVisible();
      await expect(card.getByRole("button", { name: "Synthetic client" })).toBeVisible();
      await expect(card.getByRole("button", { name: "Synthetic server" })).toBeVisible();
      // The prose around the figure survives; the static Mermaid source is not duplicated next to the diagram.
      await expect(page.getByText("Prose before the figure.")).toBeVisible();
      await expect(page.getByText("Prose after the figure.")).toBeVisible();
      await expect(page.getByText("client-->server")).toHaveCount(0);
      // The figure numbers into the Lesson's figure sequence (FE-3L R3): the counter mechanism is wired.
      const eyebrow = await page.evaluate(() => {
         const el = document.querySelector("[data-figure-eyebrow]");
         return el ? getComputedStyle(el, "::after").content : null;
      });
      expect(eyebrow).toContain("counter(lesson-figure)");
      // The other chapter and the preamble render exactly as authored.
      await expect(page.getByText("Opening prose of the synthetic concept-flow lesson.")).toBeVisible();
      await expect(page.getByText("Closing prose of the synthetic lesson.")).toBeVisible();
   });

   test("the walkthrough rides the normal-flow scenario with step 1 on load", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough controls" });
      await expect(group).toBeVisible();
      // Step 1 on load: the kicker, the step title and its explanation, in the polite live region.
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "The client asks" })).toBeVisible();
      await expect(page.locator("[aria-live=\"polite\"]").getByText("The synthetic client sends its request.")).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "The server answers" })).toBeVisible();
   });

   test("the part view opens from a box with the inspector responsibility", async ({ page }) => {
      await page.goto(route);
      const client = page.locator(CARD).getByRole("button", { name: "Synthetic client" });
      await client.click();
      await expect(client).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("heading", { name: "Synthetic client" })).toBeVisible();
      await expect(page.getByText(/Asks the synthetic question/)).toBeVisible();
   });

   test("no decision or core controls render for concept_flow, however much the payload offers", async ({ page }) => {
      await page.goto(route);
      // The design ruling: concept_flow has no decision view and no core view — those controls never render.
      await expect(page.getByText("Decisions in this design")).toHaveCount(0);
   });

   test("a lesson without a payload renders exactly as static markdown: no diagram anywhere", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByText("Free lesson body marker.")).toBeVisible();
      await expect(page.locator("[id^='architecture-card']")).toHaveCount(0);
   });

   test("keyboard: the transport buttons are reachable and operable", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough controls" });
      const next = group.getByRole("button", { name: "Next" });
      await next.focus();
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "The server answers" })).toBeVisible();
   });
});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`lesson figure visual evidence ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("the anchored flow diagram renders readably inside the lesson stream", async ({ page }, testInfo) => {
            await page.goto(route);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const card = page.locator(CARD);
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            // Narrow or wide follows the frame width (item 7), not the viewport.
            const frameBox = await page.locator("[data-flow-frame]").boundingBox();
            if ((frameBox?.width ?? 0) < 640) {
               // Below 640 px of frame width the diagram swaps to the ordered lit-parts list (item 7).
               await expect(card.getByText(/of 2 parts in this step/)).toBeVisible();
               await expect(card.getByRole("listitem").first()).toBeVisible();
            } else {
               await expect(card.getByRole("button", { name: "Synthetic client" })).toBeVisible();
            }
            await page.screenshot({ path: testInfo.outputPath(`lesson-figure-${width}-${colorScheme}.png`), fullPage: false });
         });
      });
   }
}
