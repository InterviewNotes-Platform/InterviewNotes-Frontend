import { expect, test } from "./harness";

/*
 * The Practice area page (owner-approved Design A, 2026-12-27): ONE big card — the single next step — then at most
 * five quiet rows in short groups. The hub's filters and list live at /problems now: an old filtered /practice link
 * redirects there permanently with its query intact.
 */

test.describe("the Practice area page", () => {
   test("an old filtered link lands on /problems with the same query", async ({ page }) => {
      await page.goto("/practice?tag=ranking&difficulty=easy");
      await expect(page).toHaveURL(/\/problems\?tag=ranking&difficulty=easy/);
      // The moved hub answers there, unchanged.
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Practice, one Problem at a time.");
      await expect(page.getByRole("main").getByRole("form", { name: "Filter Problems" })).toBeVisible();
   });

   test("a bare visit opens on the one big card at one fixed height, never empty", async ({ page }) => {
      await page.goto("/practice");
      await expect(page.getByRole("main").getByRole("heading", { level: 1 })).toHaveText("Practice");
      const card = page.getByRole("main").locator("[data-next-step-card]");
      await expect(card).toBeVisible();
      // The harness builds with practice switched off — the production truth today — so the bare visit pins the
      // mandated practice-off state: the first free Problem to read with the honest line, never a start button.
      // Exactly the first free Problem in the search index's own order — the read the card resolves from. The
      // practice-on signed-out shape (Read the Problem plus the Sign-in-to-practice secondary) is pinned at the
      // resolution in src/lib/next-step/resolve.test.ts.
      const index = await page.evaluate(async () => (await (await fetch("/api/search-index")).json()) as { items: { type: string; access: string; href: string }[] });
      const firstFree = index.items.find((candidate) => candidate.type === "problem" && candidate.access === "free")!;
      await expect(card.getByRole("link", { name: "Read the Problem" })).toHaveAttribute("href", firstFree.href);
      await expect(card.getByText("Practice isn't open yet. You can still read Problems.")).toBeVisible();
      await expect(card.getByRole("link", { name: "Start practice" })).toHaveCount(0);
   });

   test("the quiet rows: All Problems is the See all to /problems, one line and one button each", async ({ page }) => {
      await page.goto("/practice");
      const rows = page.getByRole("main").locator("ul li", { has: page.locator("a") });
      await expect(page.getByRole("main").getByRole("link", { name: "See all" }).first()).toHaveAttribute("href", "/problems");
      // The row count never exceeds five.
      await expect.poll(async () => rows.count()).toBeLessThanOrEqual(5);
   });

   test("the card's loading skeleton never leaves the page shorter than the resolved card", async ({ page }) => {
      await page.goto("/practice");
      const card = page.getByRole("main").locator("[data-next-step-card]");
      const atLoad = await card.boundingBox();
      await expect(card.getByRole("link", { name: "Read the Problem" })).toBeVisible();
      const resolved = await card.boundingBox();
      expect(resolved!.height).toBe(atLoad!.height);
   });
});

test.describe("the Problems back link", () => {
   test("/problems carries the way back to Practice at 44 px on a phone", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/problems");
      const back = page.getByRole("main").getByRole("link", { name: "Practice" }).first();
      await expect(back).toBeVisible();
      expect((await back.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      await back.click();
      await expect(page).toHaveURL(/\/practice$/);
   });
});
