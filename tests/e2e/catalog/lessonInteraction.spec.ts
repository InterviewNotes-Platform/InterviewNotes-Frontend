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
      // The other chapter and the preamble render exactly as authored.
      await expect(page.getByText("Opening prose of the synthetic concept-flow lesson.")).toBeVisible();
      await expect(page.getByText("Closing prose of the synthetic lesson.")).toBeVisible();
   });

   test("walkthrough derives from scenario presence with no capability boolean in the payload", async ({ page }) => {
      await page.goto(route);
      // The fixture payload carries no capabilities object at all: the transport appearing here is presence-derived.
      const next = page.getByRole("button", { name: "Next", exact: true });
      await expect(next).toBeVisible();
      await expect(page.getByText("The client asks").first()).toBeVisible();
      await next.click();
      await expect(page.getByText("The server answers").first()).toBeVisible();
      // The complete text equivalent rides along as the static alternative.
      await page.getByRole("button", { name: "Show steps as text" }).click();
      await expect(page.getByText("The synthetic client sends its request.")).toBeVisible();
   });

   test("a lesson without a payload renders exactly as static markdown: no card anywhere", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByText("Free lesson body marker.")).toBeVisible();
      await expect(page.locator("[id^='architecture-card']")).toHaveCount(0);
   });

   test("keyboard: the transport buttons are reachable and operable", async ({ page }) => {
      await page.goto(route);
      const next = page.getByRole("button", { name: "Next", exact: true });
      await next.focus();
      await expect(next).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(page.getByText("The server answers").first()).toBeVisible();
   });
});
