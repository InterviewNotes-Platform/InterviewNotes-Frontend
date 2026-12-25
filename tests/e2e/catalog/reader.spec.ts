import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// FE-3 §7: the column reader, the phone reader, Focus and the remembered preference (AC-11 to AC-14, AC-29).
const LONG = item("lesson.p2-t5-long");
const NEXT = item("lesson.p2-t5-premium");
const route = canonical(LONG.id);

const reader = (page: Page) => page.locator("[data-reader]");
const column = (page: Page) => page.locator("[data-lesson-reader]");
const onThisPage = (page: Page) => page.getByRole("navigation", { name: "On this page" });
const panel = (page: Page) => page.getByRole("navigation", { name: "Track contents" });
const rail = (page: Page) => page.getByRole("complementary", { name: "Track navigation" });
const trackBar = (page: Page) => page.getByRole("navigation", { name: "Tracks", exact: true });
const steps = (page: Page) => page.getByRole("navigation", { name: "Lesson steps" });
const menu = (page: Page) => page.getByRole("button", { name: "Reading preferences" });
const focusButton = (page: Page) => page.getByRole("button", { name: "Focus" });
const radio = (page: Page, name: string) => page.getByRole("radio", { name });
const prefsCookie = async (page: Page) => (await page.context().cookies()).find(({ name }) => name === "in_reader_prefs")?.value;
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const fontSize = (page: Page) =>
   column(page).locator("[data-catalog-body] p").first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));

test.describe("at 1440", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("three columns, the current item marked, and On this page follows the reading position", async ({ page }) => {
      await page.goto(route);
      await expect(panel(page).locator("[aria-current='page']")).toHaveAttribute("href", route);
      const toc = onThisPage(page);
      await expect(toc).toBeVisible();
      await expect(page.getByRole("navigation", { name: "In this lesson", exact: true })).toBeHidden();
      const [left, middle, right] = [await rail(page).boundingBox(), await column(page).boundingBox(), await toc.boundingBox()];
      expect(left!.x + left!.width).toBeLessThanOrEqual(middle!.x);
      expect(middle!.x + middle!.width).toBeLessThanOrEqual(right!.x);

      const last = toc.getByRole("link").last();
      const target = (await last.getAttribute("href"))!.slice(1);
      await last.click();
      await expect(page.locator(`[id="${target}"]`)).toBeFocused();
      await expect(last).toHaveAttribute("aria-current", "location");
      await expect(toc).toContainText(/Reading position: chapter (\d+) of \1/);
      expect(await overflows(page)).toBe(false);
   });

   test("Focus collapses the panel and drops the Track bar and On this page, and Escape puts them back", async ({ page }) => {
      await page.goto(route);
      await focusButton(page).click();
      await expect(focusButton(page)).toHaveAttribute("aria-pressed", "true");
      await expect(focusButton(page)).toBeFocused();
      await expect(trackBar(page)).toBeHidden();
      await expect(onThisPage(page)).toHaveCount(0);
      await expect(panel(page)).toBeHidden();
      await expect(reader(page)).toHaveAttribute("data-reader-mode", "study");
      await page.keyboard.press("Escape");
      await expect(trackBar(page)).toBeVisible();
      await expect(onThisPage(page)).toBeVisible();
      await expect(panel(page)).toBeVisible();
      expect(await prefsCookie(page)).toBeUndefined();
   });
});

for (const [width, hasRail] of [
   [1100, true],
   [900, false],
] as const) {
   test(`at ${width}: the docked bar stays, the Track panel is ${hasRail ? "a rail" : "a drawer"}, and Focus hides the Track bar`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      await expect(page.getByRole("navigation", { name: "In this lesson", exact: true })).toBeVisible();
      await expect(onThisPage(page)).toBeHidden();
      if (hasRail) await expect(rail(page)).toBeVisible();
      else {
         const opener = page.getByRole("button", { name: "Track contents" });
         await opener.click();
         await expect(page.getByRole("dialog")).toBeVisible();
         await page.keyboard.press("Escape");
         await expect(opener).toBeFocused();
      }
      await focusButton(page).click();
      await expect(trackBar(page)).toBeHidden();
      expect(await overflows(page)).toBe(false);
   });
}

for (const width of [320, 390] as const) {
   test(`a long bare address wraps inside the column at ${width} and never scrolls the page sideways`, async ({ page }) => {
      // Design render check, specs#501 fault 2: a bare address has no break opportunities of its own, so prose
      // links carry overflow-wrap anywhere; code blocks and wide diagrams still scroll inside their own box.
      await page.setViewportSize({ width, height: 844 });
      await page.goto(canonical(item("lesson.catalog-e2e-links").id));
      const link = page.getByRole("main").getByRole("link", { name: /long-bare-address/ });
      await expect(link).toBeVisible();
      expect((await link.boundingBox())!.width).toBeLessThanOrEqual(width);
      expect(await overflows(page)).toBe(false);
   });
}

test("a table with a link-only column keeps the cell as wide as the link's longest word at 320 px", async ({ page }) => {
   // Integrator measurement on #244: overflow-wrap anywhere also lowers the cell's minimum content width, so an
   // automatic table squeezed a link-only column to one letter wide. With break-word the cell keeps its longest
   // word and the table scrolls inside its own box instead of crushing the column.
   await page.setViewportSize({ width: 320, height: 844 });
   await page.goto(canonical(item("lesson.catalog-e2e-links").id));
   const cell = page.getByRole("main").getByRole("cell").filter({ has: page.getByRole("link", { name: /table-reference/ }) });
   await expect(cell).toBeVisible();
   // break-word keeps the cell's minimum content width at the longest word, so in the automatic table
   // layout the link column claims at least its equal share instead of crushing to one letter the way
   // overflow-wrap: anywhere let it. (An unbreakable address as long as this fixture's can never fit a
   // 320 px viewport whole, so "as wide as the word" is not the invariant — the share is.)
   const table = page.getByRole("main").locator("table").first();
   const tableBox = await table.boundingBox();
   const box = await cell.boundingBox();
   expect(box!.width).toBeGreaterThanOrEqual(tableBox!.width / 3 - 2);
   // The link itself never escapes its cell, and the page never scrolls sideways.
   const linkBox = await cell.getByRole("link").boundingBox();
   expect(linkBox!.x).toBeGreaterThanOrEqual(box!.x - 1);
   expect(linkBox!.x + linkBox!.width).toBeLessThanOrEqual(box!.x + box!.width + 1);
   expect(await overflows(page)).toBe(false);
});

test.describe("on a phone", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("a chapter bar and one Next that jumps without smooth scrolling, then leads on", async ({ page }) => {
      await page.goto(route);
      await expect(focusButton(page)).toBeHidden();
      await expect(rail(page)).toBeHidden();
      // One position model: before chapter 1 the bar says so, and the loop below walks it forward chapter by chapter.
      const bar = page.getByRole("img", { name: /^(?:Before chapter 1|Chapter \d+) of \d+$/ });
      await expect(bar).toHaveAttribute("aria-label", /^Before chapter 1 of \d+$/);
      const total = Number((await bar.getAttribute("aria-label"))!.split(" of ")[1]);
      for (let chapter = 1; chapter <= total; chapter++) {
         await steps(page).getByRole("link", { name: `Next: chapter ${chapter}` }).click();
         await expect(bar).toHaveAttribute("aria-label", `Chapter ${chapter} of ${total}`);
      }
      const onward = steps(page).getByRole("link").last();
      await expect(onward).toHaveAccessibleName(/^Next: (?!chapter)/);
      expect((await onward.boundingBox())!.height).toBeGreaterThanOrEqual(44);
      expect(await overflows(page)).toBe(false);

      // The bar never covers the end of the page. The invariant is steady-state: client-rendered figures
      // resize the page asynchronously, and a scroll clamped mid-resize does not re-track the true end
      // (mechanism evidence on the integrator note branch). Reach the end the way a reader's fingers do —
      // scroll, let the height settle, scroll again — then assert the same invariant with the same threshold.
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      await expect
         .poll(
            async () => {
               const first = await page.evaluate(() => document.documentElement.scrollHeight);
               await page.waitForTimeout(120);
               return first === (await page.evaluate(() => document.documentElement.scrollHeight));
            },
            { timeout: 10000 },
         )
         .toBe(true);
      await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "instant" }));
      const footer = (await page.getByRole("contentinfo").boundingBox())!;
      expect(footer.y + footer.height).toBeLessThanOrEqual((await steps(page).boundingBox())!.y + 1);
   });
});

test.describe("the remembered preference (AC-29)", () => {
   test.use({ viewport: { width: 1440, height: 900 } });
   const html = async (page: Page, path: string) => (await page.request.get(path)).text();

   test("Read at 21.5 is in the server's HTML of the next Lesson", async ({ page }) => {
      await page.goto(route);
      await menu(page).click();
      await radio(page, "Read").click();
      expect(await prefsCookie(page)).toBe("v1.read.auto.auto");
      await radio(page, "Larger text").click();
      expect(await prefsCookie(page)).toBe("v1.read.21.5.auto");
      const served = await html(page, canonical(NEXT.id));
      expect(served).toContain('data-reader-mode="read"');
      await page.reload();
      await expect(reader(page)).toHaveAttribute("data-reader-mode", "read");
      await expect(column(page)).toHaveAttribute("data-read-size", "21.5");
      expect(await html(page, route)).toContain('data-read-size="21.5"');
      await menu(page).click();
      await radio(page, "Study").click();
      expect(await prefsCookie(page)).toBe("v1.study.21.5.auto");
      const kept = await page.evaluate(() => [localStorage.length, sessionStorage.length]);
      expect(kept).toEqual([0, 0]);
   });

   test("an unchosen size keeps the responsive default at each width", async ({ page }) => {
      await page.context().addCookies([{ name: "in_reader_prefs", value: "v1.read.auto", url: new URL("/", test.info().project.use.baseURL!).href }]);
      for (const [width, size] of [
         [390, 17.5],
         [1024, 19.5],
      ]) {
         await page.setViewportSize({ width, height: 900 });
         await page.goto(route);
         await expect(reader(page)).toHaveAttribute("data-reader-mode", "read");
         await expect(column(page)).not.toHaveAttribute("data-read-size");
         expect(await fontSize(page)).toBe(size);
      }
   });

   test("a malformed cookie is ignored as a whole", async ({ page }) => {
      await page.context().addCookies([{ name: "in_reader_prefs", value: "v1.read.18", url: new URL("/", test.info().project.use.baseURL!).href }]);
      await page.goto(route);
      await expect(reader(page)).toHaveAttribute("data-reader-mode", "study");
      await expect(column(page)).not.toHaveAttribute("data-read-size");
   });

});
