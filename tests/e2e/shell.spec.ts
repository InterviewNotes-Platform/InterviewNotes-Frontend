import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { BILLING_API_ORIGIN, canonical, expect, FAKE_API_ORIGIN, FAKE_AUTH_ORIGIN, legacyCourse, READER_ORIGIN, test, track } from "./catalog/harness";

// P2-T2 application shell: structure, active area, skip link, account states, mobile menu and legacy reachability.
const [freeChapter] = legacyCourse.chapters;
const LESSON = canonical("lesson.catalog-e2e-free");
const NAMES = ["Home", "Learn", "Practice", "Progress"];
const HREFS = ["/", "/tracks", "/practice", "/progress"];

const banner = (page: Page) => page.getByRole("banner");

/** Visible header controls that overlap each other, as "name / name" pairs. */
const headerOverlaps = (page: Page) =>
   banner(page).evaluate((root) => {
      const boxes = [...root.querySelectorAll<HTMLElement>("a, button")]
         .filter((element) => {
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden";
         })
         .map((element) => ({ name: element.textContent?.trim() || element.getAttribute("aria-label") || "control", rect: element.getBoundingClientRect() }));
      const collisions: string[] = [];
      for (const [index, left] of boxes.entries()) {
         for (const right of boxes.slice(index + 1)) {
            const overlap = Math.min(left.rect.right, right.rect.right) - Math.max(left.rect.left, right.rect.left);
            if (overlap > 1) collisions.push(`${left.name} / ${right.name}`);
         }
      }
      return collisions;
   });


const primary = (page: Page) => banner(page).getByRole("navigation", { name: "Primary" });
const noHorizontalOverflow = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);

test.describe("security response contract", () => {
   test("sends baseline protections on every response and report-only CSP on HTML and prefetch/RSC", async ({ request }) => {
      const response = await request.get("/login");
      expect(response.status()).toBe(200);
      for (const headers of [response.headers()]) {
         expect(headers["strict-transport-security"]).toBe("max-age=31536000");
         expect(headers["x-content-type-options"]).toBe("nosniff");
         expect(headers["x-frame-options"]).toBe("DENY");
         expect(headers["referrer-policy"]).toBe("strict-origin-when-cross-origin");
         expect(headers["permissions-policy"]).toContain("microphone=()");
         expect(headers["content-security-policy"]).toBeUndefined();
         expect(headers["content-security-policy-report-only"]).toContain("default-src 'self'");
      }

      const csp = response.headers()["content-security-policy-report-only"];
      expect(csp).toContain(`connect-src 'self' ${FAKE_AUTH_ORIGIN} ${BILLING_API_ORIGIN}`);
      expect(csp).not.toContain(FAKE_API_ORIGIN);
      expect(csp).toContain("object-src 'none'");
      expect(csp).toContain("frame-ancestors 'none'");

      const html = await response.text();
      const script = html.match(/src="(\/_next\/static\/[^"?]+\.js)/)?.[1];
      expect(script, "the production HTML names a static script").toBeTruthy();
      const asset = await request.get(script!);
      expect(asset.status()).toBe(200);
      expect(asset.headers()["strict-transport-security"]).toBe("max-age=31536000");
      expect(asset.headers()["x-content-type-options"]).toBe("nosniff");
      expect(asset.headers()["x-frame-options"]).toBe("DENY");
      expect(asset.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
      expect(asset.headers()["permissions-policy"]).toContain("microphone=()");
      expect(asset.headers()["cache-control"]).toContain("immutable");

      const prefetch = await request.get("/login", { headers: { RSC: "1", "Next-Router-Prefetch": "1" } });
      expect(prefetch.headers()["x-content-type-options"]).toBe("nosniff");
      expect(prefetch.headers()["content-security-policy-report-only"]).toContain("connect-src");

      const practice = await request.get("/practice/history");
      expect(practice.headers()["cache-control"]).toBe("private, no-store");
      expect(practice.headers()["x-frame-options"]).toBe("DENY");
   });
});

const focusedName = (page: Page) =>
   page.evaluate(() => {
      const element = document.activeElement as HTMLElement;
      return element.getAttribute("aria-label") ?? element.textContent?.trim();
   });

test.describe("desktop shell", () => {
   test("shows the logo, Home / Learn / Practice / Progress, Premium, Sign in and the theme control", async ({ page }) => {
      await page.goto("/login");
      await expect(banner(page).getByRole("link", { name: "InterviewNotes" })).toHaveAttribute("href", "/");

      const links = primary(page).getByRole("link");
      await expect(links).toHaveText(NAMES);
      for (const [index, href] of HREFS.entries()) await expect(links.nth(index)).toHaveAttribute("href", href);

      await expect(banner(page).getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
      await expect(banner(page).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
      await expect(banner(page).getByRole("button", { name: "Toggle theme" })).toBeVisible();
      await expect(banner(page).getByRole("button", { name: "Menu", exact: true })).toBeHidden();
   });

   test("Learn opens the Tracks page from another page, and Knowledge stays one step away through the switch", async ({ page }) => {
      await page.goto("/login");
      await primary(page).getByRole("link", { name: "Learn" }).click();
      await expect(page).toHaveURL("/tracks");
      // The design check of 2026-12-27: Learn opens /tracks directly; the Tracks | Knowledge switch tops both pages.
      await page.getByRole("main").getByRole("navigation", { name: "Learn" }).getByRole("link", { name: "Knowledge" }).click();
      await expect(page).toHaveURL("/knowledge");
   });

   test("has no Subscribe, Upgrade or Sign up affordance in the header", async ({ page }) => {
      await page.goto("/login");
      await expect(banner(page).getByRole("link", { name: "Sign in" })).toBeVisible();
      await expect(banner(page).getByRole("link", { name: /subscribe|upgrade|sign up|log in/i })).toHaveCount(0);
      await expect(page.getByRole("search")).toHaveCount(0);
      await expect(page.getByRole("searchbox")).toHaveCount(0);
   });

   test("keeps the header the height that legacy layouts are sized against", async ({ page }) => {
      for (const route of ["/login", LESSON]) {
         await page.goto(route);
         expect(await banner(page).boundingBox(), route).toMatchObject({ y: 0, height: 65 });
      }
   });
});

test.describe("active area", () => {
   const routes: [string, string | null][] = [
      [`/tracks/${track("catalog-e2e-home").slug}`, "Learn"],
      [LESSON, "Learn"],
      [canonical("problem.catalog-e2e-related"), "Learn"],
      [canonical("knowledge.catalog-e2e-sections"), "Learn"],
      ["/practice", "Practice"],
      ["/progress", "Progress"],
      ["/login", null],
   ];

   for (const [route, label] of routes) {
      test(`${route} marks ${label ?? "no area"} as the current page`, async ({ page }) => {
         await page.goto(route);
         const current = primary(page).locator("[aria-current]");
         if (label) await expect(current).toHaveText(label);
         await expect(current).toHaveCount(label ? 1 : 0);
         if (label) await expect(current).toHaveAttribute("aria-current", "page");
      });
   }
});

test.describe("keyboard", () => {
   test("the skip link is the first Tab stop, becomes visible and focuses the content past the Track bar", async ({ page }) => {
      await page.goto(LESSON);
      await page.keyboard.press("Tab");

      const skip = page.getByRole("link", { name: "Skip to content" });
      await expect(skip).toBeFocused();
      expect((await skip.boundingBox())!.width).toBeGreaterThan(80);

      await page.keyboard.press("Enter");
      await expect(page.getByRole("main")).toBeFocused();
      await expect(page.getByRole("main")).toHaveCount(1);
   });

   test("tab order runs skip link, logo, destinations, search, Premium, theme, account", async ({ page }) => {
      await page.goto("/login");
      await expect(banner(page).getByRole("link", { name: "Sign in" })).toBeVisible();

      const order: (string | undefined)[] = [];
      for (let stop = 0; stop < 10; stop++) {
         await page.keyboard.press("Tab");
         order.push(await focusedName(page));
      }
      expect(order).toEqual(["Skip to content", "InterviewNotes", ...NAMES, "Search the library", "Premium", "Toggle theme", "Sign in"]);
   });

   test.describe("theme control", () => {
      test.use({ colorScheme: "light" });

      test("chooses a theme from the keyboard", async ({ page }) => {
         await page.goto("/login");
         await expect(page.locator("html")).not.toHaveClass(/dark/);
         await banner(page).getByRole("button", { name: "Toggle theme" }).focus();

         await page.keyboard.press("Enter");
         await expect(page.getByRole("menuitemradio", { name: "Light" })).toBeFocused();
         await expect(page.getByRole("menuitemradio", { name: "Light" })).toHaveAttribute("aria-checked", "false");
         await expect(page.getByRole("menuitemradio", { name: "Dark" })).toHaveAttribute("aria-checked", "false");
         await expect(page.getByRole("menuitemradio", { name: "System" })).toHaveAttribute("aria-checked", "true");
         await page.keyboard.press("ArrowDown");
         await expect(page.getByRole("menuitemradio", { name: "Dark" })).toBeFocused();
         await page.keyboard.press("Enter");
         await expect(page.locator("html")).toHaveClass(/dark/);
      });
   });
});

test.describe("signed in", () => {
   test.use({ identity: "entitled" });

   test("the account menu replaces Sign in and works from the keyboard", async ({ page }) => {
      await page.goto("/login");
      const trigger = banner(page).getByRole("button", { name: "Account menu" });
      await expect(trigger).toBeVisible();
      await expect(banner(page).getByRole("link", { name: "Sign in" })).toHaveCount(0);

      await trigger.focus();
      await page.keyboard.press("Enter");
      const menu = page.getByRole("menu");
      await expect(menu.getByText("entitled@e2e.invalid")).toBeVisible();
      await expect(menu.getByRole("menuitem", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
      await expect(menu.getByRole("menuitem", { name: "Log out" })).toBeVisible();

      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
   });

   test("Log out signs out through the auth endpoint and returns home", async ({ page }) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "POST, OPTIONS" };
      await page.route(`${FAKE_AUTH_ORIGIN}/auth/v1/logout*`, (route) => route.fulfill({ status: 204, headers: cors }));
      await page.goto("/login");

      await banner(page).getByRole("button", { name: "Account menu" }).click();
      await page.getByRole("menuitem", { name: "Log out" }).click();
      await expect(page).toHaveURL("/");
      await expect(banner(page).getByRole("link", { name: "Sign in" })).toBeVisible();
   });

   test("the account menu's Tracks opens the /tracks page", async ({ page }) => {
      await page.goto(LESSON);
      await banner(page).getByRole("button", { name: "Account menu" }).click();
      await page.getByRole("menuitem", { name: "Tracks" }).click();
      await expect(page).toHaveURL("/tracks");
   });
});

test.describe("tablet shell at 768px", () => {
   test.use({ viewport: { width: 768, height: 900 }, identity: "entitled" });

   test("collapses navigation into the menu instead of overlapping header controls", async ({ page }) => {
      await page.goto(LESSON);
      await expect(primary(page)).toBeHidden();
      await expect(banner(page).getByRole("link", { name: "Premium" })).toBeHidden();
      await expect(banner(page).getByRole("button", { name: "Account menu" })).toBeHidden();

      const trigger = banner(page).getByRole("button", { name: "Menu", exact: true });
      await expect(trigger).toBeVisible();
      await trigger.click();
      const menu = page.getByRole("dialog", { name: "Menu" });
      await expect(menu.getByRole("navigation", { name: "Primary" }).getByRole("link")).toHaveText(NAMES);
      await expect(menu.getByText("entitled@e2e.invalid")).toBeVisible();
      await page.keyboard.press("Escape");
      expect(await noHorizontalOverflow(page)).toBe(true);
   });
});

test.describe("desktop shell boundary at 1024px", () => {
   test.use({ viewport: { width: 1024, height: 900 }, identity: "entitled" });

   test("shows the full desktop navigation without overlapping visible controls", async ({ page }) => {
      await page.goto(LESSON);
      await expect(primary(page)).toBeVisible();
      await expect(banner(page).getByRole("button", { name: "Menu", exact: true })).toBeHidden();

      expect(await headerOverlaps(page)).toEqual([]);
      expect(await noHorizontalOverflow(page)).toBe(true);
   });
});


// At the lg boundary the search control must collapse to its icon-only form instead of spilling over the
// controls beside it. The Prepare-enabled reader build exercises the same four-entry header as every build:
// Prepare is reached from inside Practice, never the header (design check 2026-12-27).
for (const width of [1024, 1100]) {
   for (const [label, identity] of [
      ["signed out", "signed-out"],
      ["signed in on Free", "unentitled"],
   ] as const) {
      test.describe(`header at ${width}px, ${label}`, () => {
         test.use({ viewport: { width, height: 900 }, identity });

         test("no control overlaps and nothing scrolls sideways", async ({ page }) => {
            await page.goto(`${READER_ORIGIN}${LESSON}`);
            await expect(primary(page)).toBeVisible();
            expect(await headerOverlaps(page)).toEqual([]);
            expect(await noHorizontalOverflow(page)).toBe(true);
         });
      });
   }
}

test.describe("retired /learn", () => {
   test("/login still renders under the new header", async ({ page }) => {
      await page.goto("/login");
      await expect(page.getByText("Welcome Back")).toBeVisible();
      await expect(banner(page)).toBeVisible();
      await expect(primary(page).getByRole("link")).toHaveText(NAMES);
   });

   // The design check of 2026-12-27 restored the retirement: /learn itself redirects to /tracks, exactly as
   // on dev, and the legacy chapter deep links keep their conservation redirect with it.
   test("/learn and a legacy chapter end on /tracks, and /tracks is a page of its own", async ({ page }) => {
      for (const route of ["/learn", `/learn/${legacyCourse.slug}/${freeChapter.slug}`, "/tracks"]) {
         await page.goto(route);
         await expect(page, route).toHaveURL("/tracks");
         await expect(page.getByRole("heading", { level: 1 }), route).toHaveText("Learn in order, one Track at a time.");
      }
   });

   test("the footer carries the four destinations and Pricing and FAQ, and its Learn link opens /tracks", async ({ page }) => {
      await page.goto("/");
      const footer = page.locator("footer");
      const hrefs = await footer.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("href")));
      for (const href of ["/", "/tracks", "/practice", "/progress", "/pricing", "/#faq"]) expect(hrefs).toContain(href);
      await footer.getByRole("link", { name: "Learn" }).click();
      await expect(page).toHaveURL("/tracks");
   });
});

test.describe("mobile menu at 768px", () => {
   // Below 768 px the header's menu button is hidden and the bottom tab bar carries the navigation (owner
   // decision 2026-12-27); the drawer itself is unchanged where it exists, so its suite runs at 768.
   test.use({ viewport: { width: 768, height: 844 } });

   test("Learn opens the same page as the desktop navigation", async ({ page }) => {
      await page.goto("/login");
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Learn" }).click();
      await expect(page).toHaveURL("/tracks");
   });

   test("hides the desktop navigation, keeps the logo stable and overflows nowhere", async ({ page }) => {
      await page.goto(LESSON);
      await expect(primary(page)).toBeHidden();
      const logo = await banner(page).getByRole("link", { name: "InterviewNotes" }).boundingBox();
      expect(logo!.height).toBeLessThan(40);
      expect(await noHorizontalOverflow(page)).toBe(true);
      // The reader's own step bar (FE-3 §7) is the one fixed navigation here.
      // A fixed nav hidden by a media query — the phone tab bar above its width — still computes position:
      // fixed, so only visible ones count.
      expect(await page.locator("nav:not([data-step-bar])").evaluateAll((navs) => navs.some((nav) => getComputedStyle(nav).position === "fixed" && nav.getBoundingClientRect().height > 0))).toBe(false);
   });

   test("opens onto the first destination and offers destinations, account and theme in 44px targets", async ({ page }) => {
      await page.goto(LESSON);
      const trigger = page.getByRole("button", { name: "Menu", exact: true });
      expect(await trigger.boundingBox()).toMatchObject({ width: 44, height: 44 });

      await trigger.click();
      const menu = page.getByRole("dialog", { name: "Menu" });
      await expect(menu.getByRole("link", { name: "Home" })).toBeFocused();
      await expect(menu.getByRole("navigation", { name: "Primary" }).getByRole("link")).toHaveText(NAMES);
      await expect(menu.getByRole("link", { name: "Learn" })).toHaveAttribute("aria-current", "page");
      await expect(menu.getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
      await expect(menu.getByRole("link", { name: "Sign in" })).toBeVisible();
      await expect(menu.getByRole("button", { name: "Toggle theme" })).toBeVisible();

      for (const control of await menu.locator("a, button").all()) {
         expect((await control.boundingBox())!.height, await control.innerText()).toBeGreaterThanOrEqual(44);
      }
      expect(await noHorizontalOverflow(page)).toBe(true);
   });

   test("traps focus, closes on Escape or Close, and gives focus back to the trigger", async ({ page }) => {
      await page.goto(LESSON);
      const trigger = page.getByRole("button", { name: "Menu", exact: true });
      const menu = page.getByRole("dialog", { name: "Menu" });

      await trigger.click();
      for (let stop = 0; stop < 12; stop++) {
         await page.keyboard.press("Tab");
         expect(await page.evaluate(() => !!document.activeElement?.closest("[role=dialog]")), `Tab ${stop + 1}`).toBe(true);
      }

      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();

      await page.keyboard.press("Enter");
      await menu.getByRole("button", { name: "Close" }).click();
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
   });

   test("keeps the page behind inert while open, has no WCAG A or AA violation, and restores focus on close (X-12)", async ({ page }) => {
      await page.goto(LESSON);
      const trigger = page.getByRole("button", { name: "Menu", exact: true });
      const menu = page.getByRole("dialog", { name: "Menu" });

      await trigger.click();
      await expect(menu).toBeVisible();
      // An inert page leaves the accessibility tree, so the page is found by selector, not role.
      expect(await page.locator("button[aria-label=Menu]").evaluate((el) => !!el.closest("[inert]"))).toBe(true);
      expect(await page.locator("main").evaluate((el) => !!el.closest("[inert]"))).toBe(true);
      const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
      expect(violations.map(({ id, nodes }) => `${id} on ${nodes.length} node(s)`)).toEqual([]);

      await page.keyboard.press("Escape");
      await expect(menu).toHaveCount(0);
      await expect(trigger).toBeFocused();
      expect(await page.evaluate(() => document.querySelectorAll("[inert]").length)).toBe(0);
   });

   test("closes after a destination is chosen", async ({ page }) => {
      await page.goto(LESSON);
      await page.getByRole("button", { name: "Menu", exact: true }).click();
      await page.getByRole("dialog", { name: "Menu" }).getByRole("link", { name: "Sign in" }).click();
      await expect(page).toHaveURL(/\/login$/);
      await expect(page.getByRole("dialog")).toHaveCount(0);
   });

   test.describe("signed in", () => {
      test.use({ identity: "entitled" });

      test("short landscape windows scroll to account and theme actions", async ({ page }) => {
         await page.setViewportSize({ width: 812, height: 375 });
         await page.goto(LESSON);
         await page.getByRole("button", { name: "Menu", exact: true }).click();
         const menu = page.getByRole("dialog", { name: "Menu" });
         const logout = menu.getByRole("button", { name: "Log out" });
         const theme = menu.getByRole("button", { name: "Toggle theme" });
         await logout.scrollIntoViewIfNeeded();
         await expect(logout).toBeInViewport();
         await expect(theme).toBeInViewport();
      });

      test("truncates the email inside the menu without widening the page", async ({ page }) => {
         const email = `${"a-very-long-local-part-".repeat(6)}@a-long-company-name-for-layout-testing.invalid`;
         await page.goto(LESSON);
         await page.getByRole("button", { name: "Menu", exact: true }).click();

         const menu = page.getByRole("dialog", { name: "Menu" });
         const shown = menu.locator("p.truncate");
         await expect(shown).toHaveText("entitled@e2e.invalid");
         await expect(menu.getByRole("button", { name: "Log out" })).toBeVisible();
         // The fake identity's email is short, so lengthen what is rendered: this test is about layout.
         await shown.evaluate((element, text) => void (element.textContent = text), email);

         const clipped = await shown.evaluate((element) => element.scrollWidth > element.clientWidth);
         const box = (await menu.boundingBox())!;
         expect(clipped).toBe(true);
         expect((await shown.boundingBox())!.x + (await shown.boundingBox())!.width).toBeLessThanOrEqual(box.x + box.width);
         // The sheet is w-3/4 capped at sm (384 px): at 390 the 3/4 rule made it 292, at 768 the cap governs —
         // the pin follows the design's own cap; the truncation and no-overflow teeth are unchanged.
         // Integer-pixel granularity: boundingBox is fractional and an exactly-384 sheet measures 384.00003
         // in some runs — rendering noise, never overflow.
         expect(Math.round(box.width)).toBeLessThanOrEqual(384);
         expect(await noHorizontalOverflow(page)).toBe(true);
      });
   });
});

test.describe("reduced motion", () => {
   const seconds = (page: Page, selector: string, property: "animationDuration" | "transitionDuration") =>
      page.locator(selector).first().evaluate((element, name) => parseFloat(getComputedStyle(element)[name]), property);

   test.describe("preferred", () => {
      test.use({ viewport: { width: 768, height: 844 }, reducedMotion: "reduce" });

      test("makes the sheet and navigation transitions effectively instant", async ({ page }) => {
         await page.goto(LESSON);
         await page.getByRole("button", { name: "Menu", exact: true }).click();
         await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
         expect(await seconds(page, "[role=dialog]", "animationDuration")).toBeLessThan(0.001);
         expect(await seconds(page, "[role=dialog] nav a", "transitionDuration")).toBeLessThan(0.001);
      });
   });

   test.describe("not preferred", () => {
      test.use({ viewport: { width: 768, height: 844 }, reducedMotion: "no-preference" });

      test("keeps the quick sheet and link transitions, so the measurement above is meaningful", async ({ page }) => {
         await page.goto(LESSON);
         await page.getByRole("button", { name: "Menu", exact: true }).click();
         await expect(page.getByRole("dialog", { name: "Menu" })).toBeVisible();
         expect(await seconds(page, "[role=dialog]", "animationDuration")).toBeGreaterThanOrEqual(0.1);
         expect(await seconds(page, "[role=dialog] nav a", "transitionDuration")).toBeGreaterThanOrEqual(0.1);
      });
   });
});
