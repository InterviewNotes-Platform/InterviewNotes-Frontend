import { mkdir, rm, stat } from "node:fs/promises";
import AxeBuilder from "@axe-core/playwright";
import type { APIRequestContext, Locator, Page } from "@playwright/test";
import { STAGE } from "../../src/app/home-copy";
import { trackIdentity } from "../../src/lib/catalog/trackFamily";
import fixture from "./catalog/fixture.json";
import { COLD_API_ORIGIN, COLD_ORIGIN, EMPTY_ORIGIN, expect, ISOLATED_API_ORIGIN, ISOLATED_ORIGIN, PREVIEW_ORIGIN, REJECTED_ORIGIN, test } from "./catalog/harness";

// Homepage: Tracks lead and are the published catalog Tracks; Knowledge supports them. Look and feel is validated by hand.
const byId = (a: { id: string }, b: { id: string }) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
/** What the fake API's `GET /catalog/tracks` returns for the default deployment: every fixture Track, by id. */
const CATALOG_TRACKS = [...fixture.tracks].sort(byId);
const FREE_CHAPTER_PATH = "/catalog/items/lesson/anatomy-of-a-model-request/meta";
const FREE_CHAPTER_HREF = "/lessons/anatomy-of-a-model-request";
const READ_FREE_CHAPTER = "Read a free chapter";
/** The scan reads every public item page of 100 until the cursor runs out (the same first page feeds the role strip). */
const ROLE_ITEMS_READ = "/catalog/items?limit=100";
/** The counts the scan derives from the published fixture catalog, per item type. */
const TYPE_COUNTS = fixture.items.reduce<Record<string, number>>((acc, item: { type: string }) => {
   acc[item.type] = (acc[item.type] ?? 0) + 1;
   return acc;
}, {});
/** Stat figures in band order: problems, lessons, knowledge topics. */
const STAT_VALUES = [TYPE_COUNTS.problem, TYPE_COUNTS.lesson, TYPE_COUNTS.knowledge].map(String);
/** The scan's continuation read past the first page of 100 (fixture 128 items). */
const SCAN_PAGES = Math.ceil(fixture.items.length / 100);

// Technologies & Research stays unlinked while the group has no published entries (SEO audit 2026-12-25); restore it here when it does.
const KNOWLEDGE_HREFS = ["/knowledge?group=core-concepts", "/knowledge?group=patterns", "/knowledge?group=quick-references", "/knowledge"];

const hero = (page: Page) => page.getByRole("region", { name: /Crack Your Next/ });
const tracks = (page: Page) => page.getByRole("region", { name: "Choose Your Track" });
const trackCards = (page: Page) => tracks(page).getByRole("list").last().getByRole("link");
const pricing = (page: Page) => page.locator("#pricing");
const plans = (page: Page) => pricing(page).getByRole("list", { name: "Pricing plans" }).getByRole("listitem");

test("is rendered for each request, so a build cannot freeze the catalog's state into it", async ({ request }) => {
   const response = await request.get("/");
   expect(response.status()).toBe(200);
   expect(response.headers()["cache-control"]).toMatch(/no-store|no-cache|private/);
});

test.describe("catalog reads", () => {
   // The private deployment's API double receives nothing from any other test, so its log is this describe's alone.
   test.use({ baseURL: ISOLATED_ORIGIN });

   const catalogLog = async (request: APIRequestContext): Promise<{ path: string; query: string; presented: string | null }[]> =>
      (await request.get(`${ISOLATED_API_ORIGIN}/__catalog-log`)).json();

   // Repeated copies of this test can run in different workers even within one file; the shared log needs a cross-worker mutex.
   const lockPath = `${process.env.TMPDIR ?? "/tmp"}/interviewnotes-home-catalog-log.lock`;
   const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
   const acquireLogLock = async (): Promise<() => Promise<void>> => {
      for (;;) {
         try {
            await mkdir(lockPath);
            return () => rm(lockPath, { force: true, recursive: true });
         } catch (error) {
            if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
            if (Date.now() - (await stat(lockPath)).mtimeMs > 30_000) await rm(lockPath, { force: true, recursive: true });
            else await pause(50);
         }
      }
   };

   test("loading / reads at most the Track list, the free Lesson's metadata and one public item page for the role strip, all on the server and none from the browser; the hero stage reads nothing (P6-D-50, S6-HOME-2 amendment)", async ({ page, request }) => {
      const release = await acquireLogLock();
      try {
         const before = await catalogLog(request);
         const browserRequests: string[] = [];
         page.on("request", (r) => {
            if (/^\/(catalog|tracks|lessons|problems|knowledge)\//.test(new URL(r.url()).pathname)) browserRequests.push(r.url());
         });

         await page.goto("/");
         await expect(trackCards(page).first()).toBeVisible();
         await page.waitForLoadState("networkidle");

         const log = await catalogLog(request);
         const added = log.slice(before.length);
         expect(added.length, "the homepage read more endpoints than the Track list, the free Lesson and the item scan").toBeLessThanOrEqual(2 + SCAN_PAGES);
         const read = (entry: { path: string; query: string }) => `${entry.path}?${entry.query}`;
         const allowed = ["/catalog/tracks?", `${FREE_CHAPTER_PATH}?`];
         const isScanPage = (r: string) => r.startsWith(`${ROLE_ITEMS_READ}&`) || r === ROLE_ITEMS_READ;
         expect(added.map(read).filter((r) => !allowed.includes(r) && !isScanPage(r))).toEqual([]);
         for (const entry of added) expect(entry.presented).toBeNull();
         // Whether the data cache was warm decides how many of these this load made; together they are the only ones ever.
         for (const r of new Set(log.map(read))) expect(allowed.includes(r) || isScanPage(r), `unexpected catalog read ${r}`).toBe(true);
         expect(browserRequests, "the browser requested catalog data or prefetched a catalog route").toEqual([]);
      } finally {
         await release();
      }
   });

   test("offers the free chapter, opening its Lesson, when the API confirms the Lesson is free", async ({ page }) => {
      await page.goto("/");
      await expect(hero(page).getByRole("link", { name: READ_FREE_CHAPTER })).toHaveAttribute("href", FREE_CHAPTER_HREF);
      await expect(hero(page).getByRole("link")).toHaveText(["Browse Tracks", READ_FREE_CHAPTER]);
   });

   test("keyboard moves from Browse Tracks to Read a free chapter, with a solid 2px focus ring, past the animation pause control, then to the first Track card", async ({ page }) => {
      await page.goto("/");
      await page.keyboard.press("Tab"); // skip link
      await page.keyboard.press("Enter");
      await expect(page.locator("#main-content")).toBeFocused();

      await page.keyboard.press("Tab");
      await expect(hero(page).getByRole("link", { name: "Browse Tracks" })).toBeFocused();

      const freeChapter = hero(page).getByRole("link", { name: READ_FREE_CHAPTER });
      await page.keyboard.press("Tab");
      await expect(freeChapter).toBeFocused();
      await expect(freeChapter).toHaveCSS("outline-style", "solid");
      await expect(freeChapter).toHaveCSS("outline-width", "2px");

      await page.keyboard.press("Tab");
      await expect(hero(page).getByRole("button", { name: "Pause animation" })).toBeFocused();

      await page.keyboard.press("Tab");
      await expect(trackCards(page).first()).toBeFocused();
   });
});

test("offers no free chapter when the API does not know the Lesson", async ({ page }) => {
   await page.goto("/");
   await expect(hero(page).getByRole("link")).toHaveText(["Browse Tracks"]);
   await expect(page.getByText(READ_FREE_CHAPTER)).toHaveCount(0);
});

test("offers one h1, a card for every published Track in the API's order, and Knowledge as a link to its explorer", async ({ page }) => {
   await page.goto("/");
   await expect(page.getByRole("heading", { level: 1 })).toHaveCount(1);
   await expect(trackCards(page)).toHaveCount(CATALOG_TRACKS.length);
   for (const [index, catalogTrack] of CATALOG_TRACKS.entries()) {
      const card = trackCards(page).nth(index);
      await expect(card).toHaveAttribute("href", `/tracks/${catalogTrack.slug}`);
      await expect(card.getByRole("heading", { level: 3 })).toHaveText(catalogTrack.title);
      await expect(card).toContainText(catalogTrack.summary);
      await expect(card).toContainText("Explore");
   }
   const knowledgeLinks = page.locator("#knowledge").getByRole("link");
   await expect(knowledgeLinks).toHaveCount(4);
   expect(await knowledgeLinks.evaluateAll((links) => links.map((l) => l.getAttribute("href")))).toEqual(KNOWLEDGE_HREFS);
   // Scoped to main: the navigation chrome carries Practice on every page since spec §5.4 restored it
   // (owner direction 2026-12-25); the pin's meaning is that the homepage's own sections still present no
   // practice product, unchanged from §5.3.
   const hrefs = await page.getByRole("main").locator("a").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
   expect(hrefs.filter((href) => href?.startsWith("/practice") || href?.startsWith("/problems"))).toEqual([]);
});

test("shows no count, duration or badge on a Track card, and no card the catalog did not list", async ({ page }) => {
   await page.goto("/");
   await expect(tracks(page).getByText(/\b\d+\s*(chapters?|lessons?|modules?|problems?|hours?|h)\b/i)).toHaveCount(0);
   // A card holds its family's short label if it has one, its title, its summary and the Explore cue: no badge, count or access claim.
   for (const [index, catalogTrack] of CATALOG_TRACKS.entries()) {
      const label = trackIdentity(catalogTrack.slug).shortLabel ?? "";
      await expect(trackCards(page).nth(index)).toHaveText(`${label}${catalogTrack.title}${catalogTrack.summary}Explore`);
   }
   await expect(tracks(page).getByText("Gen AI Native Design")).toHaveCount(0); // a retired static card
   await expect(tracks(page).getByRole("link", { name: /explore tracks/i })).toHaveCount(0);
});

test("keyboard reaches the hero action, the animation pause control, then the Track cards in order, each with a solid 2px focus ring", async ({ page }) => {
   await page.goto("/");
   await page.keyboard.press("Tab"); // skip link
   await page.keyboard.press("Enter");
   await expect(page.locator("#main-content")).toBeFocused();

   await page.keyboard.press("Tab");
   await expect(hero(page).getByRole("link", { name: "Browse Tracks" })).toBeFocused();

   await page.keyboard.press("Tab");
   await expect(hero(page).getByRole("button", { name: "Pause animation" })).toBeFocused();

   for (const index of CATALOG_TRACKS.keys()) {
      await page.keyboard.press("Tab");
      await expect(trackCards(page).nth(index)).toBeFocused();
      await expect(trackCards(page).nth(index)).toHaveCSS("outline-style", "solid");
      await expect(trackCards(page).nth(index)).toHaveCSS("outline-width", "2px");
   }
});

test("a visitor reaches real content: a Track card opens its Track page", async ({ page }) => {
   await page.goto("/");
   await trackCards(page).filter({ hasText: "E2E Home Track" }).click();
   await expect(page).toHaveURL("/tracks/catalog-e2e-home");
   await expect(page.getByRole("heading", { level: 1 })).toContainText("E2E Home Track");
});

test.describe("Browse Tracks", () => {
   test("in the hero and at the end of the page opens the /tracks page", async ({ page }) => {
      await page.goto("/");
      await hero(page).getByRole("link", { name: "Browse Tracks" }).click();
      await expect(page).toHaveURL(/\/tracks$/);

      await page.goto("/");
      await page.getByRole("region", { name: "Pick a Track and start reading" }).getByRole("link", { name: "Browse Tracks" }).click();
      await expect(page).toHaveURL(/\/tracks$/);
   });

   test("the header's Learn link opens the /tracks page, and the switch carries Knowledge one step away", async ({ page }) => {
      await page.goto("/knowledge");
      await page.getByRole("banner").getByRole("navigation", { name: "Primary" }).getByRole("link", { name: "Learn" }).click();
      await expect(page).toHaveURL(/\/tracks$/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
      await page.getByRole("main").getByRole("navigation", { name: "Learn" }).getByRole("link", { name: "Knowledge" }).click();
      await expect(page).toHaveURL(/\/knowledge$/);
      await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
   });

   test("no link in the page's main content still sends Track discovery to /learn", async ({ page }) => {
      await page.goto("/");
      const hrefs = await page.getByRole("main").locator("a").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
      expect(hrefs.filter((href) => href?.startsWith("/learn"))).toEqual([]);
   });
});

test.describe("when the catalog has published nothing", () => {
   test.use({ baseURL: EMPTY_ORIGIN });

   test("says so, with no card and no free chapter", async ({ page }) => {
      await page.goto("/");
      await expect(tracks(page).getByText("No Tracks are published yet.")).toBeVisible();
      await expect(tracks(page).getByRole("heading", { level: 3 })).toHaveCount(0);
      await expect(tracks(page).getByRole("link")).toHaveCount(0);
      await expect(hero(page).getByRole("link")).toHaveText(["Browse Tracks"]);
      await expect(page.locator("#knowledge")).toBeVisible();
   });
});

test.describe("when the catalog cannot be read", () => {
   test.use({ baseURL: REJECTED_ORIGIN });

   test("says the Tracks could not be loaded and offers Knowledge, with no card and no invented fallback", async ({ page }) => {
      const response = await page.goto("/");
      expect(response?.status()).toBe(200);
      await expect(tracks(page).getByText("Tracks could not be loaded right now.")).toBeVisible();
      await expect(tracks(page).getByRole("heading", { level: 3 })).toHaveCount(0);
      await expect(tracks(page).getByRole("link")).toHaveText(["Browse Knowledge"]);
      await expect(tracks(page).getByRole("link")).toHaveAttribute("href", "/knowledge");
      await expect(tracks(page).getByText("No Tracks are published yet.")).toHaveCount(0);
      await expect(hero(page).getByRole("link")).toHaveText(["Browse Tracks"]);
   });
});

test.describe("on a preview deployment", () => {
   test.use({ baseURL: PREVIEW_ORIGIN });

   test("shows the preview's Tracks, offers no free chapter for a Lesson that is not free, and is marked and kept out of search", async ({ page }) => {
      await page.goto("/");
      await expect(trackCards(page)).toHaveCount(CATALOG_TRACKS.length);
      await expect(hero(page).getByRole("link")).toHaveText(["Browse Tracks"]);
      await expect(page.getByRole("complementary", { name: "Preview" })).toBeVisible();
      await expect(page.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
   });
});

test("shows the three prices with no Planned label, says nothing is for sale, and has no purchase control", async ({ page }) => {
   await page.goto("/");
   await expect(plans(page)).toHaveText(["Annual$50/year", "3-year$100/3 years", "Lifetime$150/lifetime"]);
   await expect(pricing(page).getByText("Planned", { exact: true })).toHaveCount(0);
   await expect(pricing(page).getByText("Paid access is not currently available, and nothing is for sale.")).toBeVisible();
   await expect(pricing(page).locator("button, form, input")).toHaveCount(0);
   await expect(pricing(page).getByRole("link")).toHaveCount(1); // Start Learning only
});

test("puts the Tracks right after the hero, ahead of the library statistics", async ({ page }) => {
   await page.goto("/");
   const top = (locator: Locator) => locator.evaluate((el) => el.getBoundingClientRect().top + window.scrollY);
   const [heroTop, tracksTop, statsTop, knowledgeTop] = [
      await top(hero(page)),
      await top(tracks(page)),
      await top(page.getByText("Counts of the published library; not learner or outcome statistics.")),
      await top(page.locator("#knowledge")),
   ];
   expect(heroTop).toBeLessThan(tracksTop);
   expect(tracksTop).toBeLessThan(statsTop);
   expect(statsTop).toBeLessThan(knowledgeTop);
   await expect(trackCards(page).first()).toBeVisible();
   await expect(page.locator("ul:has(.home-count)").getByText(STAT_VALUES[0], { exact: true })).toBeVisible();
});

test("shows the practice-off library-fact cards, each marked a product fact", async ({ page }) => {
   await page.goto("/");
   const section = page.getByRole("region", { name: "What the Library Contains" });
   await expect(section.getByText("not customer endorsements or outcome claims", { exact: false })).toBeVisible();
   await expect(section.getByRole("list", { name: "Library facts, first row" }).getByRole("figure")).toHaveCount(2);
   await expect(section.getByRole("list", { name: "Library facts, second row" }).getByRole("figure")).toHaveCount(2);
   await expect(section.getByRole("figure").filter({ hasText: "Problems" }).first()).toContainText("Interview problems include visible requirements");
   await expect(section.getByRole("figure").filter({ hasText: "Problems" }).first()).toContainText(String(TYPE_COUNTS.problem));
   // No card and no number exists for what the public catalog does not count: decks, questions, artifacts.
   await expect(section.getByText(/flashcards|quiz questions|interactive artifacts/i)).toHaveCount(0);
   await expect(section.getByText(/\d+ decks|\d+ final questions|\d+ section checks|\d+ architecture flows|\d+ concept flows/)).toHaveCount(0);
   await expect(section.getByRole("figure").filter({ hasText: "Practice includes a diagram workspace" })).toHaveCount(0);
   for (const figure of await section.getByRole("figure").all()) await expect(figure).toContainText("Product fact");
   for (const unsupported of ["Priya S.", "Marcus T.", "Emily C.", "Google", "Meta", "Amazon", "Netflix"]) await expect(section.getByText(unsupported, { exact: false })).toHaveCount(0);
});

test("every link on the page has a real destination, with no placeholder", async ({ page }) => {
   await page.goto("/");
   const hrefs = await page.locator("a").evaluateAll((links) => links.map((l) => l.getAttribute("href")));
   expect(hrefs.length).toBeGreaterThan(0);
   expect(hrefs.filter((href) => !href || href === "#")).toEqual([]);
});

test.describe("FAQ without JavaScript", () => {
   test.use({ javaScriptEnabled: false });

   test("opens and shows each answer from its summary", async ({ page }) => {
      await page.goto("/");
      const faq = page.locator("#faq");
      await expect(faq.locator("details")).toHaveCount(5);
      const answer = faq.locator("details").first().locator("p");
      await expect(answer).toBeHidden();
      await faq.locator("summary").first().click();
      await expect(answer).toBeVisible();
      // The answer is built from the catalog, so it names every Track the page lists.
      for (const catalogTrack of CATALOG_TRACKS) await expect(answer).toContainText(catalogTrack.title);
   });
});

test("the FAQ opens from the keyboard and exposes its state", async ({ page }) => {
   await page.goto("/");
   const summary = page.locator("#faq summary").nth(2);
   await summary.focus();
   await page.keyboard.press("Enter");
   await expect(page.locator("#faq details").nth(2)).toHaveJSProperty("open", true);
   await page.keyboard.press("Space");
   await expect(page.locator("#faq details").nth(2)).toHaveJSProperty("open", false);
   await expect(page.locator("#faq").getByRole("heading", { level: 3 })).toHaveCount(5);
});

test.describe("at 390px", () => {
   test.use({ viewport: { width: 390, height: 844 } });

   test("the testimonial pause button and every FAQ summary are at least 44px high", async ({ page }) => {
      await page.goto("/");
      const heights = async (selector: string) => page.locator(selector).evaluateAll((els) => els.map((el) => el.getBoundingClientRect().height));
      expect(Math.min(...(await heights('button:has-text("Pause library facts")')))).toBeGreaterThanOrEqual(44);
      expect(Math.min(...(await heights("#faq summary")))).toBeGreaterThanOrEqual(44);
   });
});

test("the library-fact rows drift, and the pause button stops them", async ({ page }) => {
   await page.goto("/");
   const row = page.locator(".testimonial-scroll-left");
   await expect(row).toHaveCSS("animation-play-state", "running");
   await page.getByRole("button", { name: "Pause library facts" }).click();
   await expect(row).toHaveCSS("animation-play-state", "paused");
   await page.getByRole("button", { name: "Play library facts" }).click();
   await expect(row).toHaveCSS("animation-play-state", "running");
});

// The drift loop translates each row by half its width, so the window is covered through the whole cycle exactly when the
// half is at least as wide as the window; the repetitions exist so even a two-card row never opens blank space.
for (const width of [1440, 1920] as const) {
   test.describe(`library rows at ${width}px`, () => {
      test.use({ viewport: { width, height: 900 } });

      test("each loop's half is wider than the window and both halves repeat the same cards", async ({ page }) => {
         await page.goto("/");
         for (const label of ["Library facts, first row", "Library facts, second row"]) {
            const row = page.getByRole("list", { name: label });
            const geometry = await row.evaluate((el) => {
               const items = Array.from(el.children) as HTMLElement[];
               const half = items.length / 2;
               const figures = (li: HTMLElement) => li.querySelector("figure")?.outerHTML ?? "";
               return {
                  trackWidth: el.scrollWidth,
                  count: items.length,
                  halvesMatch: JSON.stringify(items.slice(0, half).map(figures)) === JSON.stringify(items.slice(half).map(figures)),
               };
            });
            expect(geometry.count % 2, "the track is two halves").toBe(0);
            expect(geometry.halvesMatch, "the two halves repeat the same cards in the same order").toBe(true);
            expect(geometry.trackWidth / 2, `the loop half covers a ${width}px window through the cycle`).toBeGreaterThanOrEqual(width);
         }
      });
   });
}

const TOPICS = ["ML and AI engineering", "ML platform design", "LLM platform design", "GenAI native design", "ML system design"];
const topicStep = 2400;

test("the hero's headline loops through every phrase, in order, for more than two rotations, animates the stage and logs no console error", async ({ page }) => {
   test.setTimeout(60_000);
   const errors: string[] = [];
   page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
   page.on("pageerror", (error) => errors.push(error.message));
   const clockStart = Date.UTC(2024, 0, 1);
   await page.clock.install({ time: clockStart });
   await page.clock.pauseAt(clockStart + 1);
   await page.goto("/");
   const h1 = hero(page).getByRole("heading", { level: 1 });
   await expect(h1).toHaveAccessibleName("Crack Your Next ML and AI engineering Interview");
   const visibleTopic = () => h1.locator("[aria-hidden='true'] > span").evaluateAll((spans) => spans.filter((s) => getComputedStyle(s).opacity === "1").map((s) => s.textContent));
   await expect.poll(visibleTopic).toEqual([TOPICS[0]]);
   // Hydration normally finishes well inside one topic step. Fake time is paused, so these small pumps can run React's
   // timer/rAF work without letting the headline rotate before the measured sequence begins. The pointer parallax custom
   // property is a harmless hydration signal: HeroMotion's passive effects are registered once it appears.
   const motion = page.locator("[data-hero-grid]").locator("xpath=..");
   for (let pump = 0; pump < 40; pump++) {
      await page.mouse.move(100 + pump, 120);
      await page.clock.runFor(25);
      await page.waitForTimeout(10);
      if (await motion.evaluate((el) => el.style.getPropertyValue("--mx") !== "")) break;
   }
   expect(await motion.evaluate((el) => el.style.getPropertyValue("--mx") !== ""), "hero hydration installs its pointer effects").toBe(true);
   const seen: string[] = [];
   for (let step = 1; step <= TOPICS.length * 2 + 1; step++) {
      const next = TOPICS[step % TOPICS.length];
      await page.clock.runFor(topicStep + 1);
      await expect.poll(visibleTopic, { timeout: 1000 }).toEqual([next]);
      seen.push(next);
   }
   expect(seen.slice(TOPICS.length - 1, TOPICS.length + 1), "wraps from the last phrase back to the first").toEqual([TOPICS[0], TOPICS[1]]);
   await expect(h1).toHaveAccessibleName("Crack Your Next ML and AI engineering Interview");
   await expect(page.locator("[data-hero-stage] .home-rise")).toHaveCSS("animation-name", "home-rise");
   await expect(page.locator("[data-hero-stage] .home-node").first()).toBeVisible();
   expect(errors).toEqual([]);
});

test("the headline does not move the layout while it rotates", async ({ page }) => {
   await page.goto("/");
   const h1 = hero(page).getByRole("heading", { level: 1 });
   const box = () => h1.evaluate((el) => ({ w: el.getBoundingClientRect().width, h: el.getBoundingClientRect().height }));
   const first = await box();
   const visibleTopic = () => h1.locator("[aria-hidden='true'] > span").evaluateAll((spans) => spans.filter((s) => getComputedStyle(s).opacity === "1").map((s) => s.textContent));
   for (const topic of TOPICS.slice(1)) {
      await expect.poll(visibleTopic, { timeout: topicStep * 2 }).toEqual([topic]);
      expect(await box()).toEqual(first);
   }
});

test("the hero's pause control freezes the headline, the ambient loops and the packet together, and play resumes them", async ({ page }) => {
   await page.goto("/");
   const h1 = hero(page).getByRole("heading", { level: 1 });
   const visibleTopic = () => h1.locator("[aria-hidden='true'] > span").evaluateAll((spans) => spans.filter((s) => getComputedStyle(s).opacity === "1").map((s) => s.textContent));
   const floating = page.locator("[data-hero-stage] .home-pop-in").first();
   await expect(floating).toHaveCSS("animation-play-state", /^running(, running)?$/);
   await expect.poll(visibleTopic).toEqual([TOPICS[1]]); // the headline has moved on, so the page has hydrated and the click below reaches a live button
   const pause = page.getByRole("button", { name: "Pause animation" });
   await expect(pause).toHaveAccessibleDescription(/rotating headline/i);
   await pause.click();
   await expect(floating).toHaveCSS("animation-play-state", /^paused(, paused)?$/);
   const frozen = await visibleTopic();
   await page.waitForTimeout(topicStep * 2 + 400);
   expect(await visibleTopic()).toEqual(frozen);
   await page.getByRole("button", { name: "Play animation" }).click();
   await expect(floating).toHaveCSS("animation-play-state", /^running(, running)?$/);
   await expect.poll(async () => (await visibleTopic())[0], { timeout: topicStep * 2 }).not.toBe(frozen[0]);
});

test.describe("hero popups", () => {
   test.use({ baseURL: ISOLATED_ORIGIN }); // the deployment whose free chapter is confirmed, so both hero actions are present
   const stageText = (page: Page) => page.locator("[data-hero-stage]").evaluate((el) => el.parentElement!.textContent ?? "");

   test("show the fixed GenAI System Design copy, not a listed Track, and no interview-simulation content", async ({ page }) => {
      await page.goto("/");
      const text = await stageText(page);
      for (const expected of [STAGE.track.title, STAGE.problem.title, ...STAGE.lessons, ...STAGE.knowledge.map((k) => k.title), "Core Concepts"]) expect(text, expected).toContain(expected);
      for (const listed of CATALOG_TRACKS) expect(text, listed.title).not.toContain(listed.title);
      expect(text).not.toMatch(/behaviou?ral/i);
      for (const stale of ["Mock round", "Interviewer", "Round clock", "Chapter complete", "Next up", "Saved to notes", "Deep dive", "Clarify", "Docs · 50M", "18 · ~8h", "PRO", "FREE"]) expect(text, stale).not.toContain(stale);
      expect(text).not.toMatch(/\b\d{2}:\d{2}\b/);
   });

   test("never intercept the pointer: both hero actions and the pause control are what a click at their centre reaches", async ({ page }) => {
      await page.goto("/");
      for (const target of [hero(page).getByRole("link", { name: "Browse Tracks" }), hero(page).getByRole("link", { name: READ_FREE_CHAPTER }), page.getByRole("button", { name: "Pause animation" })]) {
         const hit = await target.evaluate((el) => {
            const r = el.getBoundingClientRect();
            const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
            return top === el || el.contains(top);
         });
         expect(hit).toBe(true);
      }
      expect(await page.locator("[data-hero-stage] .home-pop-card, main > section .home-pop-card").evaluateAll((els) => els.map((el) => getComputedStyle(el).pointerEvents))).not.toContain("auto");
   });

   for (const [width, height, floatingCards] of [
      [1440, 900, 6],
      [1360, 900, 6],
      [1280, 800, 6],
      [1279, 800, 5],
      [1200, 800, 5],
      [1199, 800, 3],
      [1024, 768, 3],
      [768, 1024, 1],
      [390, 844, 1],
   ] as const) {
      test(`at ${width}px ${floatingCards} cards show, clear of the headline text, the actions and each other, and inside the page`, async ({ page }) => {
         await page.setViewportSize({ width, height });
         await page.goto("/");
         await page.waitForTimeout(2600); // the cards finish popping in
         const cards = await page.locator(".home-pop-card").evaluateAll((els) =>
            els
               .filter((el) => el.checkVisibility())
               .map((el) => {
                  const r = el.getBoundingClientRect();
                  return { l: r.left, t: r.top + window.scrollY, r: r.right, b: r.bottom + window.scrollY, onStage: !!el.closest("[data-hero-stage]") };
               }),
         );
         expect(cards).toHaveLength(floatingCards);
         const protectedRects = await hero(page).evaluate((section) => {
            const lines: DOMRect[] = [];
            const range = document.createRange();
            range.selectNodeContents(section.querySelector("h1")!);
            lines.push(...range.getClientRects());
            for (const el of section.querySelectorAll("a, button, [class*='max-w-[680px]']")) lines.push(el.getBoundingClientRect());
            return lines.filter((r) => r.width > 0).map((r) => ({ l: r.left, t: r.top + window.scrollY, r: r.right, b: r.bottom + window.scrollY }));
         });
         const windowBox = await page.locator("[data-hero-stage] .home-rise").evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { l: r.left, t: r.top + window.scrollY, r: r.right, b: r.bottom + window.scrollY };
         });
         const apart = (a: { l: number; t: number; r: number; b: number }, c: { l: number; t: number; r: number; b: number }) => a.r <= c.l || a.l >= c.r || a.b <= c.t || a.t >= c.b;
         cards.forEach((card, i) => {
            for (const target of protectedRects) expect(apart(card, target), `a card covers text or an action: ${JSON.stringify({ card, target })}`).toBe(true);
            if (!card.onStage) expect(apart(card, windowBox), `a headline card covers the reader window: ${JSON.stringify(card)}`).toBe(true);
            for (const other of cards.slice(i + 1)) expect(apart(card, other), `two cards overlap: ${JSON.stringify({ card, other })}`).toBe(true);
            expect(card.l, "a card leaves the page on the left").toBeGreaterThanOrEqual(0);
            expect(card.r, "a card leaves the page on the right").toBeLessThanOrEqual(width);
         });
         expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      });
   }

   test("the hairline grid sits behind the hero, is decorative, takes no pointer and does not animate", async ({ page }) => {
      await page.goto("/");
      const grid = page.locator("[data-hero-grid]");
      await expect(grid).toHaveCount(1);
      await expect(grid).toHaveAttribute("aria-hidden", "true");
      await expect(grid).toHaveCSS("pointer-events", "none");
      const lines = grid.locator("div");
      await expect(lines).toHaveCSS("background-size", /^24px 24px(, 24px 24px)?$/); // one size per hairline gradient
      expect(await lines.evaluate((el) => getComputedStyle(el).backgroundImage)).toContain("linear-gradient");
      expect(await lines.evaluate((el) => getComputedStyle(el).maskImage)).toContain("radial-gradient");
      expect(await lines.evaluate((el) => getComputedStyle(el).animationName)).toBe("none");
      const behind = await page.evaluate(() => {
         const g = document.querySelector("[data-hero-grid]")!;
         const h1 = document.querySelector("section h1")!;
         return !!(g.compareDocumentPosition(h1) & Node.DOCUMENT_POSITION_FOLLOWING) && g.parentElement!.firstElementChild === g;
      });
      expect(behind).toBe(true);
      expect(await page.locator("[data-hero-grid]").count()).toBe(1); // the hero only; no other section has one
   });
});

test.describe("when the catalog has no Track", () => {
   test.use({ baseURL: EMPTY_ORIGIN });

   test("the popups keep their fixed GenAI copy, since the stage reads nothing", async ({ page }) => {
      await page.goto("/");
      const text = await page.locator("[data-hero-stage]").evaluate((el) => el.parentElement!.textContent ?? "");
      expect(text).toContain(STAGE.track.title);
      expect(text).toContain(STAGE.problem.title);
      expect(text).toContain(STAGE.chooseTrack.title);
   });
});

const html = (page: Page) => page.locator("html");
const header = (page: Page) => page.getByRole("banner");
const footer = (page: Page) => page.getByRole("contentinfo");
/** Distance from the viewport top to the section, less its scroll margin: 0 when the section sits exactly where an anchor should leave it. */
const offBy = (page: Page, selector: string) =>
   page.locator(selector).evaluate((el) => Math.round(el.getBoundingClientRect().top - parseFloat(getComputedStyle(el).scrollMarginTop)));

// P8-D-073: the headings take the reader's system serif (P8-D-071) and the mono labels its sans, so Inter is the only web font.
test("the homepage self-hosts Inter only, sets its headings in the reader's system serif, and the shared header and other routes load no web font", async ({ page }) => {
   await page.goto("/");
   await page.evaluate(() => document.fonts.ready);
   const family = (selector: string) => page.locator(selector).first().evaluate((el) => getComputedStyle(el).fontFamily);
   const faces = await page.evaluate(() => [...document.fonts].map((face) => ({ family: face.family, status: face.status })));
   expect(faces.filter((face) => face.status === "loaded")).toHaveLength(1);
   expect(faces.map((face) => face.family).join(" ")).not.toMatch(/Newsreader|JetBrains/i);
   for (const heading of ["main[data-home] h1", "main[data-home] h2", "main[data-home] h3"]) expect(await family(heading)).toMatch(/^"Iowan Old Style"/);
   expect(await family("main[data-home] p")).not.toBe(await family("[data-site-header] a"));
   const requests: string[] = [];
   page.on("request", (request) => requests.push(request.url()));
   await page.goto("/login");
   expect(requests.filter((url) => /\.woff2/.test(url))).toEqual([]);
});

test.describe("native scrolling", () => {
   test("the homepage and client navigation away and back use no custom scroll instance", async ({ page }) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      const instances = () => page.evaluate(() => document.querySelectorAll("html.lenis").length);
      await page.goto("/");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
      expect(await instances()).toBe(0);
      await header(page).getByRole("link", { name: "Learn", exact: true }).first().click();
      await expect(page).toHaveURL(/\/tracks$/);
      await expect(html(page)).not.toHaveClass(/lenis/);
      await page.goBack();
      await expect(page).toHaveURL(/\/$/);
      await expect(html(page)).not.toHaveClass(/lenis/);
      expect(await instances()).toBe(0);
      expect(errors).toEqual([]);
   });

   test("the header's FAQ link lands the section at its scroll margin and keeps #faq in the URL", async ({ page }) => {
      await page.goto("/");
      await expect(html(page)).toHaveCSS("scroll-behavior", "auto");
      await footer(page).getByRole("link", { name: "FAQ", exact: true }).first().click();
      await expect(page).toHaveURL(/#faq$/);
      await expect.poll(async () => Math.abs(await offBy(page, "#faq"))).toBeLessThanOrEqual(2);
   });

   test("a direct load with a fragment lands on the section", async ({ page }) => {
      await page.goto("/#pricing");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await expect.poll(async () => Math.abs(await offBy(page, "#pricing"))).toBeLessThanOrEqual(2);
   });

   test("a link from another route lands on the fragment, and back and forward move through the history", async ({ page }) => {
      // /tracks carries the shared footer; /knowledge renders no footer at all (pre-existing structure).
      await page.goto("/tracks");
      await footer(page).getByRole("link", { name: "FAQ", exact: true }).first().click();
      await expect(page).toHaveURL(/\/#faq$/);
      await expect(page.locator("#faq")).toBeInViewport();
      await page.goBack();
      await expect(page).toHaveURL(/\/tracks$/);
      await page.goForward();
      await expect(page).toHaveURL(/\/#faq$/);
      await expect(html(page)).not.toHaveClass(/lenis/);
   });

   test("keyboard scrolling and focus are native: Tab reaches the skip link first, and End and Home move the page", async ({ page }) => {
      await page.goto("/");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await page.keyboard.press("Tab");
      await expect(page.getByRole("link", { name: /skip to/i })).toBeFocused();
      await page.locator("body").click({ position: { x: 5, y: 300 } });
      await page.keyboard.press("End");
      const scrollPosition = () =>
         page.evaluate(() => {
            const scrollingElement = document.scrollingElement ?? document.documentElement;
            return { y: scrollY, bottom: Math.max(0, scrollingElement.scrollHeight - innerHeight) };
         });
      await expect
         .poll(async () => {
            const first = await scrollPosition();
            await page.waitForTimeout(100);
            const second = await scrollPosition();
            return first.y === second.y && second.y === second.bottom;
         })
         .toBe(true);
      await page.keyboard.press("Home");
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
   });
});

test("the statistics count up with CSS only and end on the exact existing values", async ({ page }) => {
   await page.goto("/");
   const figures = page.locator("li:has(.home-count)");
   await expect(figures).toHaveCount(3);
   const shown = () => page.locator(".home-count").evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue("--n")));
   expect(await shown(), "below the fold, the digits wait at 0").toEqual(["0", "0", "0"]);
   await figures.first().scrollIntoViewIfNeeded();
   await page.evaluate(() => scrollBy({ top: 400, behavior: "instant" }));
   await expect.poll(shown).toEqual(STAT_VALUES);
   for (const [index, value] of STAT_VALUES.entries()) await expect(figures.nth(index)).toContainText(value);
   await expect(page.getByText("Counts of the published library; not learner or outcome statistics.")).toBeVisible();
});

test.describe("statistics without JavaScript", () => {
   test.use({ javaScriptEnabled: false });

   test("show every final value", async ({ page }) => {
      await page.goto("/");
      const band = page.locator("ul:has(.home-count)");
      for (const value of STAT_VALUES) await expect(band.getByText(value, { exact: true })).toHaveCount(1);
      await band.scrollIntoViewIfNeeded();
      await expect(band).toBeVisible();
   });
});

test.describe("reduced motion", () => {
   test.use({ reducedMotion: "reduce" });

   test("stops the testimonials, which scroll by hand, and removes the pause button", async ({ page }) => {
      // Narrow enough that the row's cards overflow: scrolling by hand is what reduced motion gets instead of the drift.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/");
      await expect(page.locator(".testimonial-scroll-left")).toHaveCSS("animation-name", "none");
      await expect(page.getByRole("button", { name: /library facts/i })).toBeHidden();
      const row = page.getByRole("list", { name: "Library facts, first row" });
      expect(await row.evaluate((el) => el.parentElement!.scrollWidth > el.parentElement!.clientWidth)).toBe(true);
      await expect(row.getByRole("figure")).toHaveCount(2);
   });

   test("uses native scrolling, so anchors, keyboard and touch scroll natively and the statistics show their final values at once", async ({ page }) => {
      await page.goto("/");
      await expect(html(page)).not.toHaveClass(/lenis/);
      await footer(page).getByRole("link", { name: "FAQ", exact: true }).first().click();
      await expect(page).toHaveURL(/#faq$/);
      await expect.poll(() => offBy(page, "#faq")).toBeLessThanOrEqual(2);
      const shown = await page.locator(".home-count").evaluateAll((els) => els.map((el) => getComputedStyle(el).getPropertyValue("--n")));
      expect(shown).toEqual(STAT_VALUES);
   });

   test("keeps the headline on ML and AI engineering, with no rotation", async ({ page }) => {
      await page.goto("/");
      const h1 = hero(page).getByRole("heading", { level: 1 });
      const visibleTopic = () => h1.locator("[aria-hidden='true'] > span").evaluateAll((spans) => spans.filter((s) => getComputedStyle(s).opacity === "1").map((s) => s.textContent));
      await page.waitForTimeout(topicStep * 2 + 600);
      expect(await visibleTopic()).toEqual(["ML and AI engineering"]);
   });

   test("stops the hero's motion and hides its pause control", async ({ page }) => {
      await page.goto("/");
      await expect(page.getByRole("button", { name: /animation$/ })).toBeHidden();
      await expect(page.locator("[data-hero-stage] .home-rise")).toHaveCSS("animation-name", "none");
      await expect(page.locator("[data-hero-stage] .home-pop-in").first()).toHaveCSS("animation-name", "none");
   });

   test("collapses the track cards' hover transitions", async ({ page }) => {
      await page.goto("/");
      const card = trackCards(page).first();
      expect(await card.evaluate((a) => parseFloat(getComputedStyle(a).transitionDuration))).toBeLessThan(0.001);
      expect(await card.locator("svg").last().evaluate((svg) => parseFloat(getComputedStyle(svg).transitionDuration))).toBeLessThan(0.001);
   });
});

for (const [width, height] of [
   [320, 700],
   [390, 844],
   [768, 1024],
   [1024, 768],
   [1440, 900],
] as const) {
   test.describe(`at ${width}px`, () => {
      test.use({ viewport: { width, height } });

      test("has no horizontal overflow, and every track card fits the viewport", async ({ page }) => {
         await page.goto("/");
         expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
         const boxes = await trackCards(page).evaluateAll((links) => links.map((l) => ({ x: l.getBoundingClientRect().x, right: l.getBoundingClientRect().right })));
         for (const box of boxes) {
            expect(box.x).toBeGreaterThanOrEqual(0);
            expect(box.right).toBeLessThanOrEqual(width);
         }
      });

      test(`${width >= 768 ? "lays the three plans in a row" : "stacks the three plans"} inside the viewport`, async ({ page }) => {
         await page.goto("/");
         const boxes = await plans(page).evaluateAll((items) =>
            items.map((item) => {
               const { x, y, right } = item.getBoundingClientRect();
               return { x: Math.round(x), y: Math.round(y + window.scrollY), right: Math.round(right) };
            }),
         );
         expect(boxes).toHaveLength(3);
         expect(new Set(boxes.map((box) => (width >= 768 ? box.y : box.x))).size).toBe(1);
         expect(Math.max(...boxes.map((box) => box.right))).toBeLessThanOrEqual(width);
      });
   });
}

// The homepage carries the pre-P0 palette, so its contrast is checked in both themes (WCAG A and AA only).
for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`${colorScheme} theme`, () => {
      test.use({ colorScheme, reducedMotion: "reduce" });

      for (const width of [390, 1440]) {
         test(`the homepage has no WCAG A or AA violation at ${width}px`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await page.goto("/");
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
            expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);
         });
      }
   });
}

// P8 hot path, production mode: the Track list is slow while nothing is derived yet. The page stops waiting, but the read it
// started is not wasted: it finishes after the response and writes the verified copy, so the page's own retry serves it and makes
// no further foreground read — only the one fresh read the amendment rules behind every serve. Copyable reads bypass the framework
// cache entirely: the copy is their cache, so nothing here depends on a cache fill or a hit.
// Limit: `next start` is a long-lived Node process, where a started fetch runs on after the response whether or not `after()` holds
// the request. This test proves the copy write and the retry's serve; it cannot prove the serverless keep-alive `after()` is for.
// That is shown by the function log on the hosted deployment (a `late` line, then a `settled` line).
test.describe("a slow Track list on a cold cache (production mode)", () => {
   test.use({ baseURL: COLD_ORIGIN });

   test("the read the page stopped waiting for writes the copy, so the retry costs no further foreground read and the cards arrive without a reload", async ({ page, request }) => {
      const reads = async () => ((await (await request.get(`${COLD_API_ORIGIN}/__catalog-log`)).json()) as { path: string }[]).filter((entry) => entry.path === "/catalog/tracks").length;
      expect(await reads(), "this deployment's API must be unread, or the cache is not cold").toBe(0);
      await request.put(`${COLD_API_ORIGIN}/__fault`, { params: { path: "/catalog/tracks", delayMs: 4000 } });
      try {
         const started = Date.now();
         await page.goto("/");
         expect(Date.now() - started, "the homepage waited for the slow API").toBeLessThan(3500);
         await expect(tracks(page).getByRole("status")).toHaveText("Loading Tracks.");
         await expect(trackCards(page).first()).toBeVisible({ timeout: 20_000 });

         // The document render and the header link's prefetch of `/` each began a read before the first answer landed (the API logs a read
         // when it answers, four seconds on); nothing shares across renders now, so each is its own read. The retry that brought the cards
         // in began none itself — it serves the copy — but under the inverted read path its serve fires the one fresh read the amendment
         // rules behind every serve. Slow here, it answers four seconds on; once it has, nothing more may come at all: the page never polls.
         const afterArrival = await reads();
         expect(afterArrival, "more API reads than the renders that started before the first answer landed").toBeLessThanOrEqual(2);
         await expect.poll(reads, { timeout: 15_000 }).toBe(afterArrival + 1);
         await page.waitForTimeout(3000);
         expect(await reads(), "the page went on reading after the Tracks arrived").toBe(afterArrival + 1);
         await expect(tracks(page).locator("[data-tracks-pending]")).toHaveCount(0);
      } finally {
         await request.delete(`${COLD_API_ORIGIN}/__fault`, { params: { path: "/catalog/tracks" } });
      }
   });
});
