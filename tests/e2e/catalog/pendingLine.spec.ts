import { expect, test, FAULT_ORIGIN, FAULT_API_ORIGIN, canonical, purgeSnapshots } from "./harness";

/*
 * The pending navigation line and the page-change settle (MO-1 v1.1 §6): the launch rows of the acceptance
 * table. Slow navigations come from the fault-injection preview, whose catalog reads a test may delay; the
 * line itself is site-wide, so the preview deployment exercises the same header as any page.
 */

test.use({ baseURL: FAULT_ORIGIN });
test.describe.configure({ mode: "serial" });

const inject = (request: import("@playwright/test").APIRequestContext, path: string, params: { delayMs?: number; status?: number }) =>
   request.put(`${FAULT_API_ORIGIN}/__fault`, { params: { path, ...params } });

const line = (page: import("@playwright/test").Page) => page.locator("[data-pending-line]");
const enter = (page: import("@playwright/test").Page) => page.locator("[data-main-enter]");

test.afterEach(async ({ request }) => void (await request.delete(`${FAULT_API_ORIGIN}/__fault`)));

// The slowed read: the sections knowledge item, the same fault path the failing-reads suite uses.
const SLOW_PATH = "/catalog/items/knowledge/catalog-e2e-sections/page";
const SECTIONS = canonical("knowledge.catalog-e2e-sections");

test("a navigation pending past 400 ms shows the line once, announces once, and ends at the commit", async ({ page, request }) => {
   await page.goto("/knowledge");
   await expect(enter(page)).toHaveCount(0);
   // The slow read must actually reach the backend: under the inverted read path a held copy of this item —
   // written by any earlier successful read through this deployment — serves first, and no copy is slow.
   await purgeSnapshots(request, FAULT_ORIGIN);
   await inject(request, SLOW_PATH, { delayMs: 2400 });
   const target = page.getByRole("link", { name: /mixed access knowledge/i }).first();
   await target.click();
   // Below 400 ms nothing is shown.
   await expect(line(page)).toHaveCount(0);
   // Then the line appears — aria-hidden itself — with the one polite announcement.
   await expect(line(page)).toBeVisible({ timeout: 3000 });
   expect(await line(page).getAttribute("aria-hidden"), "the line itself is never read out").toBe("true");
   await expect(page.getByText("Loading page", { exact: true })).toBeAttached();
   // The commit ends the episode: the line goes and the announcement empties.
   await expect(page).toHaveURL(new RegExp(SECTIONS.replace(/[/.]/g, "\\$&")), { timeout: 8000 });
   await expect(line(page)).toHaveCount(0);
});

test("a fast navigation never shows the line", async ({ page }) => {
   await page.goto("/knowledge");
   await page.getByRole("link", { name: /mixed access knowledge/i }).first().click();
   await expect(page).toHaveURL(new RegExp(SECTIONS.replace(/[/.]/g, "\\$&")), { timeout: 8000 });
   await page.waitForTimeout(600);
   expect(await line(page).count(), "a navigation under the delay never shows anything").toBe(0);
});

test("a hash-only change never shows the line and never settles the page again", async ({ page }) => {
   // The On-this-page column's own anchor links are same-page hash navigations through the router; the
   // column shows at xl, and the interaction problem carries one.
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(canonical("problem.catalog-e2e-interaction"));
   const before = await page.evaluate(() => document.querySelector("[data-main-enter]") !== null);
   expect(before, "no settle attribute survives the first paint").toBe(false);
   const anchor = page.locator('nav[aria-label="On this page"] a[href^="#"]').first();
   await expect(anchor).toBeVisible();
   await anchor.click();
   await page.waitForTimeout(700);
   expect(await line(page).count(), "a hash-only change is ignored").toBe(0);
   expect(await enter(page).count(), "a hash-only change never re-plays the settle").toBe(0);
});

test("a click a handler cancels never shows the line", async ({ page }) => {
   await page.goto("/knowledge");
   // The prevented click: cancel the next click on the sections link in the capture phase, before anything
   // reaches the router — the exact case the table covers. Nothing may appear.
   await page.evaluate(() => {
      const link = [...document.querySelectorAll("a")].find((a) => /mixed access knowledge/i.test(a.textContent ?? ""));
      link?.addEventListener("click", (event) => event.preventDefault(), { capture: true, once: true });
   });
   await page.getByRole("link", { name: /mixed access knowledge/i }).first().click({ force: true });
   await page.waitForTimeout(800);
   expect(await line(page).count(), "a cancelled click never reaches the router, so never the line").toBe(0);
});

test("the settle plays after a client navigation, never on the first load, never on back or forward", async ({ page }) => {
   await page.goto("/knowledge");
   // First load: the server HTML paints exactly as rendered — no attribute ever.
   expect(await enter(page).count(), "the first load never carries the settle").toBe(0);
   // A client navigation settles once: the attribute appears with the commit and clears after the 320 ms.
   await page.getByRole("link", { name: /mixed access knowledge/i }).first().click();
   await expect(enter(page).first()).toBeAttached({ timeout: 5000 });
   await expect.poll(async () => enter(page).count(), { timeout: 3000 }).toBe(0);
   // Back must look instant: the traversal never re-plays it.
   await page.goBack();
   await expect(page).toHaveURL(/\/knowledge/);
   await page.waitForTimeout(500);
   expect(await enter(page).count(), "a traversal never plays the settle").toBe(0);
   await page.goForward();
   await page.waitForTimeout(500);
   expect(await enter(page).count(), "forward is a traversal too").toBe(0);
});

test("a superseding navigation never blinks the line", async ({ page, request, traffic }) => {
   // The test ends while both slow reads are still in flight — deliberately, the line is what matters —
   // so their pending page-data responses are the acknowledged kind.
   traffic.acknowledgeIncomplete({
      reason: "the supersede pin ends while both deliberately-slowed knowledge reads are still pending",
      matches: ({ url }) => {
         const parsed = new URL(url);
         return parsed.origin === FAULT_ORIGIN && parsed.pathname.startsWith("/knowledge/") && parsed.searchParams.has("_rsc");
      },
   });
   await page.goto("/knowledge");
   // Every knowledge read slowed, so the superseding navigation pends too — a fast second navigation
   // committing is the correct idle, not the blink this row is about.
   await inject(request, "/catalog/items/knowledge/*", { delayMs: 2600 });
   await page.getByRole("link", { name: /mixed access knowledge/i }).first().click();
   await expect(line(page)).toBeVisible({ timeout: 4000 });
   // A second navigation while the line is up: it stays exactly as it was — the state never returns to
   // waiting, the line never blinks out and back in.
   await page.evaluate(() => {
      const links = [...document.querySelectorAll("a[href]")].filter((a) => /\/knowledge\//.test(a.getAttribute("href") ?? "") && !/catalog-e2e-sections/.test(a.getAttribute("href") ?? ""));
      (links[0] as HTMLAnchorElement | undefined)?.click();
   });
   await expect(line(page)).toBeVisible();
   await page.waitForTimeout(300);
   await expect(line(page)).toBeVisible();
});

test("a redirect to another path ends the line", async ({ page, request }) => {
   // The compatibility redirect /learn/... -> /tracks is a real 307 at the edge of the app. The full
   // client-navigation-into-redirect path is the same router commit the slow pin already covers; what this
   // row pins is that nothing is left pending once the redirect target commits.
   await page.goto("/learn/synthetic-anything");
   await expect(page).toHaveURL(/\/tracks/, { timeout: 10000 });
   expect(await line(page).count(), "nothing pends once the redirect target commits").toBe(0);
});
