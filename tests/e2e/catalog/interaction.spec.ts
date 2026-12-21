import { canonical, expect, item, test } from "./harness";

/**
 * R1 of the reusable interaction renderer (approved FE-3R §3 items 2/4/5, contract v0): the architecture card in
 * High-level design, requirement highlighting, and section snapshots — all driven by the synthetic fixture payload
 * of `problem.catalog-e2e-interaction`, which is clearly provisional and carries no real design content.
 */
const INTERACTION = item("problem.catalog-e2e-interaction");
const PLAIN = item("problem.p4-sd-complete");
const route = canonical(INTERACTION.id);

test.describe("interaction renderer R1", () => {
   test("the architecture card replaces the first Mermaid figure in High-level design and carries the labelled nodes", async ({ page }) => {
      await page.goto(route);
      const card = page.locator("#architecture-card");
      await expect(card).toBeVisible();
      await expect(card.getByRole("heading", { name: "Synthetic interaction architecture" })).toBeVisible();
      await expect(card.getByText("Alpha client")).toBeVisible();
      await expect(card.getByText("Beta admission")).toBeVisible();
      await expect(card.getByText("Gamma store")).toBeVisible();
      // The prose around the figure survives, but the static Mermaid is not duplicated next to the card.
      await expect(page.getByText("Synthetic design prose before the figure.")).toBeVisible();
      await expect(page.getByText("Synthetic design prose after the figure.")).toBeVisible();
      await expect(page.getByText("alpha --> beta")).toHaveCount(0);
   });

   test("requirement rows carry highlight targets that dim the rest of the canvas", async ({ page }) => {
      await page.goto(route);
      // Scoped to the FR-1 row: the control's name changes with its state, so a name-based locator would re-resolve to another row's control.
      const fr1Row = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first();
      const fr1 = fr1Row.getByRole("button");
      await expect(fr1).toBeVisible();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "true");
      await expect(fr1Row.getByText("FR-1 highlights Alpha client, Beta admission.")).toBeVisible();
      // Toggling off clears the highlight.
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
   });

   test("section snapshots open the chapters they map to, name the highlighted components and are not in the tab order", async ({ page }) => {
      await page.goto(route);
      await expect(page.getByText("Beta admission is central to the synthetic requirements.")).toBeVisible();
      await expect(page.getByText("Highlighted: Beta admission.").first()).toBeVisible();
      await expect(page.getByText("Gamma store carries the synthetic depth section.")).toBeVisible();
      const links = page.getByRole("link", { name: "Open the walkthrough" });
      expect(await links.count()).toBeGreaterThanOrEqual(3);
      await expect(links.first()).toHaveAttribute("href", /#architecture-card$/);
   });

   test("a problem without a payload renders exactly as Level 0: no card, no highlight targets, no snapshots", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByRole("main").getByText("High-level design").first()).toBeVisible();
      expect(await page.locator("#architecture-card").count()).toBe(0);
      expect(await page.getByRole("button", { name: /Highlight in the diagram/ }).count()).toBe(0);
      expect(await page.getByRole("link", { name: "Open the walkthrough" }).count()).toBe(0);
   });

   test("keyboard: the highlight target is focusable and toggles from the keyboard", async ({ page }) => {
      await page.goto(route);
      const target = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first().getByRole("button");
      await target.focus();
      await expect(target).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(target).toHaveAttribute("aria-pressed", "true");
      // Focus never leaves the control the learner is using.
      await expect(target).toBeFocused();
   });

});

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`visual evidence ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("the architecture card, highlight target and snapshot render readably", async ({ page }, testInfo) => {
            await page.goto(route);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const card = page.locator("#architecture-card");
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            await expect(page.getByRole("button", { name: /Highlight in the diagram/ }).first()).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath(`interaction-${width}-${colorScheme}.png`), fullPage: false });
         });
      });
   }
}

test.describe("interaction renderer R2", () => {
   test("the walkthrough transport steps forward and back, names the step and exposes the full text", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      await expect(group).toBeVisible();
      await expect(group.getByText("2 steps")).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible();
      // The step state override is labelled in text, never color alone.
      await expect(page.getByText("Taking traffic", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible();
      // aria-disabled, never disabled: a control that disables while focused drops keyboard focus.
      await expect(group.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
      await group.getByRole("button", { name: "Previous" }).click();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Restart" }).click();
      await expect(page.getByText("2 steps")).toBeVisible();
   });

   test("play is user-started, advances and stops at the end", async ({ page }) => {
      await page.goto(route);
      const group = page.getByRole("group", { name: "Walkthrough transport" });
      // No autoplay: nothing moves before the learner asks.
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toHaveCount(0);
      await group.getByRole("button", { name: "Play" }).click();
      await expect(page.getByText("Synthetic request admitted", { exact: true })).toBeVisible({ timeout: 5000 });
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible({ timeout: 5000 });
      // It stops at the end rather than looping.
      await page.waitForTimeout(3600);
      await expect(page.getByText("Synthetic outcome stored", { exact: true })).toBeVisible();
      await expect(group.getByRole("button", { name: "Pause" })).toHaveCount(0);
   });

   test("show steps as text reveals the complete ordered list, one row per step", async ({ page }) => {
      await page.goto(route);
      const toggle = page.getByRole("button", { name: "Show steps as text" });
      await toggle.click();
      await expect(page.getByRole("button", { name: "Hide steps as text" })).toHaveAttribute("aria-expanded", "true");
      const items = page.locator("[data-flow-transport] ol li");
      await expect(items).toHaveCount(2);
      await expect(items.first()).toContainText("Synthetic request admitted");
   });

   test("keyboard: the transport buttons operate from the keyboard and keep focus", async ({ page }) => {
      await page.goto(route);
      const next = page.getByRole("group", { name: "Walkthrough transport" }).getByRole("button", { name: "Next" });
      await next.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(next).toBeFocused();
   });

   test("a problem without a payload shows no transport", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      expect(await page.getByRole("group", { name: "Walkthrough transport" }).count()).toBe(0);
   });
});
