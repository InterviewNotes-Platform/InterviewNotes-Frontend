import type { Page } from "@playwright/test";
import { canonical, expect, expectNoCanary, item, test, track } from "./harness";

// FE-3 §6.4, AC-4, AC-10: a Module's own page.
const CURRICULUM = track("p2-t4-curriculum");
const [FOUNDATIONS, DEPTH, NEXT] = CURRICULUM.modules;
const LESSON = item("lesson.p2-t4-foundations");
const PRACTICE = item("problem.p2-t4-practice");
const PREMIUM = item("lesson.p2-t4-premium-depth");

const main = (page: Page) => page.getByRole("main");
const route = (key: string) => `${canonical(CURRICULUM.id)}/modules/${key}`;
const part = (page: Page, name: string) => main(page).getByRole("region", { name, exact: true });
const toggle = (page: Page, name: string) => part(page, name).getByRole("button");

test("answers 200 and shows where the Module sits, its Lessons open and its practice closed", async ({ page }) => {
   expect((await page.goto(route(FOUNDATIONS.key)))?.status()).toBe(200);
   await expect(main(page).getByRole("heading", { level: 1 })).toHaveText(FOUNDATIONS.title);
   await expect(main(page).getByText(`Module 1 of ${CURRICULUM.modules.length}`)).toBeVisible();
   await expect(main(page).getByRole("navigation", { name: "Breadcrumb" })).toHaveText(`Tracks/${CURRICULUM.title}/Module 1`);
   await expect(toggle(page, "Lessons")).toHaveAttribute("aria-expanded", "true");
   await expect(part(page, "Lessons").getByRole("link")).toContainText(LESSON.title);
   await expect(toggle(page, "Practice")).toHaveAttribute("aria-expanded", "false");
   await expect(part(page, "Practice").getByRole("link")).toHaveCount(0);
   await expect(main(page).getByText(/outcome|prerequisite/i)).toHaveCount(0);
});

test("a section toggles by keyboard, keeps focus, and is remembered for the tab", async ({ page }) => {
   await page.goto(route(FOUNDATIONS.key));
   const practice = toggle(page, "Practice");
   await practice.focus();
   await page.keyboard.press("Enter");
   await expect(practice).toHaveAttribute("aria-expanded", "true");
   await expect(practice).toBeFocused();
   await expect(part(page, "Practice").getByRole("link")).toHaveAttribute("href", canonical(PRACTICE.id));

   await page.reload();
   await expect(toggle(page, "Practice")).toHaveAttribute("aria-expanded", "true");
   await toggle(page, "Practice").click();
   await expect(toggle(page, "Practice")).toHaveAttribute("aria-expanded", "false");
});

test("a Premium step is marked and linked, and its body is nowhere in the page", async ({ page, traffic }) => {
   await page.goto(route(DEPTH.key));
   const row = part(page, "Lessons").getByRole("link");
   await expect(row).toContainText("Premium");
   await expect(row).toHaveAttribute("href", canonical(PREMIUM.id));
   await expectNoCanary(page, traffic, route(DEPTH.key), "signed-out");
});

test("an empty Module says so, and an unknown one is a 404", async ({ page, request }) => {
   await page.goto(route(NEXT.key));
   await expect(main(page).getByText("No published steps yet")).toBeVisible();
   expect((await request.get(route("no-such-module"))).status()).toBe(404);
});

for (const width of [390, 768, 1024, 1280, 1440]) {
   test(`at ${width} the page does not overflow and its rows are at least 44px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route(FOUNDATIONS.key));
      for (const row of await part(page, "Lessons").getByRole("link").all()) expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
   });
}
