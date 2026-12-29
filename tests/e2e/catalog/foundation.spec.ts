import type { Page } from "@playwright/test";
import { expect, item, test } from "./harness";

// P2-T1 visual foundation: behaviours worth a repeatable regression (look and feel is validated by hand).
const LESSON = `/lessons/${item("lesson.catalog-e2e-free").slug}`;
const TECHNICAL = "/lessons/p2-t1-technical";

/** Tab until `target` has focus, so the focus ring comes from real keyboard modality. */
async function tabTo(page: Page, target: ReturnType<Page["locator"]>) {
   // Before the breadcrumb: the header, one stop per published Track (FE-3 §6.1), then the rail controls and Study/Read.
   for (let stop = 0; stop < 80; stop++) {
      await page.keyboard.press("Tab");
      if (await target.evaluate((element) => element === document.activeElement)) return;
   }
   throw new Error("focus never reached the target");
}

test.describe("focus", () => {
   test.use({ colorScheme: "dark" });

   test("keyboard focus on a catalog page draws a solid 2px ring that differs from the dark page", async ({ page }) => {
      await page.goto(LESSON);
      await expect(page.locator("html")).toHaveClass(/dark/);
      const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Tracks", exact: true });
      await tabTo(page, breadcrumb);

      const ring = await breadcrumb.evaluate((element) => {
         const style = getComputedStyle(element);
         return { style: style.outlineStyle, width: style.outlineWidth, color: style.outlineColor, page: getComputedStyle(document.body).backgroundColor };
      });
      expect(ring.style).toBe("solid");
      expect(ring.width).toBe("2px");
      expect(ring.color).not.toBe(ring.page);
   });

   test("a Button keeps the same ring instead of a faint halo", async ({ page }) => {
      await page.goto("/login");
      const toggle = page.getByRole("banner").getByRole("button", { name: "Toggle theme" });
      await tabTo(page, toggle);
      await expect(toggle).toHaveCSS("outline-style", "solid");
      await expect(toggle).toHaveCSS("outline-width", "2px");
   });
});

test.describe("technical content at 390px", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("wide code and tables scroll inside their own regions, never the page", async ({ page }) => {
      await page.goto(TECHNICAL);
      const code = page.getByRole("region", { name: "Python code" });
      const table = page.getByRole("region", { name: "Table" });
      await expect(code).toHaveAttribute("tabindex", "0");
      await expect(table).toHaveAttribute("tabindex", "0");

      for (const region of [code, table]) {
         expect(await region.evaluate((element) => element.scrollWidth > element.clientWidth)).toBe(true);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
   });

   test("a code region is reachable by keyboard and scrolls itself", async ({ page }) => {
      await page.goto(TECHNICAL);
      const code = page.getByRole("region", { name: "Python code" });
      await expect(code).toHaveAttribute("tabindex", "0");
      await tabTo(page, code);
      await expect(code).toHaveCSS("outline-style", "solid");

      await page.keyboard.press("ArrowRight");
      await page.keyboard.press("ArrowRight");
      await expect.poll(() => code.evaluate((element) => element.scrollLeft)).toBeGreaterThan(0);
      expect(await page.evaluate(() => window.scrollX)).toBe(0);
   });

   test("keeps the reading column inside the 16px gutters", async ({ page }) => {
      await page.goto(LESSON);
      const column = await page.locator("main > div").first().boundingBox();
      expect(column?.x).toBe(16);
      expect(column?.width).toBe(358);
   });
});

test.describe("reading measure", () => {
   test("is ~736px on desktop", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await page.goto(LESSON);
      // The wrapper also holds the Track sidebar from 1024px (A-5); its first child is the reading column.
      const column = await page.locator("main > div > div").first().boundingBox();
      expect(column?.width).toBeGreaterThanOrEqual(720);
      expect(column?.width).toBeLessThanOrEqual(760);
   });
});

test.describe("motion", () => {
   test("scrolling is native in either motion preference, while transitions still collapse under reduced motion", async ({ page }) => {
      const link = () => page.getByRole("main").getByRole("link").first();
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(LESSON);
      await expect(page.locator("html")).not.toHaveAttribute("data-scroll-behavior");
      await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
      await expect(link()).not.toHaveCSS("transition-duration", "1e-05s");

      await page.emulateMedia({ reducedMotion: "reduce" });
      await expect(page.locator("html")).toHaveCSS("scroll-behavior", "auto");
      await expect(link()).toHaveCSS("transition-duration", "1e-05s");
   });

   test("following Next lesson from the bottom of a lesson lands at the top without smooth-scrolling up", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "no-preference" });
      await page.goto(LESSON);
      const next = page.getByRole("link", { name: /^Next lesson: / }).first();
      // Streamed-in content replaces the shell's early nodes once, so the located link can detach mid-action before
      // the stream settles; retrying the scroll re-resolves the locator onto the final node. Every assertion below is unchanged.
      await expect(async () => {
         await next.scrollIntoViewIfNeeded({ timeout: 1000 });
      }).toPass();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0);

      await Promise.all([page.waitForURL((url) => url.pathname !== LESSON), next.click()]);
      expect(await page.evaluate(() => window.scrollY)).toBe(0);
   });
});
