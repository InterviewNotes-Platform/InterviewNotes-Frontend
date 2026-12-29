import type { BrowserContext, Page } from "@playwright/test";
import fixture from "./fixture.json";
import { canonical, expect, instrumentTraffic, ITEM_API_ORIGIN, itemStateCalls, itemStateLog, READER_ORIGIN, sessionCookie, tagCaller, test } from "./harness";

// The item-state double keeps one request log for every test running at once. These are the controls for the tag that
// keeps one test's log apart from another's: the tests in readerControls.spec.ts and readerNotes.spec.ts that expect silence rely on it.
const KNOWLEDGE = "knowledge.catalog-e2e-sections";
const LESSON = "lesson.p3-seq-two";

// Signed in with the learner's token, so the deliberate request is answered 200: the harness fails a test on any browser console error.
test.use({ baseURL: READER_ORIGIN, identity: "unentitled" });

const ask = (page: Page, path: string, token?: string) =>
   page.evaluate(
      ([origin, to, bearer]) => fetch(`${origin}${to}`, bearer ? { headers: { authorization: `Bearer ${bearer}` } } : {}).then(async (response) => (await response.text(), response.status)),
      [ITEM_API_ORIGIN, path, token] as const,
   );

test("a request for a different item is still seen by the check that a Knowledge page makes none", async ({ page, request, caller }) => {
   await page.goto(canonical(KNOWLEDGE));
   await expect(page.locator("h1").first()).toBeVisible();
   expect(itemStateCalls(await itemStateLog(request, caller))).toEqual([]);

   expect(await ask(page, `/me/prep/item-state/${LESSON}`, fixture.identities.unentitled.token)).toBe(200);
   const seen = itemStateCalls(await itemStateLog(request, caller));
   expect(seen).toEqual([`GET /me/prep/item-state/${LESSON}`]);
   expect(() => expect(seen).toEqual([])).toThrow();
});

test("two browsers asking at the same moment, neither signed in, each read back only their own requests", async ({ browser, request, caller }) => {
   const callers = [`${caller}.a`, `${caller}.b`];
   const pages = await Promise.all(
      callers.map(async (caller) => {
         const context = await browser.newContext({ baseURL: READER_ORIGIN });
         await tagCaller(context, caller);
         const page = await context.newPage();
         await page.goto(canonical(KNOWLEDGE));
         return page;
      }),
   );
   const itemsOf = (caller: string) => Array.from({ length: 8 }, (_, n) => `/me/prep/item-state/lesson.${caller}-${n}`);

   await Promise.all(pages.flatMap((page, index) => itemsOf(callers[index]).map((path) => ask(page, path))));
   // A call the double cannot attribute: it must show up in no caller's log.
   await request.get(`${ITEM_API_ORIGIN}/me/prep/item-state/lesson.isolation-untagged`);

   for (const caller of callers) {
      const own = (await itemStateLog(request, caller)).sort();
      expect(own).toEqual(itemsOf(caller).map((path) => `GET ${path}`).sort());
   }
   await Promise.all(pages.map((page) => page.context().close()));
});

test("a browser request that skips the tag is refused and filed as untagged, so a no-request check cannot pass on it", async ({ browser, request, caller }) => {
   const context = await browser.newContext({ baseURL: READER_ORIGIN });
   await tagCaller(context, caller);
   const page = await context.newPage();
   // The bypass: a page route that calls continue() ends the chain before the context's tag is added.
   await page.route(`${ITEM_API_ORIGIN}/**`, (route) => route.continue());
   await page.goto(canonical(KNOWLEDGE));
   const path = `/me/prep/item-state/lesson.isolation-bypass-${Date.now()}`;

   expect(await ask(page, path, fixture.identities.unentitled.token)).toBe(400);
   expect(itemStateCalls(await itemStateLog(request, caller))).toEqual([]);
   expect(await itemStateLog(request, "untagged")).toContain(`GET ${path}`);

   await page.unroute(`${ITEM_API_ORIGIN}/**`);
   await page.route(`${ITEM_API_ORIGIN}/**`, (route) => route.fallback());
   expect(await ask(page, `${path}-tagged`, fixture.identities.unentitled.token)).toBe(200);
   expect(await itemStateLog(request, caller)).toEqual([`GET ${path}-tagged`]);
   await context.close();
});

test("two signed-in accounts keep completion and bookmark state isolated", async ({ browser, request, caller }) => {
   const content = "lesson.catalog-e2e-second";
   const users = {
      first: fixture.identities.isolation_first.user.id,
      second: fixture.identities.isolation_second.user.id,
   };
   const resets = await Promise.all([
      request.delete(`${ITEM_API_ORIGIN}/__item-state?user=${users.first}&content=${content}`),
      request.delete(`${ITEM_API_ORIGIN}/__item-state?user=${users.second}&content=${content}`),
   ]);
   expect(resets.map((response) => response.status()), "fixture-state reset failed").toEqual([200, 200]);

   const complete = (page: Page) => page.getByRole("button", { name: "Mark complete" });
   const bookmark = (page: Page) => page.getByRole("button", { name: "Bookmark" });
   type Opened = { context: BrowserContext; page: Page; finish: () => Promise<void> };
   const open = async (identity: "isolation_first" | "isolation_second", label: string): Promise<Opened> => {
      const context = await browser.newContext({ baseURL: READER_ORIGIN });
      try {
         await context.addCookies([sessionCookie(identity, READER_ORIGIN)]);
         await tagCaller(context, `${caller}.${label}`);
         const page = await context.newPage();
         const instrumented = await instrumentTraffic(page, READER_ORIGIN);
         await page.goto(canonical(content));
         await expect(complete(page)).toHaveAttribute("aria-pressed", "false");
         await expect(bookmark(page)).toHaveAttribute("aria-pressed", "false");
         return { context, page, finish: instrumented.finish };
      } catch (error) {
         await context.close().catch(() => undefined);
         throw error;
      }
   };
   const closeAll = async (opened: Opened[]) => {
      const errors: unknown[] = [];
      await Promise.all(
         opened.map(async ({ context, finish }) => {
            try {
               await finish();
            } catch (error) {
               errors.push(error);
            }
            try {
               await context.close();
            } catch (error) {
               errors.push(error);
            }
         }),
      );
      if (errors.length) throw errors[0];
   };

   // These fixture identities are used by no other spec, so parallel tests cannot reset or write these users' state; this Lesson is not directly referenced by another spec.
   const opened: Opened[] = [];
   try {
      const first = await open("isolation_first", "first");
      opened.push(first);
      const second = await open("isolation_second", "second");
      opened.push(second);

      await complete(first.page).click();
      await bookmark(first.page).click();
      await expect(complete(first.page)).toHaveAttribute("aria-pressed", "true");
      await expect(bookmark(first.page)).toHaveAttribute("aria-pressed", "true");

      await second.page.reload();
      await expect(complete(second.page)).toHaveAttribute("aria-pressed", "false");
      await expect(bookmark(second.page)).toHaveAttribute("aria-pressed", "false");
      await bookmark(second.page).click();
      await expect(complete(second.page)).toHaveAttribute("aria-pressed", "false");
      await expect(bookmark(second.page)).toHaveAttribute("aria-pressed", "true");

      await first.page.reload();
      await expect(complete(first.page)).toHaveAttribute("aria-pressed", "true");
      await expect(bookmark(first.page)).toHaveAttribute("aria-pressed", "true");
      await second.page.reload();
      await expect(complete(second.page)).toHaveAttribute("aria-pressed", "false");
      await expect(bookmark(second.page)).toHaveAttribute("aria-pressed", "true");

      for (const label of ["first", "second"]) {
         const lines = itemStateCalls(await itemStateLog(request, `${caller}.${label}`));
         const writes = lines.filter((line) => line.startsWith("PATCH ") || line.startsWith("POST "));
         expect(writes.some((line) => line.startsWith("PATCH")), `${label} browser made no tagged state write`).toBe(true);
         // A signed-in reader may legitimately read continuity state for another item; the isolation boundary is that no write leaves the item under test.
         expect(writes.every((line) => line.includes(content)), `${label} browser wrote another item: ${lines.join(" | ")}`).toBe(true);
      }
   } finally {
      await closeAll(opened);
   }
});
