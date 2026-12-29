import { canonical, expect, item, test } from "./harness";

// FE-3R Study preserves the one-hop semantic link lines that help a reader connect requirements, assumptions and design
// decisions. Alternatives remain open comparison material; transitional follow-up trees and rubric links remain available closed.
const SD = item("problem.p4-sd-complete");
const sd = canonical(SD.id);
const textOf = (section: string) => SD.sections!.find((candidate) => candidate.id === section)!.text;

test.describe("semantic links in the Study reader", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("an assumption names the trade-off it conditions, close to the assumption and without inventing interaction", async ({ page }) => {
      await page.goto(sd);
      const assumption = page.locator("#assume-fanout");
      await expect(assumption).toContainText("Conditions: Queue or direct send?");
      await expect(assumption).toContainText(textOf("assume-fanout"));
      const line = assumption.getByText("Conditions: Queue or direct send?");
      const body = assumption.getByText(textOf("assume-fanout"));
      const [lineBox, bodyBox] = await Promise.all([line.boundingBox(), body.boundingBox()]);
      expect(lineBox!.y).toBeLessThan(bodyBox!.y);
      await expect(line).not.toHaveAttribute("href", /./);
   });

   test("alternatives keep their comparison lines, while transitional follow-up and rubric lines remain attached", async ({ page }) => {
      await page.goto(sd);
      await expect(page.locator("#alt-direct")).toContainText("Alternative to: Queue or direct send?");
      await expect(page.locator("#alt-whole")).toContainText("Alternative to: the reference solution");
      await expect(page.locator("#follow-up-lag")).toContainText("Probes: Delivery guarantees");
      await expect(page.locator("#follow-up-ordering")).toContainText("Probes: Ordering");
      await expect(page.locator("#rubric-delivery")).toContainText("Mostly evaluates: Design");
      await expect(page.locator("#rubric-delivery")).toContainText("Architecture");
      for (const id of ["follow-up-lag", "follow-up-lag-branch", "rubric-delivery"]) {
         await expect(page.locator(`#${id}`)).toHaveCount(1);
         await expect(page.locator(`#${id} > details`)).not.toHaveAttribute("open");
      }
      await expect(page.locator("#follow-up-lag")).toContainText("Then, depending on the answer");
   });

   test("the visible link line is server-rendered and never leaks a withheld target title", async ({ page, request }) => {
      await page.goto(sd);
      const html = await (await request.get(sd)).text();
      expect(html).toContain("Conditions: Queue or direct send?");
      expect(html).not.toContain("material included with full access");
   });
});
