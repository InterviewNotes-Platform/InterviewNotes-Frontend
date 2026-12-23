import { canonical, expect, item, test } from "./harness";

/**
 * The Lesson surface of the shared interaction renderer (contract v0 §6.1/§15): the served `educational_interactions`
 * array, concept_flow capability derivation from data-block presence, and enhancement exactly at the fallback anchor —
 * all driven by the synthetic `lesson.catalog-e2e-conceptflow` fixture, which is clearly provisional and carries no real
 * educational content.
 */
const LESSON = item("lesson.catalog-e2e-conceptflow");
const PLAIN = item("lesson.catalog-e2e-free");
const route = canonical(LESSON.id);

test.describe("lesson concept_flow surface", () => {
   test("the figure card replaces exactly the anchored mermaid fence inside its owning chapter", async ({ page }) => {
      await page.goto(route);
      const card = page.locator("#architecture-card-interaction-lesson-catalog-e2e-conceptflow-figure-a");
      await expect(card).toBeVisible();
      await expect(card.getByRole("heading", { name: "The synthetic request loop" })).toBeVisible();
      await expect(card.getByText("Synthetic client", { exact: true })).toBeVisible();
      await expect(card.getByText("Synthetic server", { exact: true })).toBeVisible();
      // The prose around the figure survives; the static Mermaid source is not duplicated next to the card.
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

   test("walkthrough derives from scenario presence with no capability boolean in the payload", async ({ page }) => {
      await page.goto(route);
      // The fixture payload carries no capabilities object at all: the transport appearing here is presence-derived.
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      await expect(group).toBeVisible();
      await expect(group.getByText("2 steps")).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByText("The client asks", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("The server answers", { exact: true })).toBeVisible();
      // The complete text equivalent rides along as the static alternative.
      await page.getByRole("button", { name: "Show steps as text" }).click();
      await expect(page.getByText("The synthetic client sends its request.")).toBeVisible();
   });

   test("the concept_flow inspector opens from a component with its scales_with shape", async ({ page }) => {
      await page.goto(route);
      await page.getByRole("button", { name: "Synthetic client" }).click();
      await expect(page.getByText("Asks the synthetic question.")).toBeVisible();
      await expect(page.getByText("Scales with")).toBeVisible();
      await expect(page.getByText("synthetic request rate")).toBeVisible();
      await expect(page.getByText("asking the wrong synthetic question")).toBeVisible();
      // The architecture_flow inspector labels do not appear in the concept_flow shape.
      await expect(page.getByText("Interfaces")).toHaveCount(0);
   });

   test("the failure drill carries the authored state label and the recovery scenario is offered", async ({ page }) => {
      await page.goto(route);
      await page.getByRole("button", { name: "What if: the loop jams" }).click();
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      await group.getByRole("button", { name: "Next" }).click();
      // FE-3L C3: the node's visible state text is the author's state_labels word, "jammed solid" —
      // never the fixed vocabulary word "Overloaded" — while colour, icon and border stay as before.
      const card = page.locator("[data-interactive-figure]");
      await expect(card.getByText("jammed solid", { exact: true })).toBeVisible();
      await expect(card.getByText("Overloaded", { exact: true })).toHaveCount(0);
      // The authored label replaces the fixed vocabulary (contract v0 §6.1): never "Overloaded" here.
      await expect(page.getByText("The server jams", { exact: true })).toBeVisible();
      // The recovery scenario is a scenario in its own right, titled as authored.
      await expect(page.getByRole("button", { name: "Recovery: the loop clears" })).toBeVisible();
   });

   test("a lesson without a payload renders exactly as static markdown: no card anywhere", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByText("Free lesson body marker.")).toBeVisible();
      await expect(page.locator("[id^='architecture-card']")).toHaveCount(0);
   });

   test("keyboard: the transport buttons are reachable and operable", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      const next = group.getByRole("button", { name: "Next" });
      await next.focus();
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByText("The client asks", { exact: true })).toBeVisible();
   });
});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`lesson figure visual evidence ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("the anchored figure card renders readably inside the lesson stream", async ({ page }, testInfo) => {
            await page.goto(route);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const card = page.locator("#architecture-card-interaction-lesson-catalog-e2e-conceptflow-figure-a");
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath(`lesson-figure-${width}-${colorScheme}.png`), fullPage: false });
         });
      });
   }
}
