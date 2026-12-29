import { expect, test, INVALIDATION_API_ORIGIN, INVALIDATION_ORIGIN, purgeSnapshots } from "./harness";

/*
 * The cache-invalidation ruling (frontend#272 review): shareable public catalog reads carry a cache tag, and the
 * tag is expired — immediate expiry, never a stale serve — in the purge endpoint and wherever a negative answer or
 * a scan rejection retires a copy. These pins run against the production build, whose shareable reads are cached
 * exactly as the live site's are; a preview deployment reads uncached and could prove nothing here. The double is
 * private to this file, so its cache, its copies and its faults belong to these tests alone.
 */

test.use({ baseURL: INVALIDATION_ORIGIN });
test.describe.configure({ mode: "serial" });

const inject = (request: import("@playwright/test").APIRequestContext) =>
   request.put(`${INVALIDATION_API_ORIGIN}/__fault`, { params: { path: "/catalog/tracks*", status: 404 } });

test.afterEach(async ({ request }) => void (await request.delete(`${INVALIDATION_API_ORIGIN}/__fault`)));

const trackLinks = (page: import("@playwright/test").Page) => page.getByRole("main").getByRole("link", { name: /^Open / });
const unavailable = (page: import("@playwright/test").Page) => page.getByText(/temporarily unavailable/);

test("after the purge the next read neither serves nor stores the cached body", async ({ page, request }) => {
   // Warm the cache and the copy with a successful read, then withdraw every Track read at the double.
   await page.goto("/tracks/all");
   await expect(trackLinks(page).first()).toBeVisible();
   await inject(request);
   // The operator purge empties the store — and must expire the framework cache with it. Reload: a live cached
   // body would render the links again (and rewrite the copy); an expired one leaves only the backend's 404.
   await purgeSnapshots(request, INVALIDATION_ORIGIN);
   await page.reload();
   await expect(unavailable(page).first()).toBeVisible({ timeout: 10000 });
   await expect(trackLinks(page)).toHaveCount(0);
   // And it stays gone: no cached body may rewrite the copy and resurrect the list behind the failure.
   await page.waitForTimeout(2500);
   await page.reload();
   await expect(unavailable(page).first()).toBeVisible();
   await expect(trackLinks(page)).toHaveCount(0);
});

test("after a negative refresh the next read neither serves nor stores the cached body", async ({ page, request }) => {
   // Warm cache and copy, then withdraw. The serve-first order is the accepted exposure: the copy renders once…
   await page.goto("/tracks/all");
   await expect(trackLinks(page).first()).toBeVisible();
   await inject(request);
   await page.reload();
   await expect(trackLinks(page).first()).toBeVisible();
   // …and the refresh behind that serve meets the 404: the copy is retired and the cache expired. From then on
   // every read must meet the backend's honest answer — a live cache would resurrect the list forever.
   await expect
      .poll(
         async () => {
            await page.reload();
            return (await trackLinks(page).count()) === 0 && (await unavailable(page).count()) > 0;
         },
         { timeout: 15000, intervals: [1000, 1500, 2000] }
      )
      .toBe(true);
   // Stability: it never comes back while the backend still answers the withdrawal.
   await page.waitForTimeout(2000);
   await page.reload();
   await expect(unavailable(page).first()).toBeVisible();
   await expect(trackLinks(page)).toHaveCount(0);
});
