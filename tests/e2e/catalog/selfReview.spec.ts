import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// FE-3R Study keeps seniority expectations as static worked-design guidance. Until the availability-aware Practice
// reference boundary exists, released rubric dimensions and common mistakes stay available behind closed native controls.
const SD = item("problem.p4-sd-complete");
const ML = item("problem.p4-ml-complete");
const sd = canonical(SD.id);
const ml = canonical(ML.id);

const main = (page: Page) => page.getByRole("main");
const seniority = (page: Page) => main(page).locator("section#study-seniority");
const textOf = (id: string, section: string) => item(id).sections!.find((candidate) => candidate.id === section)!.text;
const partLabels = (page: Page) => page.locator("#level-expectations").locator("[data-part] > p:first-child").allTextContents();

// RD-1: this spec exercises the content itself, written before the depth control existed — Reference keeps every
// part visible, exactly the world those pins were written for. The control's own spec covers what hides when.
test.beforeEach(async ({ page }) => {
   await page.addInitScript(() => {
      try {
         window.localStorage.setItem("in-depth", "reference");
      } catch {
         // Storage can be refused; the pins then see Essentials instead, which is not what they mean.
      }
   });
});

test.describe("seniority expectations in the Study reader", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("each structured bar sits under its seniority in order, and untargeted seniorities are stated without invented bars", async ({ page }) => {
      await page.goto(sd);
      await expect(seniority(page).getByRole("heading", { level: 2, name: "Seniority and self-review" })).toBeVisible();
      expect(await partLabels(page)).toEqual(["Senior bar", "Staff bar"]);
      for (const label of ["Junior", "Mid", "Principal"]) await expect(page.locator("#level-expectations").getByText(`This Problem is not written to the ${label} bar.`)).toBeVisible();
      await expect(page.locator("#level-expectations").getByText("This Problem is not written to the Senior bar.")).toHaveCount(0);
      for (const label of ["Mid bar", "Principal bar"]) await expect(page.locator("#level-expectations").getByText(label, { exact: true })).toHaveCount(0);
   });

   test("legacy prose is shown as authored, with no bar labels and no untargeted lines", async ({ page }) => {
      await page.goto(ml);
      await expect(seniority(page).getByText(textOf(ML.id, "level-expectations"))).toBeVisible();
      await expect(page.locator("#level-expectations").locator("[data-part], [data-untargeted]")).toHaveCount(0);
      await expect(seniority(page).getByText(/is not written to the/)).toHaveCount(0);
   });

   test("has no lens, score, progress or self-assessment control", async ({ page }) => {
      // RD-1: hidden runs inside this chapter carry the depth rows' Show buttons; that is reader chrome
      // from the depth control, not a self-assessment control, so the pin excludes it exactly.
      await page.goto(sd);
      await expect(seniority(page).locator("input, select, textarea, button:not([data-depth-show]), progress, meter, [role=checkbox], [role=switch], [role=slider], [role=progressbar], [role=meter]")).toHaveCount(0);
      const text = (await seniority(page).innerText()).toLowerCase();
      for (const word of ["score", "pass mark", "covered", "progress", "reviewing for", "your bar"]) expect(text, word).not.toContain(word);
      expect(text).not.toMatch(/\d+\s*\/\s*\d+|\d+%/);
   });

   test("rubric dimensions and common mistakes remain server-rendered but closed when released", async ({ page, request }) => {
      await page.goto(sd);
      for (const id of ["rubric-delivery", "rubric-communication", "common-mistakes"]) {
         await expect(page.locator(`#${id}`)).toHaveCount(1);
         await expect(page.locator(`#${id} > details`)).not.toHaveAttribute("open");
      }
      const html = await (await request.get(sd)).text();
      for (const id of ["rubric-delivery", "rubric-communication", "common-mistakes"]) expect(html, id).toContain(`id="${id}"`);
      expect(html).toContain("Whether the candidate chooses where each value is computed.");
      expect(html).toContain(textOf(SD.id, "common-mistakes"));
   });
});

test.describe("seniority expectations on a phone", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("remain readable without sideways page scrolling", async ({ page }) => {
      await page.goto(sd);
      await expect(page.locator("#level-expectations").getByText("Senior bar", { exact: true })).toBeVisible();
      await expect(seniority(page).getByText("This Problem is not written to the Junior bar.")).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
   });
});

test.describe("withheld seniority expectations", () => {
   for (const identity of ["signed-out", "unentitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity, viewport: { width: 1440, height: 900 } });

         test("are absent from the payload while released free self-review material remains closed", async ({ page, request }) => {
            const route = canonical("problem.p4-premium-stages");
            await page.goto(route);
            await expect(page.locator("section#study-seniority")).toHaveCount(1);
            await expect(main(page).getByRole("heading", { level: 2, name: "Self-review" })).toBeVisible();
            // X-3: the withheld section's authored title is deliberately disclosed — inside the locked-part note and
            // nowhere else. The section itself, its body and everything else about it stay absent exactly as before.
            const disclosure = page.locator("section#study-seniority [data-locked-parts]");
            await expect(disclosure).toHaveCount(1);
            await expect(disclosure).toContainText("Expectations by seniority");
            const inMain = await main(page).getByText(/Expectations by seniority/).count();
            expect(inMain).toBeGreaterThan(0);
            expect(inMain, "the title reads only inside the disclosure").toBe(await disclosure.getByText(/Expectations by seniority/).count());
            await expect(page.locator("#level-expectations")).toHaveCount(0);
            await expect(page.locator("#common-mistakes > details")).not.toHaveAttribute("open");
            const html = await (await request.get(route)).text();
            expect(html).not.toContain(textOf("problem.p4-premium-stages", "level-expectations"));
         });
      });
   }
});
