import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// FE-3R Study keeps seniority expectations as static worked-design guidance. Rubric dimensions and common mistakes are
// post-attempt Practice review material, so they must not leak back into the Study page.
const SD = item("problem.p4-sd-complete");
const ML = item("problem.p4-ml-complete");
const sd = canonical(SD.id);
const ml = canonical(ML.id);

const main = (page: Page) => page.getByRole("main");
const seniority = (page: Page) => main(page).locator("section#study-seniority");
const textOf = (id: string, section: string) => item(id).sections!.find((candidate) => candidate.id === section)!.text;
const partLabels = (page: Page) => seniority(page).locator("[data-part] > p:first-child").allTextContents();

test.describe("seniority expectations in the Study reader", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("each structured bar sits under its seniority in order, and untargeted seniorities are stated without invented bars", async ({ page }) => {
      await page.goto(sd);
      await expect(seniority(page).getByRole("heading", { level: 2, name: "Seniority expectations" })).toBeVisible();
      expect(await partLabels(page)).toEqual(["Senior bar", "Staff bar"]);
      for (const label of ["Junior", "Mid", "Principal"]) await expect(seniority(page).getByText(`This Problem is not written to the ${label} bar.`)).toBeVisible();
      await expect(seniority(page).getByText("This Problem is not written to the Senior bar.")).toHaveCount(0);
      for (const label of ["Mid bar", "Principal bar"]) await expect(seniority(page).getByText(label, { exact: true })).toHaveCount(0);
   });

   test("legacy prose is shown as authored, with no bar labels and no untargeted lines", async ({ page }) => {
      await page.goto(ml);
      await expect(seniority(page).getByText(textOf(ML.id, "level-expectations"))).toBeVisible();
      await expect(seniority(page).locator("[data-part], [data-untargeted]")).toHaveCount(0);
      await expect(seniority(page).getByText(/is not written to the/)).toHaveCount(0);
   });

   test("has no lens, score, progress or self-assessment control", async ({ page }) => {
      await page.goto(sd);
      await expect(seniority(page).locator("input, select, textarea, button, progress, meter, [role=checkbox], [role=switch], [role=slider], [role=progressbar], [role=meter]")).toHaveCount(0);
      const text = (await seniority(page).innerText()).toLowerCase();
      for (const word of ["score", "pass mark", "covered", "progress", "reviewing for", "your bar"]) expect(text, word).not.toContain(word);
      expect(text).not.toMatch(/\d+\s*\/\s*\d+|\d+%/);
   });

   test("rubric dimensions and common mistakes stay out of the Study page even when released", async ({ page, request }) => {
      await page.goto(sd);
      for (const id of ["rubric-delivery", "rubric-communication", "common-mistakes"]) {
         await expect(main(page).getByText(textOf(SD.id, id))).toHaveCount(0);
         await expect(page.locator(`#${id}`)).toHaveCount(0);
      }
      const html = await (await request.get(sd)).text();
      for (const id of ["rubric-delivery", "rubric-communication", "common-mistakes"]) expect(html, id).not.toContain(textOf(SD.id, id));
   });
});

test.describe("seniority expectations on a phone", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("remain readable without sideways page scrolling", async ({ page }) => {
      await page.goto(sd);
      await expect(seniority(page).getByText("Senior bar", { exact: true })).toBeVisible();
      await expect(seniority(page).getByText("This Problem is not written to the Junior bar.")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
   });
});

test.describe("withheld seniority expectations", () => {
   for (const identity of ["signed-out", "unentitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity, viewport: { width: 1440, height: 900 } });

         test("are absent from the payload and no empty seniority chapter or secret appears", async ({ page, request }) => {
            const route = canonical("problem.p4-premium-stages");
            await page.goto(route);
            await expect(page.locator("section#study-seniority")).toHaveCount(0);
            await expect(main(page).getByText(/Expectations by seniority/)).toHaveCount(0);
            const html = await (await request.get(route)).text();
            expect(html).not.toContain("Expectations by seniority");
         });
      });
   }
});
