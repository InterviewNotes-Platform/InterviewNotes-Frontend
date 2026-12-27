import type { Page } from "@playwright/test";
import { canonical, expect, item, test } from "./harness";

// Transitional FE-3R Study behavior: released hints keep today's ordered, closed-by-default, one-at-a-time native
// disclosure sequences until the availability-aware Practice boundary exists. They never write state.
const SD = item("problem.p4-sd-complete");
const STAGES = item("problem.p4-premium-stages");
const sd = canonical(SD.id);
const stages = canonical(STAGES.id);
const textOf = (fixture: typeof SD, section: string) => fixture.sections!.find((candidate) => candidate.id === section)!.text;
const main = (page: Page) => page.getByRole("main");
const revealFor = (page: Page, id: string) => page.locator(`#${id}`).locator("xpath=ancestor::details[1]");
const hintControl = (page: Page, name: string | RegExp) => main(page).locator("details[data-reveal] > summary").filter({ hasText: name });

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

test.describe("hints in the transitional Study reader", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("are server-rendered closed, with one explanation and no initial open sequence", async ({ page, request }) => {
      await page.goto(sd);
      await expect(main(page).getByText("Hints nudge your thinking without giving the answer. Use as few as you need.")).toHaveCount(1);
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(0);
      const html = await (await request.get(sd)).text();
      for (const id of ["hint-frame", "hint-requirements", "hint-design-1", "hint-design-2", "hint-depth", "hint-follow-up"]) {
         expect(html, id).toContain(`id="${id}"`);
         expect(html, id).toContain(textOf(SD, id));
      }
      // RD-1: the closed summary place is served open in this practice-off build — by design, so the page
      // never moves after loading. The invariant this scan protects is unchanged: every OTHER disclosure
      // (hints, transitional material, references) is server-rendered closed.
      for (const tag of [...html.matchAll(/<details[^>]*\sopen[^>]*>/g)].map((match) => match[0])) expect(tag).toContain("data-summary-place");
   });

   test("a chapter sequence opens in authored order, one at a time, without opening another sequence", async ({ page }) => {
      await page.goto(sd);
      const first = textOf(SD, "hint-design-1");
      const second = textOf(SD, "hint-design-2");
      await expect(revealFor(page, "hint-design-1")).not.toHaveAttribute("open");
      await expect(main(page).getByText(second)).toBeHidden();

      await hintControl(page, /^Show a hint/).nth(2).click(); // frame, requirements, then the two-design sequence
      await expect(main(page).getByText(first)).toBeVisible();
      await expect(main(page).getByText("Hint 1 of 2")).toBeVisible();
      await expect(main(page).getByText(second)).toBeHidden();
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(1);

      await hintControl(page, /^Show the next hint/).click();
      await expect(main(page).getByText(second)).toBeVisible();
      await expect(main(page).getByText("Hint 2 of 2")).toBeVisible();
      await expect(main(page).getByText(/No more hints for High-level design\./)).toBeVisible();
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(2);
      await expect(main(page).getByText(textOf(SD, "hint-frame"))).toBeHidden();
      await expect(main(page).getByText(textOf(SD, "hint-depth"))).toBeHidden();
   });

   test("a unit sequence is attached to its deep dive and opens independently of the unit body disclosure", async ({ page }) => {
      await page.goto(sd);
      const hint = main(page).getByText(textOf(SD, "hint-depth"));
      await expect(hint).toBeHidden();
      await expect(revealFor(page, "hint-depth")).not.toHaveAttribute("open");
      await hintControl(page, /hint 1 for Delivery guarantees/).click();
      await expect(hint).toBeVisible();
      await expect(main(page).getByText(/No more hints for Delivery guarantees\./)).toBeVisible();
      await expect(page.locator("#deep-dive-delivery details")).not.toHaveAttribute("open");
   });

   test("a fragment naming the second hint opens its sequence through that hint, in order", async ({ page }) => {
      await page.goto(`${sd}#hint-design-2`);
      await expect(main(page).getByText(textOf(SD, "hint-design-1"))).toBeVisible();
      await expect(main(page).getByText(textOf(SD, "hint-design-2"))).toBeVisible();
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(2);
   });

   test("a reload returns every sequence to closed, with nothing kept", async ({ page }) => {
      await page.goto(sd);
      await hintControl(page, /^Show a hint/).first().click();
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(1);
      await page.reload();
      await expect(main(page).locator("details[data-reveal][open]")).toHaveCount(0);
      // RD-1: the init script seeds the depth preference as initial state; clear it before measuring,
      // so the pin keeps its exact meaning — the interactions themselves write nothing.
      await page.evaluate(() => window.localStorage.removeItem("in-depth"));
      expect(await page.evaluate(() => [localStorage.length, sessionStorage.length, document.cookie.includes("hint"), location.hash])).toEqual([0, 0, false, ""]);
   });
});

for (const identity of ["signed-out", "unentitled"] as const) {
   test.describe(`a free hint over a withheld target, as ${identity}`, () => {
      test.use({ identity, viewport: { width: 1440, height: 900 } });

      test("keeps the free hint in its follow-up sequence and shows nothing about the withheld target", async ({ page, request }) => {
         await page.goto(stages);
         await expect(page.locator("#hint-follow-up")).toHaveCount(1);
         await expect(page.locator("#follow-up-secret")).toHaveCount(0);
         await hintControl(page, /hint 1 for Follow-ups/).click();
         await expect(main(page).getByText(textOf(STAGES, "hint-follow-up"))).toBeVisible();
         await expect(main(page).getByText(/No more hints for Follow-ups\./)).toBeVisible();
         for (const response of [await request.get(stages), await request.get(stages, { headers: { RSC: "1" } })]) {
            const text = await response.text();
            expect(text).not.toContain("follow-up-secret");
            expect(text).not.toContain(textOf(STAGES, "follow-up-secret"));
            expect(text).toContain(textOf(STAGES, "hint-follow-up"));
         }
      });
   });
}

test.describe("without JavaScript", () => {
   test.use({ javaScriptEnabled: false, viewport: { width: 1440, height: 900 } });

   test("each hint opens in order from the keyboard through native disclosures", async ({ page }) => {
      await page.goto(sd);
      const first = hintControl(page, /^Show a hint/).nth(2);
      await first.focus();
      await page.keyboard.press("Enter");
      await expect(main(page).getByText(textOf(SD, "hint-design-1"))).toBeVisible();
      await expect(main(page).getByText(textOf(SD, "hint-design-2"))).toBeHidden();
      await page.keyboard.press("Tab");
      await expect(hintControl(page, /^Show the next hint/)).toBeFocused();
      await page.keyboard.press("Space");
      await expect(main(page).getByText(textOf(SD, "hint-design-2"))).toBeVisible();
   });
});
