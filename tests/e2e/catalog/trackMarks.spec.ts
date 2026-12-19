import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Page } from "@playwright/test";
import fixture from "./fixture.json";
import { expect, FAKE_AUTH_ORIGIN, ITEM_API_ORIGIN, READER_ORIGIN, test } from "./harness";

// P7-T46: completion marks on the Track board, on the reader build (Prepare flag on, item-state double as API).
// Its own Track and items, so no state is shared with readerControls.spec.ts.
const TRACK = "p2-t4-curriculum";
const DONE = "lesson.p2-t4-foundations";
const OPEN = "problem.p2-t4-practice";
const HIDDEN = "lesson.p2-t4-premium-depth";
const { token, user } = fixture.identities.unentitled;
const TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"];

test.use({ baseURL: READER_ORIGIN });

// The browser calls the item-state API itself, so a test counts its own page's requests there; the double's log is shared
// by every test running at the same time, so it cannot say which page made a request.
const own = (page: Page) => {
   const sent: string[] = [];
   page.on("request", (made) => {
      const url = new URL(made.url());
      if (url.origin === ITEM_API_ORIGIN) sent.push(`${made.method()} ${url.pathname}`);
   });
   return sent;
};
const row = (page: Page, title: RegExp) => page.getByRole("navigation", { name: /outline$/ }).getByRole("link", { name: title });
const slot = (page: Page, title: RegExp) => row(page, title).locator('[data-slot="entry-leading"]');
const boxOf = async (page: Page, title: RegExp) => ({ row: await row(page, title).boundingBox(), slot: await slot(page, title).boundingBox() });

async function seed(request: APIRequestContext, id: string, completed: boolean) {
   await request.delete(`${ITEM_API_ORIGIN}/__item-state?user=${user.id}&content=${id}`);
   if (completed) {
      const sent = await request.patch(`${ITEM_API_ORIGIN}/me/prep/item-state/${id}`, {
         headers: { authorization: `Bearer ${token}` },
         data: { version: 0, completed: true },
      });
      expect(sent.ok()).toBe(true);
   }
}

test.describe("signed in, M2 on", () => {
   test.use({ identity: "unentitled" });

   test.beforeAll(async ({ request }) => {
      await seed(request, DONE, true);
      await seed(request, OPEN, false);
      await seed(request, HIDDEN, false);
   });

   test("marks the completed Lesson, leaves the others plain, and moves nothing when the mark arrives", async ({ page }) => {
      let release = () => {};
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.route(`${ITEM_API_ORIGIN}/me/prep/item-state/*`, async (route) => {
         await held;
         await route.fallback();
      });
      await page.goto(`/tracks/${TRACK}`);
      const foundations = /Synthetic Foundations Lesson/;
      await expect(slot(page, foundations)).toBeVisible();
      const before = await Promise.all([boxOf(page, foundations), boxOf(page, /Synthetic Practice Step/)]);
      expect(await page.locator('[data-state="completed"]').count()).toBe(0);

      release();
      await expect(slot(page, foundations)).toHaveAttribute("data-state", "completed");
      const after = await Promise.all([boxOf(page, foundations), boxOf(page, /Synthetic Practice Step/)]);
      expect(after).toEqual(before);
      expect(before[0].slot).toMatchObject({ width: 24, height: 24 });
      await expect(row(page, foundations)).toHaveAccessibleName(/^Completed\s*Synthetic Foundations Lesson/);
      await expect(slot(page, /Synthetic Practice Step/)).not.toHaveAttribute("data-state", "completed");
      await expect(row(page, foundations)).toHaveAttribute("href", /\/lessons\//);
   });

   test("asks for the capability, then reads each of the Track's steps once, and writes nothing", async ({ page }) => {
      const sent = own(page);
      const origins = new Set<string>();
      page.on("request", (made) => origins.add(new URL(made.url()).origin));
      await page.goto(`/tracks/${TRACK}`);
      await expect(slot(page, /Synthetic Foundations Lesson/)).toHaveAttribute("data-state", "completed");
      await expect.poll(() => sent.filter((line) => line.includes(HIDDEN)).length).toBe(1);
      await page.waitForTimeout(500);
      // The browser reaches no catalog origin: beyond the app and its sign-in service, it calls only the item-state API.
      expect([...origins].filter((origin) => origin !== READER_ORIGIN && origin !== FAKE_AUTH_ORIGIN)).toEqual([ITEM_API_ORIGIN]);
      expect(sent[0]).toBe("GET /me/prep/features");
      for (const id of [DONE, OPEN, HIDDEN]) expect(sent.filter((line) => line.includes(id))).toEqual([`GET /me/prep/item-state/${id}`]);
      expect(sent.every((line) => line.startsWith("GET "))).toBe(true);
   });

   test("counts the Track and its Modules from recorded completions, and names the next step (§2.2.9)", async ({ page }) => {
      await page.goto(`/tracks/${TRACK}`);
      const main = page.getByRole("main");
      await expect(main.getByRole("progressbar", { name: "Track progress" })).toHaveAttribute("aria-valuetext", "1 of 3 steps completed");
      await expect(main).toContainText("Module 1 · In progress");
      await expect(main).toContainText("Module 2 · Not started");
      await expect(main.getByRole("link", { name: "Continue" })).toHaveAttribute("href", `/problems/${OPEN.split(".")[1]}`);
      await expect(slot(page, /Synthetic Practice Step/)).toHaveAttribute("data-state", "current");
      await expect(main).not.toContainText(/streak|stars?\b|you've finished|congratulations/i);
      expect((await new AxeBuilder({ page }).withTags(TAGS).analyze()).violations).toEqual([]);
      await page.goto(`/tracks/${TRACK}/modules/foundations`);
      await expect(main).toContainText("Module 1 of 3 · 1 of 2 done");
      await expect(main.getByRole("button", { name: /^Lessons/ })).toContainText("1 Lesson · 1 done");
   });

   test("leaves the mark out of the tab order: the links are the only stops, in order", async ({ page }) => {
      await page.goto(`/tracks/${TRACK}`);
      await expect(slot(page, /Synthetic Foundations Lesson/)).toHaveAttribute("data-state", "completed");
      await row(page, /Synthetic Foundations Lesson/).focus();
      await page.keyboard.press("Tab");
      await expect(row(page, /Synthetic Practice Step/)).toBeFocused();
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: /^Open Module 1:/ })).toBeFocused();
      expect(await page.locator('[data-slot="entry-leading"] :is(a, button, [tabindex])').count()).toBe(0);
   });

   for (const colorScheme of ["light", "dark"] as const) {
      for (const width of [390, 1440]) {
         test.describe(`${colorScheme} at ${width}px`, () => {
            test.use({ colorScheme, viewport: { width, height: 900 } });

            test("has no WCAG A or AA violation with a mark shown, and no horizontal overflow", async ({ page }) => {
               await page.goto(`/tracks/${TRACK}`);
               await expect(slot(page, /Synthetic Foundations Lesson/)).toHaveAttribute("data-state", "completed");
               const { violations } = await new AxeBuilder({ page }).withTags(TAGS).analyze();
               expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
               expect(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)).toBe(false);
            });
         });
      }
   }
});

test.describe("signed out", () => {
   test.use({ identity: "signed-out" });

   test("shows no mark and makes no request to the item-state API", async ({ page }) => {
      const sent = own(page);
      await page.goto(`/tracks/${TRACK}`);
      await expect(row(page, /Synthetic Foundations Lesson/)).toBeVisible();
      await page.waitForTimeout(500);
      expect(await page.locator('[data-state="completed"]').count()).toBe(0);
      expect(sent).toEqual([]);
   });
});
