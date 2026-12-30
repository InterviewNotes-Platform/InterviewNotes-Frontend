import type { APIRequestContext } from "@playwright/test";
import fixture from "./catalog/fixture.json";
import { STARTING_API_ORIGIN, STARTING_ORIGIN, expect, purgeSnapshots, test } from "./catalog/harness";

// A free-tier API that is starting, simulated: the API double holds or fails its catalog answers until the test
// wakes it. The production build on STARTING_ORIGIN, which no other test uses, reads that double; nothing here
// wakes a hosted API.
//
// Since the public-reading amendment of 2026-12-30 these pages are the amendment's §2 surfaces: no startup
// gate runs before them at all. Where no snapshot entry exists the ordinary read's own retry experience
// answers — never the auto-reloading startup interstitial — and where a verified copy exists the page renders
// whole while the backend sleeps. The two list pages, whose reads are filtered and never snapshot-covered,
// keep the gate: they are pinned in list-cold-start.spec.ts.
const HANG_MS = 60_000;
const STARTUP_HEADING = "This page is temporarily unavailable";
const UNAVAILABLE = "This content is temporarily unavailable. Please try again later.";
const LESSON = fixture.items.find((item) => item.id === "lesson.catalog-e2e-free")!;
const TRACK = fixture.tracks.find((track) => track.slug === "p3-single")!;
const PAGES = [
   { name: "Lesson", href: `/lessons/${LESSON.slug}`, title: LESSON.title },
   { name: "Track", href: `/tracks/${TRACK.slug}`, title: TRACK.title },
];

const hang = (request: APIRequestContext, path: string) => request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path, delayMs: HANG_MS } });
const awake = (request: APIRequestContext) => request.delete(`${STARTING_API_ORIGIN}/__fault`);

test.describe("a catalog item or Track page while the API is starting (production mode)", () => {
   test.use({ baseURL: STARTING_ORIGIN });
   test.describe.configure({ mode: "serial", timeout: 90_000 });
   // Every attempt starts cold: a copy written by one attempt's successful reload would serve first in the
   // next — exactly what the inversion is for — and the cold-read assertions could never pass again.
   test.afterEach(async ({ request }) => {
      await awake(request);
      await purgeSnapshots(request, STARTING_ORIGIN);
   });

   for (const { name, href, title } of PAGES) {
      test(`${name}: no startup interstitial — the ordinary retry experience answers, and the page renders once the API does`, async ({ page, request }) => {
         const readPath = name === "Lesson" ? `/catalog/items/lesson/${LESSON.slug}*` : `/catalog/tracks/${TRACK.slug}`;
         await hang(request, readPath);
         const response = await page.goto(href);
         // The surface renders and says its own state: never the startup screen the gate answered before the amendment.
         expect(response?.status()).toBe(200);
         await expect(page.getByRole("heading", { level: 1, name: STARTUP_HEADING })).toHaveCount(0);
         await expect(page.getByText(UNAVAILABLE).first()).toBeVisible({ timeout: 20_000 });
         await expect(page.getByRole("heading", { level: 1, name: title })).toHaveCount(0);

         await awake(request);
         await page.reload();
         await expect(page.getByRole("heading", { level: 1, name: title })).toBeVisible({ timeout: 20_000 });
         await expect(page.getByText(UNAVAILABLE)).toHaveCount(0);
      });
   }

   test("a held copy renders the whole Lesson while the backend hangs: a cold backend does not block published Free reading", async ({ page, request }) => {
      // The copy: one ordinary read while the API answers.
      expect((await page.goto(PAGES[0].href))?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: LESSON.title })).toBeVisible();
      // The backend now hangs far beyond any read budget — every catalog read, metadata included. The verified
      // copy renders: the amendment's core rule. And because the page is real content, not a notice, it keeps
      // its own title and never says noindex: a crawler meets the page, exactly as if the backend were awake.
      await hang(request, "/catalog*");
      const started = Date.now();
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: LESSON.title })).toBeVisible({ timeout: 15_000 });
      expect(Date.now() - started, "the page waited on the hanging backend instead of rendering its copy").toBeLessThan(10_000);
      await expect(page.getByText(UNAVAILABLE)).toHaveCount(0);
      // The title takes the meta read's timeout first — the copy answer comes after it, inside one render.
      await expect(page).toHaveTitle(`${LESSON.title} | InterviewNotes`, { timeout: 20_000 });
      await expect(page.locator('meta[name="robots"]')).toHaveCount(0);
   });

   test("a withdrawn copy serves once more and never again: the refresh behind the serve retires it in one round trip", async ({ page, request }) => {
      const itemReads = `/catalog/items/lesson/${LESSON.slug}*`;
      // The copy, exactly as above — then the item is withdrawn: the API answers 404 for it now.
      expect((await page.goto(PAGES[0].href))?.status()).toBe(200);
      await expect(page.getByRole("heading", { level: 1, name: LESSON.title })).toBeVisible();
      await request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: itemReads, status: 404 } });
      // The amendment's accepted exposure: this read may still serve the older copy once — and the fresh read
      // behind it meets the authoritative 404 and deletes the entry.
      await page.reload();
      await expect(page.getByRole("heading", { level: 1, name: LESSON.title })).toBeVisible({ timeout: 15_000 });
      // Once the deletion has landed the copy is gone for every client: with the backend now failing, the page
      // meets its own retry experience and the withdrawn title is nowhere.
      await expect
         .poll(
            async () => {
               await request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: itemReads, status: 503 } });
               await page.reload();
               return page.getByRole("heading", { level: 1, name: LESSON.title }).count();
            },
            { timeout: 15_000 }
         )
         .toBe(0);
      await expect(page.getByText(UNAVAILABLE).first()).toBeVisible();
   });

   test("a missing item is never a false 404 while the API is starting, and a 404 once it answers", async ({ request }) => {
      const missing = `${STARTING_ORIGIN}/lessons/catalog-e2e-missing`;
      await hang(request, "/catalog/items/lesson/catalog-e2e-missing*");
      const response = await request.get(missing);
      expect(response.status()).toBe(200);
      expect(await response.text()).toContain("temporarily unavailable");
      await awake(request);
      expect((await request.get(missing)).status()).toBe(404);
   });
});
