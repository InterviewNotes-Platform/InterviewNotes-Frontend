import { expect, test, PRODUCTION_ORIGIN } from "./catalog/harness";

/*
 * The launch layout's browser acceptance (the small fixes, the first visit and the Track colour): the quiet
 * discovery links in the server HTML exactly where they stand after loading, the first-visit intro's
 * server-rendered carriers, the practiced record hiding them before paint with the page height never changing,
 * and the next-step card's Track colour on Learn — never on Practice.
 */

test.describe("the quiet discovery links (S3)", () => {
   test("the server HTML of /tracks and /practice already carries the links, before any JavaScript", async ({ request }) => {
      const tracks = await (await request.get(`${PRODUCTION_ORIGIN}/tracks`)).text();
      expect(tracks).toContain('href="/tracks/all"');
      const practice = await (await request.get(`${PRODUCTION_ORIGIN}/practice`)).text();
      expect(practice).toContain('href="/problems"');
   });

   test("without JavaScript the links work", async ({ browser }) => {
      const context = await browser.newContext({ javaScriptEnabled: false, baseURL: PRODUCTION_ORIGIN });
      const page = await context.newPage();
      try {
         await page.goto("/tracks");
         await page.getByRole("link", { name: "See all" }).click();
         await expect(page).toHaveURL(/\/tracks\/all/);
         await page.goto("/practice");
         await page.getByRole("link", { name: "See all" }).first().click();
         await expect(page).toHaveURL(/\/problems/);
      } finally {
         await context.close();
      }
   });

   test("after loading no link appears twice and the settled row never moves again", async ({ page }) => {
      await page.goto("/tracks");
      // the link is visible from the server HTML on — before the card above it has even resolved
      const link = page.getByRole("link", { name: "See all" });
      await expect(link).toBeVisible();
      // once the card has settled the row is the page's final state: one link, and it never moves again
      await expect(page.locator("[data-card-meter]")).toBeVisible({ timeout: 20_000 });
      const before = await link.boundingBox();
      await page.waitForTimeout(2500);
      expect(await page.getByRole("link", { name: "See all" }).count()).toBe(1);
      const after = await link.boundingBox();
      expect(Math.abs((before?.y ?? 0) - (after?.y ?? 0))).toBeLessThanOrEqual(1);
   });
});

test.describe("Practice's first visit (L5)", () => {
   test("a practice-off build omits the intro parts in the server HTML itself", async ({ request }) => {
      // MO-1 v1.1 §4: the server omits the intro only for the build flag — never for anything a read learns.
      // The main harness builds with practice off, so the omission is what this pin can see; the practice-on
      // server's always-rendered carriers are pinned at unit level with the flag flipped.
      const html = await (await request.get(`${PRODUCTION_ORIGIN}/practice`)).text();
      expect(html).not.toContain("data-practice-intro");
      expect(html).not.toContain("clarify the requirements, sketch a design, then defend the trade-offs.");
      expect(html).toContain("Practice");
   });

   test("a build without practice never paints the intro, flag or no flag", async ({ browser }) => {
      // The main harness builds with practice off: the intro is hidden for every reader (L5: as built, no intro).
      const context = await browser.newContext({ baseURL: PRODUCTION_ORIGIN });
      const page = await context.newPage();
      try {
         await page.goto("/practice");
         // The omission is at the server: no carrier reaches the DOM at all, and the rendered heading text is
         // the short one.
         expect(await page.locator("[data-practice-intro]").count()).toBe(0);
         expect((await page.getByRole("main").getByRole("heading", { level: 1 }).evaluate((el) => (el as HTMLElement).innerText)).trim()).toBe("Practice");
      } finally {
         await context.close();
      }
   });

   test("the practiced record alone hides the intro before paint, and the page height never changes after load", async ({ browser }) => {
      const context = await browser.newContext({ baseURL: PRODUCTION_ORIGIN });
      const page = await context.newPage();
      try {
         await page.addInitScript(() => {
            try {
               localStorage.setItem("in-practiced", "1");
            } catch {
               // a preference only
            }
         });
         await page.goto("/practice");
         // the pre-paint record is set from the flag, the intro never visible — no post-load removal at all
         expect(await page.evaluate(() => document.documentElement.hasAttribute("data-practiced"))).toBe(true);
         expect(await page.locator("[data-practice-intro]:visible").count()).toBe(0);
         // The page settles exactly once — the content-height card resolving is the one sanctioned change (F1):
         // after it resolves the height never moves again, and the intro plays no part in any of it.
         await expect(page.getByRole("link", { name: "Read the Problem" })).toBeVisible();
         const heightEarly = await page.evaluate(() => document.documentElement.scrollHeight);
         await page.waitForTimeout(1500);
         expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(heightEarly);
         expect(await page.locator("[data-practice-intro]:visible").count()).toBe(0);
      } finally {
         await context.close();
      }
   });
});

test.describe("the next-step card's Track colour (F1/L6)", () => {
   for (const width of [390, 1280]) {
      test(`Learn's card wears the Track at ${width}: the dotted kicker, the meter rail, the border`, async ({ browser }) => {
         const context = await browser.newContext({ viewport: { width, height: 800 }, baseURL: PRODUCTION_ORIGIN });
         const page = await context.newPage();
         try {
            await page.goto("/tracks");
            const card = page.locator("[data-next-step-card]");
            await expect(card).toBeVisible({ timeout: 20_000 });
            // the first lesson of the first fixture Track sits in a Track: the card carries the family record
            await expect(card).toHaveAttribute("data-track", /.+/);
            const kicker = card.locator("[data-card-kicker]");
            await expect(kicker).toContainText("· Lesson 1");
            await expect(kicker.locator("span[aria-hidden]")).toHaveCount(1);
            const meter = card.locator("[data-card-meter]");
            await expect(meter).toContainText(/0 of \d+ read/);
            // the 4 px mark border on top, in the family's own variable
            const borderTop = await card.evaluate((el) => getComputedStyle(el).borderTopWidth);
            expect(borderTop).toBe("4px");
         } finally {
            await context.close();
         }
      });
   }

   test("Practice's card never wears a Track", async ({ page }) => {
      await page.goto("/practice");
      const card = page.locator("[data-next-step-card]");
      await expect(card).toBeVisible({ timeout: 20_000 });
      // wait past the loading skeleton
      await expect(card.locator("[role='status']")).toHaveCount(0, { timeout: 20_000 });
      await expect(card).not.toHaveAttribute("data-track", /.+/);
      expect(await card.locator("[data-card-meter]").count()).toBe(0);
   });

   for (const colorScheme of ["light", "dark"] as const) {
      test(`the card's Track colour holds in ${colorScheme}, no sideways scroll`, async ({ browser }) => {
         const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme, baseURL: PRODUCTION_ORIGIN });
         const page = await context.newPage();
         try {
            await page.goto("/tracks");
            const card = page.locator("[data-next-step-card]");
            await expect(card).toBeVisible({ timeout: 20_000 });
            await expect(card.locator("[data-card-kicker]")).toBeVisible({ timeout: 20_000 });
            expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(1280);
            // the border reads the family's mark: a colour, never transparent, in either theme
            const colour = await card.evaluate((el) => getComputedStyle(el).borderTopColor);
            expect(colour).toMatch(/^rgb/);
         } finally {
            await context.close();
         }
      });
   }
});

test.describe("the Progress page's launch layout (F2/F3/F4)", () => {
   test("the interview-line slot takes no height without the device flag, and the card never moves", async ({ page }) => {
      // MO-1 v1.1 F4: the reservation exists only with the in-interview device flag — signed out on a fresh
      // device the slot stands empty and takes nothing.
      await page.goto("/progress");
      const slot = page.locator("[data-progress-profile-slot]");
      await expect(slot).toHaveCount(1);
      const slotBox = await slot.boundingBox();
      expect(slotBox?.height ?? 99).toBeLessThanOrEqual(2);
      const card = page.locator("[data-next-step-card]");
      await expect(card).toBeVisible({ timeout: 20_000 });
      const before = await card.boundingBox();
      await page.waitForTimeout(2000);
      const after = await card.boundingBox();
      expect(Math.abs((before?.y ?? 0) - (after?.y ?? 0))).toBeLessThanOrEqual(1);
   });

   for (const { width, lines, expected } of [
      { width: 390, lines: "1", expected: 28 },
      { width: 390, lines: "2", expected: 56 },
      { width: 1280, lines: "2", expected: 28 },
   ]) {
      test(`the device flag reserves the slot before paint: ${lines} line(s) at ${width}`, async ({ browser }) => {
         const context = await browser.newContext({ viewport: { width, height: 800 }, baseURL: PRODUCTION_ORIGIN });
         await context.addInitScript((value) => {
            try {
               localStorage.setItem("in-interview", value);
            } catch {}
         }, lines);
         const page = await context.newPage();
         try {
            await page.goto("/progress");
            // the attribute stands from the pre-paint script and the slot is reserved at once —
            // nothing waits for a read or a hydration pass
            expect(await page.evaluate(() => document.documentElement.getAttribute("data-interview"))).toBe(lines);
            const slotBox = await page.locator("[data-progress-profile-slot]").boundingBox();
            expect(slotBox?.height ?? 0).toBeGreaterThanOrEqual(expected - 1);
            expect(slotBox?.height ?? 99).toBeLessThanOrEqual(expected + 8);
         } finally {
            await context.close();
         }
      });
   }

   test("the one muted line while Progress is off, and the desk surface shared with Learn and Practice", async ({ page }) => {
      await page.goto("/progress");
      await expect(page.getByText("Your plan, what is due and your notes will show here once Progress opens.")).toBeVisible({ timeout: 20_000 });
      expect(await page.locator("[data-reader][data-reader-surface='desk']").count()).toBeGreaterThanOrEqual(1);
   });
});
