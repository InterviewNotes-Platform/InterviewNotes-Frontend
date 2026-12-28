import fixture from "./catalog/fixture.json";
import { STARTING_API_ORIGIN, STARTING_ORIGIN, expect, test } from "./catalog/harness";

// The two list pages join the cold-start gate (the launch layout's small fixes): while the API starts they answer
// the same temporary 503 with Retry-After, noindex and the automatic reload — never a 200 with an unavailable
// notice and a canonical. In-app navigation stays ungated, exactly as today.
const HEADING = "This page is temporarily unavailable";
const LISTS = [
   { name: "problems", href: "/problems" },
   { name: "knowledge", href: "/knowledge" },
];
const wake = (request: import("@playwright/test").APIRequestContext, delayMs = 60_000) =>
   request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/content/health", delayMs } });
const awake = (request: import("@playwright/test").APIRequestContext) => request.delete(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/content/health" } });

test.describe("the list pages while the API is starting (production mode)", () => {
   test.use({ baseURL: STARTING_ORIGIN });
   test.describe.configure({ mode: "serial", timeout: 90_000 });
   test.afterEach(({ request }) => awake(request));

   for (const { name, href } of LISTS) {
      test(`/${name}: the temporary 503 within the budget, never indexed or stored`, async ({ request }) => {
         await wake(request);
         const started = Date.now();
         const response = await request.get(`${STARTING_ORIGIN}${href}`);
         expect(Date.now() - started).toBeLessThan(10_000);
         expect(response.status()).toBe(503);
         expect(response.headers()["retry-after"]).toBe("15");
         expect(response.headers()["x-robots-tag"]).toBe("noindex, nofollow");
         expect(response.headers()["cache-control"]).toBe("private, no-store");
         expect(await response.text()).toContain(HEADING);
      });

      test(`/${name} with a trailing slash answers the same`, async ({ request }) => {
         await wake(request);
         expect((await request.get(`${STARTING_ORIGIN}${href}/`)).status()).toBe(503);
      });
   }

   test("the reload keeps the query: a filtered list link comes back filtered", async ({ browser, request }) => {
      const context = await browser.newContext({ baseURL: STARTING_ORIGIN });
      const page = await context.newPage();
      try {
         await wake(request);
         expect((await page.goto("/problems?tag=ranking"))?.status()).toBe(503);
         await awake(request);
         const settled = page.waitForResponse((r) => r.url().includes("/problems") && r.request().isNavigationRequest(), { timeout: 30_000 });
         expect((await settled).status()).toBe(200);
         expect(page.url()).toContain("tag=ranking");
      } finally {
         await context.close();
      }
   });

   test("in-app navigation stays ungated: a client-side opening never sees the 503 page", async ({ browser, request }) => {
      const context = await browser.newContext({ baseURL: STARTING_ORIGIN });
      const page = await context.newPage();
      try {
         // The shell arrives while the API is awake, and the quiet rows resolve with their All Problems link…
         expect((await page.goto("/practice"))?.status()).toBe(200);
         const all = page.getByRole("link", { name: "See all" });
         await expect(all).toBeVisible({ timeout: 20_000 });
         // …then the API sleeps again, and the client-side opening of the list never answers the interstitial.
         await wake(request);
         await all.click();
         await page.waitForURL("**/problems**");
         await expect(page.getByRole("heading", { level: 1, name: HEADING })).toHaveCount(0);
      } finally {
         await context.close();
      }
   });

   test("the API answering but the list read failing sends noindex and no canonical", async ({ request }) => {
      // The health probe passes, the items read itself fails: the list page must not be indexed as a 200 shell.
      // A cursor page is the honest read here: the unfiltered first page is a shareable public read, so the
      // fetch cache — warmed by the other tests on this server — would answer it without ever consulting the
      // faulted API; a cursor continuation was never read before, so the fault decides, exactly as in life.
      await request.put(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/items*", status: 503 } });
      try {
         const response = await request.get(`${STARTING_ORIGIN}/problems?cursor=cold-start-probe`);
         const html = await response.text();
         expect(html).not.toContain('rel="canonical"');
         expect(html).toContain("noindex");
      } finally {
         await request.delete(`${STARTING_API_ORIGIN}/__fault`, { params: { path: "/catalog/items*" } });
      }
   });
});
