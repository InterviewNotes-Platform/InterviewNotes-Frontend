import type { APIRequestContext, Locator, Page } from "@playwright/test";
import {
   PREVIEW_API_ORIGIN,
   PREVIEW_ORIGIN,
   CANARY,
   canonical,
   expect,
   expectNoCanary,
   item,
   test,
   track,
   type FixtureTrack,
} from "./harness";

// P2-T4 Learn: the curriculum-first Track page; `/tracks` is the Track discovery page (P8-NAV-01, P8-T30).
const CURRICULUM = track("p2-t4-curriculum");
const EMPTY_TRACK = track("p2-t4-empty");
const HOME = track("catalog-e2e-home");
const [FOUNDATIONS, DEPTH, NEXT] = CURRICULUM.modules;
const LESSON = item("lesson.p2-t4-foundations");
const PRACTICE = item("problem.p2-t4-practice");
const PREMIUM = item("lesson.p2-t4-premium-depth");
const PREMIUM_FIRST = track("p2-t4-premium-first");

const main = (page: Page) => page.getByRole("main");
const h1 = (page: Page) => main(page).getByRole("heading", { level: 1 });
const outline = (page: Page, t: FixtureTrack) => page.getByRole("navigation", { name: `${t.title} outline` });
// Each Module is a column of the board, a group named by the Module's title (FE-3 §6.2).
const column = (page: Page, t: FixtureTrack, key: string) =>
   outline(page, t).getByRole("group", { name: t.modules.find((m) => m.key === key)!.title });
const rowsOf = (page: Page, t: FixtureTrack, key: string) => column(page, t, key).getByRole("listitem");
const countsOf = (ids: string[]) => {
   const lessons = ids.filter((id) => item(id).type === "lesson").length;
   const problems = ids.length - lessons;
   return [lessons ? plural(lessons, "Lesson") : "", problems ? plural(problems, "Problem") : ""].filter(Boolean).join(" · ");
};
const startLink = (page: Page) => main(page).getByRole("link", { name: "Start the Track", exact: true });
const overflows = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);

/** Tab until `target` has focus, so any focus ring comes from real keyboard modality. */
async function tabTo(page: Page, target: Locator) {
   for (let stop = 0; stop < 40; stop++) {
      await page.keyboard.press("Tab");
      if (await target.evaluate((element) => element === document.activeElement)) return;
   }
   throw new Error("focus never reached the target");
}

const typesIn = (t: FixtureTrack) => t.modules.flatMap((m) => m.items).map((id) => item(id).type);
const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

test.describe("/tracks", () => {
   test("answers 200 itself (no redirect) and lists every published Track, each linking to its page", async ({ page, request }) => {
      const response = await request.get("/tracks", { maxRedirects: 0 });
      expect(response.status()).toBe(200);

      await page.goto("/tracks");
      await expect(page).toHaveURL("/tracks");
      await expect(page.getByRole("heading", { level: 1, name: "Learn in order, one Track at a time." })).toBeVisible();
      await expect(page.getByRole("link", { name: `Open ${CURRICULUM.title}` })).toHaveAttribute("href", canonical(CURRICULUM.id));
      await page.getByRole("link", { name: `Open ${CURRICULUM.title}` }).click();
      await expect(page).toHaveURL(canonical(CURRICULUM.id));
      await expect(page.getByRole("navigation", { name: "Breadcrumb" }).getByRole("link", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
   });
});

test.describe("Track page", () => {
   test("puts the proposition first, then Start, then the board", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
      await expect(h1(page)).toHaveText(CURRICULUM.title);
      await expect(main(page).getByText(CURRICULUM.summary)).toBeVisible();

      const types = typesIn(CURRICULUM);
      const counts = `${plural(CURRICULUM.modules.length, "module")} · ${plural(types.filter((t) => t === "lesson").length, "lesson")} · ${plural(types.filter((t) => t === "problem").length, "practice problem")}`;
      await expect(main(page).getByText(counts, { exact: true })).toBeVisible();

      const y = async (locator: Locator) => (await locator.boundingBox())!.y;
      expect(await y(h1(page))).toBeLessThan(await y(startLink(page)));
      expect(await y(startLink(page))).toBeLessThan(await y(outline(page, CURRICULUM)));
   });

   test("Start points at the first linkable entry in curriculum order and begins the Track", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      const start = startLink(page);
      await expect(start).toHaveAttribute("href", canonical(LESSON.id));
      await expect(start).toHaveAccessibleDescription(LESSON.title);
      await expect(main(page).getByText("Recommended starting point")).toBeVisible();

      await start.click();
      await expect(page).toHaveURL(canonical(LESSON.id));
      await expect(h1(page)).toHaveText(LESSON.title);
      await expect(page.getByRole("navigation", { name: "Breadcrumb" })).toHaveText(`Tracks/${CURRICULUM.title}/${FOUNDATIONS.title}`);
   });

   test("Start on another Track follows that Track's own order", async ({ page }) => {
      await page.goto(canonical(HOME.id));
      await expect(startLink(page)).toHaveAttribute("href", canonical(HOME.modules[0].items[0]));
   });

   test("a Track with nothing published has a calm start state and no invented destination", async ({ page }) => {
      await page.goto(canonical(EMPTY_TRACK.id));
      await expect(h1(page)).toHaveText(EMPTY_TRACK.title);
      await expect(main(page).getByRole("link", { name: "Start" })).toHaveCount(0);
      await expect(main(page).getByText("Nothing is published in this Track yet.")).toBeVisible();
      await expect(main(page).getByText("This Track has no published content yet.")).toHaveCount(0);
      await expect(outline(page, EMPTY_TRACK)).toHaveCount(0);
   });

   test("each Module is a column: its number, title and counts, its steps in order, and its own page", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(outline(page, CURRICULUM).getByRole("heading", { level: 2 })).toHaveText(CURRICULUM.modules.map((m) => m.title));
      for (const [index, module] of CURRICULUM.modules.entries()) {
         const box = column(page, CURRICULUM, module.key);
         await expect(box).toContainText(`Module ${index + 1}`);
         if (module.items.length) await expect(box).toContainText(countsOf(module.items));
         await expect(box.getByRole("link", { name: `Open Module ${index + 1}: ${module.title}` })).toHaveAttribute(
            "href",
            `${canonical(CURRICULUM.id)}/modules/${module.key}`
         );
      }
      await expect(outline(page, CURRICULUM).getByRole("button")).toHaveCount(0);
      await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
   });

   test("steps label a Problem, mark Premium and keep a fixed leading slot, in curriculum order", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      const rows = rowsOf(page, CURRICULUM, FOUNDATIONS.key);
      await expect(rows).toHaveCount(FOUNDATIONS.items.length);
      await expect(rows.nth(0).getByRole("link")).toContainText(LESSON.title);
      await expect(rows.nth(1).getByRole("link")).toContainText(PRACTICE.title);
      await expect(rows.nth(1).getByText("Problem", { exact: true })).toBeVisible();
      await expect(rows.getByText("Premium", { exact: true })).toHaveCount(0);

      const slots = rows.locator('[data-slot="entry-leading"]');
      const widths = await slots.evaluateAll((els) => els.map((el) => Math.round(el.getBoundingClientRect().width)));
      expect(new Set(widths).size, "the leading slot is not a fixed width").toBe(1);
      for (const [position, id] of FOUNDATIONS.items.entries()) {
         await expect(rows.nth(position).getByRole("link")).toHaveAttribute("href", canonical(id));
      }
   });

   test("a later Module's premium step is shown, linkable and marked, without its body", async ({ page, traffic }) => {
      const route = canonical(CURRICULUM.id);
      await page.goto(route);
      const row = rowsOf(page, CURRICULUM, DEPTH.key).getByRole("link");
      await expect(row).toBeVisible();
      await expect(row).toContainText(PREMIUM.title);
      await expect(row.getByText("Premium", { exact: true })).toBeVisible();
      await expect(row).toHaveAttribute("href", canonical(PREMIUM.id));
      await expectNoCanary(page, traffic, route, "signed-out");

      await row.click();
      await expect(page).toHaveURL(canonical(PREMIUM.id));
      await expect(main(page).getByRole("status")).toContainText("Sign in to read this content.");
   });

   test("an empty module is a real section that says so", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      await expect(column(page, CURRICULUM, NEXT.key)).toContainText("No published steps yet");
      await expect(rowsOf(page, CURRICULUM, NEXT.key)).toHaveCount(0);
   });

   test("the board never lists Knowledge", async ({ page }) => {
      for (const t of [HOME, CURRICULUM]) {
         await page.goto(canonical(t.id));
         await expect(main(page).getByText(/knowledge/i)).toHaveCount(0);
      }
   });

   test("every link in the board is a canonical item route or a Module page, and nothing else is a Module URL", async ({ page, request }) => {
      await page.goto(canonical(CURRICULUM.id));
      // The breadcrumb's `/tracks` step (P8-T30) is the one link that is neither.
      await expect(main(page).getByRole("navigation", { name: "Breadcrumb" }).getByRole("link")).toHaveAttribute("href", "/tracks");
      const hrefs = await main(page).locator("a[href]:not(nav[aria-label=Breadcrumb] a)").evaluateAll((links) => links.map((link) => link.getAttribute("href") ?? ""));
      expect(hrefs.length).toBeGreaterThan(0);
      for (const href of hrefs) expect(href).toMatch(/^(\/(lessons|problems)\/[a-z0-9]+(-[a-z0-9]+)*|\/tracks\/[a-z0-9-]+\/modules\/[a-z0-9-]+)$/);

      const paths = [`${canonical(CURRICULUM.id)}/${FOUNDATIONS.key}`, `/modules/${FOUNDATIONS.key}`, `/tracks/${FOUNDATIONS.key}`, `${canonical(CURRICULUM.id)}/modules/no-such-module`];
      for (const path of paths) expect((await request.get(path)).status(), path).toBe(404);
   });

   test.describe("request discipline", () => {
      // A preview never caches, so every render reaches the API double and its log shows exactly what was read.
      test.use({ baseURL: PREVIEW_ORIGIN });
      // Other specs share this API double, so only requests naming this task's own records can be attributed. One
      // is not the Track's: the preview Lesson specs show this Problem in Practice and read its relations (P3-T6).
      const LESSON_PRACTICE_READ = `/catalog/items/problem/${PRACTICE.slug}/related`;
      const reads = async (request: APIRequestContext, since: number) =>
         ((await (await request.get(`${PREVIEW_API_ORIGIN}/__catalog-log`)).json()) as { path: string; query: string }[])
            .slice(since)
            .map(({ path, query }) => (query ? `${path}?${query}` : path))
            .filter((path) => path.includes("p2-t4-") && path !== LESSON_PRACTICE_READ);
      // The board needs the outline alone: no Lesson list, and no item, meta or Git read.
      const TRACK_READS = [`/catalog/tracks/${CURRICULUM.slug}`];
      const logged = async (request: APIRequestContext) =>
         ((await (await request.get(`${PREVIEW_API_ORIGIN}/__catalog-log`)).json()) as unknown[]).length;

      test("rendering the Track reads its outline alone: no entry is fetched for it", async ({ request }) => {
         const since = await logged(request);
         expect((await request.get(canonical(CURRICULUM.id))).status()).toBe(200);
         expect(await reads(request, since)).toEqual(TRACK_READS);
      });

      test("in a browser too: hovering and focusing steps reads nothing more", async ({ page, request }) => {
         const since = await logged(request);
         await page.goto(canonical(CURRICULUM.id));
         await expect(h1(page)).toHaveText(CURRICULUM.title);
         for (const row of await outline(page, CURRICULUM).getByRole("link").all()) await row.hover();
         await startLink(page).hover();
         await page.waitForTimeout(1000); // prefetches, if any, are scheduled once links are in view or hovered

         expect(await reads(request, since), "the Track page read more than its outline").toEqual(TRACK_READS);

         // Only following a link reads the next page.
         await outline(page, CURRICULUM).getByRole("link", { name: new RegExp(LESSON.title) }).click();
         await expect(h1(page)).toHaveText(LESSON.title);
         expect((await reads(request, since)).some((path) => path.startsWith(`/catalog/items/lesson/${LESSON.slug}`))).toBe(true);
      });
   });

   test.describe("prefetch", () => {
      // Tall enough that every link is in view at once, so any prefetch would be scheduled together.
      test.use({ viewport: { width: 1280, height: 2400 } });

      test("no step or Module page is prefetched, free or premium; only a click requests it", async ({ page, traffic }) => {
         const paths = () => traffic.requests.map((url) => new URL(url).pathname);
         await page.goto(canonical(CURRICULUM.id));
         const entries = [LESSON, PRACTICE, PREMIUM].map((entry) => canonical(entry.id));
         await expect(outline(page, CURRICULUM).getByRole("listitem")).toHaveCount(entries.length);
         await page.waitForTimeout(1000);
         const modules = CURRICULUM.modules.map((m) => `${canonical(CURRICULUM.id)}/modules/${m.key}`);
         for (const path of [...entries, ...modules]) expect(paths(), `${path} was prefetched`).not.toContain(path);

         await outline(page, CURRICULUM).getByRole("link", { name: new RegExp(PREMIUM.title) }).click();
         await expect(page).toHaveURL(canonical(PREMIUM.id));
      });
   });
});

// "Linkable" is a route question. The outline is public and has no viewer: Start follows curriculum order, and
// the item page, not the Track page, decides what each reader may see.
test.describe("Start into a premium first entry", () => {
   const route = canonical(PREMIUM_FIRST.id);
   const target = canonical(PREMIUM.id);
   const identities = [
      { identity: "signed-out", notice: "Sign in to read this content." },
      { identity: "unentitled", notice: "Paid access is not available yet." },
   ] as const;

   for (const { identity, notice } of identities) {
      test.describe(identity, () => {
         test.use({ identity });

         test("Start still points at the premium Lesson, marked Premium, and the item page withholds the body", async ({ page, traffic }) => {
            await page.goto(route);
            const start = startLink(page);
            await expect(start).toHaveAttribute("href", target);
            await expect(start).toHaveAccessibleDescription(new RegExp(`Premium.*${PREMIUM.title}`));
            await expectNoCanary(page, traffic, route, identity);

            await start.click();
            await expect(page).toHaveURL(target);
            await expect(main(page).getByRole("status")).toContainText(notice);
            await expectNoCanary(page, traffic, target, identity);
         });
      });
   }

   test.describe("entitled", () => {
      test.use({ identity: "entitled" });

      test("the same Start releases the body, because the item page decides, not the Track page", async ({ page }) => {
         await page.goto(route);
         await expect(startLink(page)).toHaveAttribute("href", target);
         await startLink(page).click();
         await expect(page).toHaveURL(target);
         await expect(main(page).getByText(CANARY)).toBeVisible();
      });
   });

   test("every viewer is served the same Track page: the outline carries no per-reader state", async ({ request }) => {
      const html = await (await request.get(route)).text();
      expect(html).toContain(`href="${target}"`);
      expect(html).not.toContain(CANARY);
   });

   test("the premium entry keeps its place in order: premium first, free second, both linkable", async ({ page }) => {
      await page.goto(route);
      const rows = rowsOf(page, PREMIUM_FIRST, "opening");
      await expect(rows.getByRole("link")).toHaveCount(2);
      await expect(rows.nth(0).getByRole("link")).toHaveAttribute("href", target);
      await expect(rows.nth(0)).toContainText("Premium");
      await expect(rows.nth(1).getByRole("link")).toHaveAttribute("href", canonical(LESSON.id));
      await expect(rows.nth(1)).not.toContainText("Premium");
   });
});

test.describe("the board by keyboard", () => {
   test("Tab walks each Module's steps and then its page link, in order, with visible focus", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      const nav = outline(page, CURRICULUM);
      const first = nav.getByRole("link", { name: new RegExp(LESSON.title) });
      await tabTo(page, first);
      await expect(first).toHaveCSS("outline-style", "solid");
      await expect(first).toHaveCSS("outline-width", "2px");
      for (const next of [
         nav.getByRole("link", { name: new RegExp(PRACTICE.title) }),
         nav.getByRole("link", { name: `Open Module 1: ${FOUNDATIONS.title}` }),
         nav.getByRole("link", { name: new RegExp(PREMIUM.title) }),
         nav.getByRole("link", { name: `Open Module 2: ${DEPTH.title}` }),
         nav.getByRole("link", { name: `Open Module 3: ${NEXT.title}` }),
      ]) {
         await page.keyboard.press("Tab");
         await expect(next).toBeFocused();
      }
   });

   test("Start is reachable by keyboard, shows focus and activates with Enter", async ({ page }) => {
      await page.goto(canonical(CURRICULUM.id));
      const start = startLink(page);
      await tabTo(page, start);
      await expect(start).toHaveCSS("outline-style", "solid");
      await page.keyboard.press("Enter");
      await expect(page).toHaveURL(canonical(LESSON.id));
   });
});

test.describe("Track page responsive", () => {
   const viewports = [
      { width: 1440, height: 900 },
      { width: 1024, height: 768 },
      { width: 768, height: 1024 },
      { width: 390, height: 844 },
   ];
   for (const { width, height } of viewports) {
      test(`has no horizontal overflow at ${width}x${height}`, async ({ page }) => {
         await page.setViewportSize({ width, height });
         for (const t of [CURRICULUM, HOME, EMPTY_TRACK]) {
            await page.goto(canonical(t.id));
            await expect(h1(page)).toBeVisible();
            expect(await overflows(page), `${t.slug} overflows at ${width}px`).toBe(false);
         }
      });
   }

   test("keeps the Start card inside the page at 320px", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 568 });
      await page.goto(canonical(CURRICULUM.id));
      const box = (await startLink(page).boundingBox())!;
      expect(box.x + box.width).toBeLessThanOrEqual(320);
      expect(box.height).toBeGreaterThanOrEqual(44);
      expect(await overflows(page)).toBe(false);
   });

   test.describe("on a phone", () => {
      test.use({ viewport: { width: 390, height: 844 } });

      test("keeps Start in the first screen, opens only the first Module as rings, with 44px rows", async ({ page }) => {
         await page.goto(canonical(CURRICULUM.id));
         await expect(startLink(page)).toBeInViewport();
         await expect(column(page, CURRICULUM, FOUNDATIONS.key).locator('[data-slot="module-ring"]')).toBeVisible();
         await expect(rowsOf(page, CURRICULUM, FOUNDATIONS.key).first()).toBeVisible();
         await expect(rowsOf(page, CURRICULUM, DEPTH.key)).toHaveCount(0);
         for (const row of await rowsOf(page, CURRICULUM, FOUNDATIONS.key).getByRole("link").all()) {
            expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
         }
         // A closed Module's whole row opens its page.
         const depth = column(page, CURRICULUM, DEPTH.key);
         const box = (await depth.boundingBox())!;
         expect(box.height).toBeGreaterThanOrEqual(44);
         await depth.click({ position: { x: 20, y: 20 } });
         await expect(page).toHaveURL(`${canonical(CURRICULUM.id)}/modules/${DEPTH.key}`);
      });
   });
});

test.describe("Learn flow", () => {
   test("the homepage Tracks to a Track, a module, a Lesson, and back to open a Problem", async ({ page }) => {
      await page.goto("/#tracks");
      await page.locator("#tracks").getByRole("link", { name: new RegExp(CURRICULUM.title) }).first().click();
      await expect(page).toHaveURL(canonical(CURRICULUM.id));

      await column(page, CURRICULUM, FOUNDATIONS.key).getByRole("link", { name: new RegExp(LESSON.title) }).click();
      await expect(page).toHaveURL(canonical(LESSON.id));
      await expect(h1(page)).toHaveText(LESSON.title);

      const breadcrumb = page.getByRole("navigation", { name: "Breadcrumb" });
      await expect(breadcrumb).toHaveText(`Tracks/${CURRICULUM.title}/${FOUNDATIONS.title}`);
      await breadcrumb.getByRole("link", { name: CURRICULUM.title }).click();
      await expect(page).toHaveURL(canonical(CURRICULUM.id));

      await column(page, CURRICULUM, FOUNDATIONS.key).getByRole("link", { name: new RegExp(PRACTICE.title) }).click();
      await expect(page).toHaveURL(canonical(PRACTICE.id));
      await expect(h1(page)).toHaveText(PRACTICE.title);
      // A Problem with no spine reads behind one closed reveal (P4 S-SPN-13).
      await main(page).locator("summary", { hasText: "Show more material" }).click();
      await expect(main(page).getByText("Curriculum practice prompt marker.")).toBeVisible();
   });
});

test.describe("Learn smoke", () => {
   test("neighbouring routes still render", async ({ page }) => {
      for (const route of [canonical(LESSON.id), canonical(PRACTICE.id), canonical("knowledge.catalog-e2e-sections")]) {
         expect((await page.goto(route))?.status(), route).toBe(200);
         await expect(page.getByRole("heading").first()).toBeVisible();
      }
      expect((await page.goto("/login"))?.status()).toBe(200);
      await expect(page.getByRole("button", { name: "Continue with Google" })).toBeVisible();
   });
});
