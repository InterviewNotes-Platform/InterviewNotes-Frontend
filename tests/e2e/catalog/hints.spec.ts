import { canonical, expect, item, test } from "./harness";

// Hints are Practice-owned. The FE-3R Study reader must not carry hint controls, hint text, ordering state or target
// metadata; the separate Practice workspace owns the interactive hint sequence.
const SD = item("problem.p4-sd-complete");
const STAGES = item("problem.p4-premium-stages");
const sd = canonical(SD.id);
const stages = canonical(STAGES.id);
const textOf = (fixture: typeof SD, section: string) => fixture.sections!.find((candidate) => candidate.id === section)!.text;

test.describe("hints stay out of the Study reader", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("no hint control, text, ordinal or target relationship appears even when hints are released", async ({ page, request }) => {
      await page.goto(sd);
      const main = page.getByRole("main");
      await expect(main.getByText(/Show a hint|Show the next hint|No more hints|Hint \d of \d/)).toHaveCount(0);
      for (const id of ["hint-frame", "hint-requirements", "hint-design-1", "hint-design-2", "hint-depth", "hint-follow-up"]) {
         await expect(page.locator(`#${id}`)).toHaveCount(0);
         await expect(main.getByText(textOf(SD, id))).toHaveCount(0);
      }
      const html = await (await request.get(sd)).text();
      for (const id of ["hint-frame", "hint-requirements", "hint-design-1", "hint-design-2", "hint-depth", "hint-follow-up"]) {
         expect(html, id).not.toContain(`id="${id}"`);
         expect(html, id).not.toContain(textOf(SD, id));
      }
   });

   test("opening every visible Study disclosure reveals no hint", async ({ page }) => {
      await page.goto(sd);
      const summaries = page.getByRole("main").locator("summary");
      for (const index of await summaries.evaluateAll((all) => all.map((_, index) => index))) {
         await summaries.nth(index).click();
      }
      await expect(page.getByRole("main").getByText(/Show a hint|Show the next hint|No more hints|Hint \d of \d/)).toHaveCount(0);
   });

   test("there is no hint state to remember across reload", async ({ page }) => {
      await page.goto(sd);
      await page.reload();
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie.includes("hint"), location.hash])).toEqual([0, 0, false, ""]);
   });
});

for (const identity of ["signed-out", "unentitled"] as const) {
   test.describe(`free hints over withheld Practice targets, as ${identity}`, () => {
      test.use({ identity, viewport: { width: 1440, height: 900 } });

      test("neither the free hint nor anything about its withheld target reaches the Study page", async ({ page, request }) => {
         await page.goto(stages);
         await expect(page.getByRole("main").getByText(textOf(STAGES, "hint-follow-up"))).toHaveCount(0);
         const html = await (await request.get(stages)).text();
         const rsc = await (await request.get(stages, { headers: { RSC: "1" } })).text();
         for (const text of [html, rsc]) {
            expect(text).not.toContain("follow-up-secret");
            expect(text).not.toContain(textOf(STAGES, "follow-up-secret"));
            expect(text).not.toContain(textOf(STAGES, "hint-follow-up"));
         }
      });
   });
}

test.describe("without JavaScript", () => {
   test.use({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });

   test("the Study page has no hint controls to reach by keyboard", async ({ page }) => {
      await page.goto(sd);
      await expect(page.getByRole("main").locator("summary").filter({ hasText: /hint/i })).toHaveCount(0);
      await expect(page.getByRole("main").getByText(/Show a hint|Show the next hint/)).toHaveCount(0);
   });
}
);
