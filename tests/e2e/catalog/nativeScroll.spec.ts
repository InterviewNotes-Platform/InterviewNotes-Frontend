import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// Native browser/system scrolling everywhere: no Lenis instance, no CSS smooth-scroll opt-in, nested regions and modals left to
// the browser, and focus/anchor behavior preserved. The homepage's own anchor behavior stays in home.spec.ts.
const LESSON = canonical(item("lesson.p2-t5-long").id);
const PROBLEM = canonical(item("problem.p4-ml-complete").id);

const html = (page: Page) => page.locator("html");
const scrollY = (page: Page) => page.evaluate(() => Math.round(window.scrollY));
const header = (page: Page) => page.getByRole("banner");
const instances = (page: Page) => page.evaluate(() => document.querySelectorAll("html.lenis").length);

test.describe("native scrolling foundation", () => {
   test("the homepage has no custom scroll instance and no CSS smooth-scroll opt-in", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await page.goto("/");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
      expect(await instances(page)).toBe(0);
      expect(errors).toEqual([]);
   });

   const ROUTES = [
      ["Knowledge", "/knowledge"],
      ["Tracks", "/tracks"],
      ["a Lesson", LESSON],
      ["a Problem", PROBLEM],
      ["Pricing", "/pricing"],
      ["Practice", "/practice"],
      ["Privacy", "/privacy"],
      ["How AI works", "/how-ai-works"],
      ["Login", "/login"],
      ["Sign up", "/signup"],
   ] as const;

   for (const [name, path] of ROUTES) {
      test(`${name} (${path}) scrolls natively`, async ({ page }) => {
         const errors: string[] = [];
         page.on("pageerror", (error) => errors.push(error.message));
         await page.goto(path);
         await expect(page.locator("main").first()).toBeVisible();
         await expect(html(page)).not.toHaveClass(/lenis/);
         await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
         expect(errors).toEqual([]);
      });
   }

   test("client navigations between routes never create a custom scroll instance and raise no errors", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      await page.goto("/knowledge");
      for (const [name, url] of [["Learn", /\/tracks$/], ["Practice", /\/practice$/], ["Progress", /\/progress$/]] as const) {
         await header(page).getByRole("link", { name, exact: true }).first().click();
         await expect(page).toHaveURL(url);
         expect(await instances(page)).toBe(0);
         await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
      }
      expect(errors).toEqual([]);
   });
});

test.describe("wheel scrolling", () => {
   test("the homepage wheel input moves the page without a custom scroll instance", async ({ page }) => {
      await page.goto("/");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await page.mouse.move(640, 450);
      await page.mouse.wheel(0, 900);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(300);
      expect(await instances(page)).toBe(0);
   });

   test("a reader page wheel input moves the page without a custom scroll instance", async ({ page }) => {
      await page.goto(LESSON);
      await expect(page.locator("main").first()).toBeVisible();
      await page.mouse.move(640, 450);
      await page.mouse.wheel(0, 900);
      await expect.poll(() => scrollY(page)).toBeGreaterThan(300);
      expect(await instances(page)).toBe(0);
   });

   test("a scrollable region on the homepage scrolls under the pointer first, and the page behind it stays put", async ({ page }) => {
      await page.goto("/");
      await page.evaluate(() => {
         const region = document.createElement("div");
         region.id = "nested-region";
         Object.assign(region.style, { position: "fixed", top: "120px", left: "120px", width: "320px", height: "200px", overflow: "auto", zIndex: "9999", background: "white" });
         const filler = document.createElement("div");
         filler.style.height = "4000px";
         region.append(filler);
         document.body.append(region);
      });
      await page.mouse.move(250, 220);
      await page.mouse.wheel(0, 300);
      await expect.poll(() => page.locator("#nested-region").evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await scrollY(page)).toBe(0);
   });

   test("the homepage behind an open modal does not move", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await page.evaluate(() => window.scrollTo({ top: 500, behavior: "instant" }));
      await expect.poll(() => scrollY(page)).toBe(500);
      // The modal at this width is the Account sheet — the header's menu button is hidden below 768 px
      // (owner decision 2026-12-27). The bottom-anchored sheet leaves the overlay strip above it to wheel over.
      await page.getByRole("button", { name: "Account" }).first().click();
      const dialog = page.getByRole("dialog", { name: "Account" });
      await expect(dialog).toBeVisible();
      const box = (await dialog.boundingBox())!;
      expect(box.y, "the sheet leaves a strip of the page's overlay to wheel over").toBeGreaterThan(8);
      await page.mouse.move(195, box.y / 2);
      await page.mouse.wheel(0, 600);
      await page.waitForTimeout(900);
      expect(await scrollY(page)).toBe(500);
   });
});

test.describe("navigation and reduced motion", () => {
   test("wheel input followed by a link navigation does not drag the next page down", async ({ page }) => {
      const follow = async () => {
         await header(page).getByRole("link", { name: "Practice", exact: true }).first().click();
         await expect(page).toHaveURL(/\/practice$/);
         await page.waitForTimeout(300);
         return scrollY(page);
      };
      await page.goto("/");
      await page.evaluate(() => window.scrollTo({ top: 1200, behavior: "instant" }));
      const fromRest = await follow();

      await page.goto("/");
      await page.mouse.move(640, 450);
      await page.mouse.wheel(0, 2500);
      await page.waitForTimeout(120);
      expect(await scrollY(page), "the wheel input has moved the page").toBeGreaterThan(0);
      expect(await follow()).toBe(fromRest);
   });

   test("a Problem page keeps its own fragment scroll instant and there is no custom scroll instance", async ({ page }) => {
      await page.goto(PROBLEM);
      await expect(page.locator("main").first()).toBeVisible();
      await expect(html(page)).not.toHaveClass(/lenis/);
      expect(await html(page).evaluate((el) => getComputedStyle(el).scrollBehavior)).toBe("auto");
   });

   test("reduced motion also uses native scrolling", async ({ page }) => {
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.goto("/");
      await expect(page.locator("main").first()).toBeVisible();
      await expect(html(page)).not.toHaveClass(/lenis/);
      await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
   });
});
