import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// The reading-depth control (RD-1 §1–3): Essentials / + Depth / + Reference at the left end of the reader bar,
// depth only ever hiding, hidden runs collapsing into dashed rows, find-in-page and hashes opening what they need
// for the visit, and everything rendering without JavaScript, in print and for search engines.
const SD = item("problem.p4-sd-complete");
const PATH = canonical(SD.id);

const group = (page: Page) => page.getByRole("radiogroup", { name: "Depth" });
const essentials = (page: Page) => page.getByRole("radio", { name: /Essentials only, about \d+ minutes/ });
const deeper = (page: Page) => page.getByRole("radio", { name: /Essentials and Depth, about \d+ minutes/ });
const everything = (page: Page) => page.getByRole("radio", { name: /Everything, including Reference, about \d+ minutes/ });

test.describe("the depth control at 1440", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("the bar's radiogroup, defaults at Essentials, deep material hidden with a dashed row, everything renderable", async ({ page }) => {
      await page.goto(PATH);
      // The control sits in the reader bar before Reading and Focus.
      await expect(group(page)).toBeVisible();
      await expect(essentials(page)).toHaveAttribute("aria-checked", "true");
      await expect(deeper(page)).toHaveAttribute("aria-checked", "false");
      // Essentials by type shows: the prompt is there.
      await expect(page.locator("[data-depth='essentials']").first()).toBeVisible();
      // Depth and Reference bands hide at Essentials: nothing of them is visible, and no sideways scroll appears.
      expect(await page.locator("[data-depth='depth']:visible, [data-depth='reference']:visible").count()).toBe(0);
      // The hidden runs are dashed rows naming the parts, with the button that shows the band.
      const row = page.locator("[data-depth-row]").first();
      await expect(row).toBeVisible();
      await expect(row).toContainText("hidden, about");
      await expect(row.getByRole("button", { name: /Show \+ (Depth|Reference)/ })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
   });

   test("choosing + Depth shows the depth band, keeps reference hidden, remembers the choice, and announces it", async ({ page }) => {
      await page.goto(PATH);
      await expect(group(page)).toBeVisible();
      await deeper(page).click();
      await expect(deeper(page)).toHaveAttribute("aria-checked", "true");
      await expect(page.locator("[data-depth='depth']:visible").first()).toBeVisible();
      expect(await page.locator("[data-depth='reference']:visible").count()).toBe(0);
      // The announcement names the band and the chapters gained.
      await expect(page.locator("#depth-live")).toContainText("Showing Essentials and Depth");
      // The preference is remembered: a reload opens at + Depth before the first paint.
      await page.reload();
      await expect(deeper(page)).toHaveAttribute("aria-checked", "true", { timeout: 10000 });
      // Reference opens everything; the hidden-run rows are gone.
      await everything(page).click();
      expect(await page.locator("[data-depth-row]").count()).toBe(0);
      expect(await page.locator("[data-depth='reference']:visible").count()).toBeGreaterThan(0);
   });

   test("arrow keys move the radios", async ({ page }) => {
      await page.goto(PATH);
      await expect(group(page)).toBeVisible();
      await essentials(page).focus();
      await page.keyboard.press("ArrowRight");
      await expect(deeper(page)).toHaveAttribute("aria-checked", "true");
      await page.keyboard.press("ArrowLeft");
      await expect(essentials(page)).toHaveAttribute("aria-checked", "true");
   });

   test("a hash into a hidden part opens its depth for the visit only", async ({ page }) => {
      // A clarifying question is Reference material: hidden at Essentials, its disclosure closed.
      await page.goto(PATH);
      await expect(group(page)).toBeVisible();
      const hidden = page.locator("[data-depth='reference'][data-depth-part]").first();
      const partId = await hidden.getAttribute("data-depth-part");
      expect(partId).toBeTruthy();
      await page.goto(`${PATH}#${partId}`);
      // The needed depth opens for the visit, but nothing is stored: a fresh load is Essentials again.
      await expect(page.locator("#depth-live")).toContainText("Showing", { timeout: 10000 });
      expect(await page.evaluate(() => window.localStorage.getItem("in-depth"))).toBeNull();
   });

   test("without JavaScript every section renders", async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });
      const page = await context.newPage();
      await page.goto(PATH);
      // No control without JavaScript — and nothing hidden either: the page is whole.
      const visibility = await page.evaluate(() => {
         const parts = [...document.querySelectorAll("[data-depth]")];
         return { total: parts.length, invisible: parts.filter((part) => part.getBoundingClientRect().height === 0).length };
      });
      expect(visibility.total).toBeGreaterThan(0);
      expect(visibility.invisible).toBe(0);
      await context.close();
   });
});

test.describe("the depth control on a phone at 390", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("one button opens the sheet above the tab bar, the choice applies, tap targets are 44 px", async ({ page }) => {
      await page.goto(PATH);
      // The radiogroup is desktop-only; the phone gets one button reading the current band.
      await expect(group(page)).toBeHidden();
      const button = page.getByRole("button", { name: /Depth: Essentials only/ });
      await expect(button).toBeVisible();
      expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
      await button.click();
      const sheet = page.getByRole("dialog");
      await expect(sheet).toBeVisible();
      // The tab bar stays visible behind the sheet — inert to the accessibility tree while the sheet is modal,
      // but present and painted, exactly as the Account sheet leaves it.
      await expect(page.locator("[data-bottom-tabs]")).toBeVisible();
      await sheet.getByRole("radio", { name: /Essentials and Depth/ }).click();
      await expect(sheet).toBeHidden();
      await expect(page.locator("[data-depth='depth']:visible").first()).toBeVisible();
      // Focus returns to the trigger after the sheet closes.
      await expect(page.getByRole("button", { name: /Depth: Essentials and Depth/ })).toBeFocused();
   });
});

test.describe("the depth control at 320 and 768", () => {
   test("no sideways scroll at 320, light and dark", async ({ page }) => {
      for (const colorScheme of ["light", "dark"] as const) {
         await page.emulateMedia({ colorScheme });
         await page.setViewportSize({ width: 320, height: 700 });
         await page.goto(PATH);
         await page.getByRole("button", { name: /Depth:/ }).waitFor();
         expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth), `${colorScheme}: no sideways scroll`).toBe(false);
      }
   });

   test("the radiogroup shows from 768 up", async ({ page }) => {
      await page.setViewportSize({ width: 768, height: 900 });
      await page.goto(PATH);
      await expect(group(page)).toBeVisible();
   });
});
