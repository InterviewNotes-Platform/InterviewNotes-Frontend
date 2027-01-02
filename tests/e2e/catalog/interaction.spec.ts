import { canonical, expect, item, READER_ORIGIN, sessionCookie, test } from "./harness";

/**
 * The flow diagram (RD-1 §6b) in the reader, driven by the synthetic fixture payload of
 * `problem.catalog-e2e-interaction`, which is clearly provisional and carries no real design content.
 *
 * Migration account of the wholesale replacement (design answers 8076956664): the tabbed card and lane
 * canvas are gone from the reader. The What-if explorer, the failure/recovery drill picker, the decisions
 * comparison tab, the inspector panel and its Escape-close, the "Show steps as text" toggle, the Restart
 * control and the "Keep diagram in view" trigger have no home in §6b and are not rendered; their pins are
 * retired here with the surfaces, while the components themselves stay in the codebase unchanged per the
 * design lane's instruction. What carries over, rewritten against the flow diagram: figure replacement,
 * requirement highlighting, snapshots, the transport invariants (aria-disabled never disabled, focus
 * retention, user-started play), part selection, key decisions, contrast and the negative no-payload pins.
 */
const INTERACTION = item("problem.catalog-e2e-interaction");
const PLAIN = item("problem.p4-sd-complete");
const route = canonical(INTERACTION.id);

// RD-1 §4: where the scene carries a requirement_map the diagram opens on the Build-it-up lane, and this spec
// exercises the request walkthrough — the lane switch is part of every pin's premise now, exactly as the spec's
// own 'Follow a request' choice orders it. Items without a map render no switch and the guard simply passes.
async function gotoCore(page: import("@playwright/test").Page, target: string) {
   await page.goto(target);
   const follow = page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Follow a request" });
   try {
      await follow.waitFor({ state: "visible", timeout: 10_000 });
      await follow.press("Enter");
      // The lane switch re-renders the diagram asynchronously: a pin that reaches inside before the commit
      // loses its focus target to the redraw. Pressed-state is the settled lane, so the premise is honest.
      await expect(follow).toHaveAttribute("aria-pressed", "true", { timeout: 10_000 });
   } catch {
      // No lanes on this item: the core view is the only view, exactly what the pin means.
   }
}

// RD-1: this spec exercises the content itself, written before the depth control existed — Reference keeps every
// part visible, exactly the world those pins were written for. The control's own spec covers what hides when.
test.beforeEach(async ({ page }) => {
   await page.addInitScript(() => {
      try {
         window.localStorage.setItem("in-depth", "reference");
      } catch {
         // Storage can be refused; the pins then see Essentials instead, which is not what they mean.
      }
   });
});

test.describe("flow diagram in the reader", () => {
   test.beforeEach(async ({ page }) => {
      // The wide diagram needs a frame of at least 640 px; with the Track sidebar auto-expanded the
      // default viewport falls under that and the design's narrow list correctly replaces it.
      await page.setViewportSize({ width: 1440, height: 900 });
   });

   test("the flow diagram replaces the first Mermaid figure in High-level design and carries the labelled parts", async ({ page }) => {
      await gotoCore(page, route);
      const card = page.locator("#architecture-card");
      await expect(card).toBeVisible();
      // The parts are real buttons inside the diagram, labelled in text.
      await expect(card.getByRole("button", { name: "Alpha client" })).toBeVisible();
      await expect(card.getByRole("button", { name: "Beta admission" })).toBeVisible();
      await expect(card.getByRole("button", { name: "Gamma store" })).toBeVisible();
      // The prose around the figure survives, but the static Mermaid is not duplicated next to the diagram.
      await expect(page.getByText("Synthetic design prose before the figure.")).toBeVisible();
      await expect(page.getByText("Synthetic design prose after the figure.")).toBeVisible();
      await expect(page.getByText("alpha --> beta")).toHaveCount(0);
   });

   test("the diagram starts on step 1 with its kicker, title and explanation in a polite live region", async ({ page }) => {
      await gotoCore(page, route);
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Synthetic request admitted" })).toBeVisible();
      await expect(page.locator("[aria-live=\"polite\"]").getByText("The synthetic alpha client sends a request the beta admission accepts.")).toBeVisible();
   });

   test("requirement rows carry highlight targets that toggle and keep their pressed state honest", async ({ page }) => {
      await gotoCore(page, route);
      // Scoped to the FR-1 row: the control's name changes with its state, so a name-based locator would re-resolve to another row's control.
      const fr1Row = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first();
      const fr1 = fr1Row.getByRole("button");
      await expect(fr1).toBeVisible();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "true");
      await fr1.click();
      await expect(fr1).toHaveAttribute("aria-pressed", "false");
   });

   test("section snapshots open the chapters they map to, name the highlighted components and link the walkthrough", async ({ page }) => {
      await gotoCore(page, route);
      await expect(page.getByText("Beta admission is central to the synthetic requirements.")).toBeVisible();
      await expect(page.getByText("Highlighted: Beta admission.").first()).toBeVisible();
      await expect(page.getByText("Gamma store carries the synthetic depth section.")).toBeVisible();
      const links = page.getByRole("link", { name: "Open the walkthrough" });
      expect(await links.count()).toBeGreaterThanOrEqual(3);
      await expect(links.first()).toHaveAttribute("href", /#architecture-card$/);
   });

   test("a problem without a payload renders exactly as before: no diagram, no highlight targets, no snapshots", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      await expect(page.getByRole("main").getByText("High-level design").first()).toBeVisible();
      expect(await page.locator("#architecture-card").count()).toBe(0);
      expect(await page.getByRole("button", { name: /Highlight in the diagram/ }).count()).toBe(0);
      expect(await page.getByRole("link", { name: "Open the walkthrough" }).count()).toBe(0);
   });

   test("keyboard: the highlight target is focusable and toggles from the keyboard", async ({ page }) => {
      await gotoCore(page, route);
      const target = page.locator("li", { has: page.locator("span", { hasText: "FR-1" }) }).first().getByRole("button");
      await target.focus();
      await expect(target).toBeFocused();
      await page.keyboard.press("Enter");
      await expect(target).toHaveAttribute("aria-pressed", "true");
      // Focus never leaves the control the learner is using.
      await expect(target).toBeFocused();
   });
});


   test("the full-screen dialog equals the window and the page behind is inert", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const box = await dialog.boundingBox();
      expect(box, "dialog measurable").not.toBeNull();
      // The dialog covers the window exactly — not offset by the diagram block's centring transform.
      expect(Math.abs(box!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.width - 1440)).toBeLessThanOrEqual(2);
      expect(Math.abs(box!.height - 900)).toBeLessThanOrEqual(2);
      // The page behind is inert: the walkthrough controls cannot be reached by keyboard or click.
      const behindInert = await page.evaluate(() => {
         const root = document.querySelector("[data-flow-root]");
         let el: Element | null = root;
         while (el && el !== document.body) {
            if (el.hasAttribute("inert")) return true;
            el = el.parentElement;
         }
         return false;
      });
      expect(behindInert, "the page behind the dialog is inert").toBe(true);
      await page.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
   });

   test("Next starts at step 1 from the all, part and decision views; closing returns to the step the learner was on", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCore(page, route);
      // Go to step 2, open a part, close it — step 2 returns.
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Beta admission" }).click();
      await expect(page.getByText(/It connects to/)).toBeVisible();
      await page.getByRole("button", { name: "Beta admission" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      // From all parts, Next starts at step 1.
      await page.getByRole("button", { name: "Show all parts" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      // From a part view, Next starts at step 1.
      await page.getByRole("button", { name: "Beta admission" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      // From a decision view, Next starts at step 1.
      await page.getByRole("button", { name: "Synthetic admission control" }).click();
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
   });


for (const scaleRoute of [route, "/problems/catalog-e2e-flowscale"] as const) {
for (const width of [1440, 1280, 1024, 390] as const) {
   test(`the diagram block respects the sidebar and the practice card at ${width} (${scaleRoute.includes("flowscale") ? "20-part scene without main_path" : "small scene"})`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await gotoCore(page, scaleRoute);
      const frame = page.locator("[data-flow-frame]");
      await frame.scrollIntoViewIfNeeded();
      // Never any sideways page scroll, with the sidebar closed (the default fold).
      const overflowClosed = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflowClosed, "no sideways page scroll with the sidebar closed").toBeLessThanOrEqual(0);
      if (width >= 768) {
         // Open the Track sidebar and measure again.
         const expander = page.getByRole("button", { name: /Expand Track sidebar/ });
         if (await expander.count()) {
            await expander.first().click();
            const overflowOpen = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
            expect(overflowOpen, "no sideways page scroll with the sidebar open").toBeLessThanOrEqual(0);
            const sidebarBox = await page.locator("aside[aria-label=\"Track navigation\"]").boundingBox();
            const frameBox = await frame.boundingBox();
            if (sidebarBox && frameBox) {
               expect(frameBox.x, "the frame never sits under the sidebar").toBeGreaterThanOrEqual(sidebarBox.x + sidebarBox.width - 1);
            }
         }
      }
      // The step-aside settles first: the observer and the 150 ms fade are asynchronous, and a broad
      // frame legitimately shares the card's space only once the card is hidden.
      await page.waitForTimeout(450);
      // The practice card never overlaps the diagram — two-dimensional intersection, since the card
      // legitimately stacks above or below the frame at narrower widths.
      const card = page.locator("[data-practice-card]");
      if (await card.count()) {
         // Overlap is measured only while the card is visible: a broad frame legitimately takes the
         // card's space because the card steps aside — hidden — exactly then (owner answer 8088605922).
         const cardVisible = await card.first().isVisible();
         const cardBox = cardVisible ? await card.first().boundingBox() : null;
         const frameBox = await frame.boundingBox();
         if (cardBox && frameBox) {
            const xOverlap = Math.min(frameBox.x + frameBox.width, cardBox.x + cardBox.width) - Math.max(frameBox.x, cardBox.x);
            const yOverlap = Math.min(frameBox.y + frameBox.height, cardBox.y + cardBox.height) - Math.max(frameBox.y, cardBox.y);
            const overlap = Math.max(0, xOverlap) * Math.max(0, yOverlap);
            expect(overlap, "no overlap with the practice card").toBeLessThanOrEqual(1);
         }
      }
   });
}
}

test("a lit node's label stays inside the outline at weight 600: the wide fixture line is capped, never crossing (FE-render-1)", async ({ page }) => {
   await page.setViewportSize({ width: 1440, height: 900 });
   await gotoCore(page, "/problems/catalog-e2e-flowscale");
   const frame = page.locator("[data-flow-frame]");
   await frame.scrollIntoViewIfNeeded();
   await page.getByRole("button", { name: "Show all parts" }).click();
   // The widened synthetic fixture line: 147 px at the weight-500 calibration, 154 px at weight 600 —
   // before the cap its lit render crossed the outline. Clicking the part lights exactly it.
   const wide = frame.getByRole("button", { name: /SCALE4-PART-999-XXX/ });
   await expect(wide).toHaveCount(1);
   // The frame scrolls inside itself: bring the part into its window first so the click lands on the part.
   await wide.evaluate((el) => el.scrollIntoView({ inline: "center", block: "nearest" }));
   await wide.click();
   await expect(page.getByText(/It connects to/)).toBeVisible();
   const measure = await frame.locator("[data-flow-box][data-lit]", { hasText: "SCALE4-PART-999-XXX" }).evaluate((g) => {
      const text = g.querySelector("text");
      const path = g.querySelector("path");
      if (!text || !path) return null;
      const textBox = (text as SVGGraphicsElement).getBBox();
      const pathBox = (path as SVGGraphicsElement).getBBox();
      return {
         textWidth: textBox.width,
         textX: textBox.x,
         pathX: pathBox.x,
         pathWidth: pathBox.width,
         weight: getComputedStyle(text).fontWeight,
         caps: [...text.querySelectorAll("tspan")].map((t) => t.getAttribute("textLength")),
      };
   });
   expect(measure, "the lit wide part renders its label").not.toBeNull();
   expect(measure!.weight, "the lit label renders at weight 600 — the width the cap exists for").toBe("600");
   expect(measure!.caps.some((cap) => cap !== null), "the wide line carries its cap").toBe(true);
   expect(measure!.textWidth, "the label never crosses the outline").toBeLessThanOrEqual(measure!.pathWidth - 7);
   const leftSlack = measure!.textX - measure!.pathX;
   const rightSlack = measure!.pathX + measure!.pathWidth - (measure!.textX + measure!.textWidth);
   expect(Math.abs(leftSlack - rightSlack), "the line stays centred").toBeLessThan(1.5);
});

test("the frame scrolls itself — never the page — so a step's lit parts become visible", async ({ page }) => {
   // At 1024: since the broad escape the frame legitimately takes the whole area, and at 1440 that is
   // wide enough that nothing overflows — the scroll invariant is pinned where overflow still exists.
   await page.setViewportSize({ width: 1024, height: 900 });
   await gotoCore(page, "/problems/catalog-e2e-flowscale");
   const frame = page.locator("[data-flow-frame]");
   await frame.scrollIntoViewIfNeeded();
   // In the all-parts view nothing is lit; open a part that sits beyond the frame's right edge. Its view
   // lights the part and its neighbours, and the frame itself must scroll — the page never does — until
   // the lit boxes sit inside the frame's window.
   await page.getByRole("button", { name: "Show all parts" }).click();
   const farBox = frame.getByRole("button", { name: /Scale part part1[5-9]/ }).first();
   await expect(farBox).toHaveCount(1);
   const frameRectBefore = await frame.boundingBox();
   const boxRectBefore = await farBox.boundingBox();
   expect(boxRectBefore!.x + boxRectBefore!.width, "the chosen part starts outside the frame").toBeGreaterThan(frameRectBefore!.x + frameRectBefore!.width);
   await farBox.click({ force: true });
   await expect(page.getByText(/It connects to/)).toBeVisible();
   await page.waitForTimeout(800);
   const scrollLeft = await frame.evaluate((el) => el.scrollLeft);
   expect(scrollLeft, "the frame scrolled inside itself").toBeGreaterThan(0);
   const pageX = await page.evaluate(() => window.scrollX);
   expect(pageX, "the page never scrolls sideways").toBe(0);
   const litRects = await frame.locator("[data-flow-box][data-lit]").evaluateAll((els) => els.map((el) => { const r = el.getBoundingClientRect(); return { left: r.left, right: r.right }; }));
   const frameRect = await frame.boundingBox();
   for (const rect of litRects) {
      expect(rect.right, "lit boxes end inside the frame window").toBeLessThanOrEqual(frameRect!.x + frameRect!.width + 24);
   }
});

test.describe("full screen on a touch phone", () => {
   test.use({ hasTouch: true, isMobile: true });

   test("on a touch phone held upright the rotated dialog fills the window, Close stays inside it and a swipe pans the drawing", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      // Headless Chromium accepts the orientation lock, so the refusal the sideways layout exists for
      // is simulated exactly: a phone whose browser refuses screen.orientation.lock. The sideways path
      // is the design subject of this pin; the accepted-lock path ends in real rotation on a device.
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(async () => {
         const sideways = await dialog.getAttribute("data-flow-sideways");
         expect(sideways, "the sideways layout is active while the phone is upright").not.toBeNull();
      }).toPass({ timeout: 5000 });
      const box = await dialog.boundingBox();
      expect(box, "dialog measurable").not.toBeNull();
      expect(Math.abs(box!.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.y)).toBeLessThanOrEqual(1);
      expect(Math.abs(box!.width - 390)).toBeLessThanOrEqual(2);
      expect(Math.abs(box!.height - 844)).toBeLessThanOrEqual(2);
      // Close is visible inside the rotated box.
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(close).toBeVisible();
      const closeBox = await close.boundingBox();
      expect(closeBox, "close measurable").not.toBeNull();
      expect(closeBox!.x).toBeGreaterThanOrEqual(-1);
      expect(closeBox!.y).toBeGreaterThanOrEqual(-1);
      expect(closeBox!.x + closeBox!.width).toBeLessThanOrEqual(391);
      expect(closeBox!.y + closeBox!.height).toBeLessThanOrEqual(845);
      // A swipe pans the drawing: zoomed in so the drawing really overflows the small rotated box,
      // the scroll container inside the dialog moves under a touch drag.
      await dialog.getByRole("button", { name: "Zoom in" }).click();
      await dialog.getByRole("button", { name: "Zoom in" }).click();
      const scrollable = dialog.locator("div.overflow-auto").first();
      await expect(scrollable).toBeVisible();
      const overflow = await scrollable.evaluate((el) => Math.max(el.scrollWidth - el.clientWidth, el.scrollHeight - el.clientHeight));
      expect(overflow, "the drawing overflows the rotated box once zoomed").toBeGreaterThan(0);
      const cdp = await page.context().newCDPSession(page);
      const before = await scrollable.evaluate((el) => el.scrollLeft + el.scrollTop);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 195, y: 500, id: 1 }] });
      for (let step = 1; step <= 5; step++) {
         await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 195, y: 500 - step * 40, id: 1 }] });
      }
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      const after = await scrollable.evaluate((el) => el.scrollLeft + el.scrollTop);
      expect(after === before ? "moved not at all" : "moved", "a swipe pans the drawing").toBe("moved");
      // Closing leaves no orientation lock and no browser full screen behind, and focus returns.
      await close.click();
      await expect(dialog).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Full screen" }).first()).toBeFocused();
      // The hook's cleanup is a render effect plus the browser's asynchronous exit: await the invariant
      // itself — no browser full screen left behind — rather than racing it with a one-shot read.
      await expect
         .poll(async () => page.evaluate(() => document.fullscreenElement === null), { timeout: 5000 })
         .toBe(true);
   });

   test("on a touch phone held sideways there is no rotation", async ({ page }) => {
      await page.setViewportSize({ width: 844, height: 390 });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      // Real landscape: the sideways layout never applies even if the mode was requested — the
      // portrait media query drops it. The box equals the window with no transform.
      const box = await dialog.boundingBox();
      expect(box, "dialog measurable").not.toBeNull();
      expect(Math.abs(box!.width - 844)).toBeLessThanOrEqual(2);
      expect(Math.abs(box!.height - 390)).toBeLessThanOrEqual(2);
      const transform = await dialog.evaluate((el) => getComputedStyle(el).transform);
      expect(transform, "no rotation in real landscape").toBe("none");
      await page.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
   });

   test("closing before the permission resolves leaves no full screen and no lock behind", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      // requestFullscreen that resolves only when the test lets it — the race the integrator pinned:
      // open and close at once, then the promise resolves behind the closed dialog.
      await page.addInitScript(() => {
         const w = window as never as Record<string, unknown>;
         w.__fsResolve = null;
         w.__lockCalls = 0;
         Element.prototype.requestFullscreen = function () {
            return new Promise((resolve) => { w.__fsResolve = resolve; });
         };
         const realLock = (screen.orientation as never as Record<string, (o: string) => Promise<void>>).lock.bind(screen.orientation);
         Object.defineProperty(screen.orientation, "lock", {
            value: (o: string) => { w.__lockCalls = (w.__lockCalls as number) + 1; return realLock(o); },
         });
      });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
      await page.evaluate(() => {
         const resolve = (window as never as Record<string, unknown>).__fsResolve as (() => void) | null;
         resolve?.();
      });
      await page.waitForTimeout(300);
      const state = await page.evaluate(() => {
         const w = window as never as Record<string, unknown>;
         return { fullscreen: document.fullscreenElement !== null, lockCalls: w.__lockCalls as number };
      });
      expect(state.fullscreen, "no browser full screen left behind the closed dialog").toBe(false);
      // The late resolution must not start the lock for a dialog that is already gone.
      expect(state.lockCalls, "the late permission never sets the rotation lock").toBe(0);
   });

   test("leaving the page before the permission resolves leaves no full screen and no lock behind", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => {
         (window as never as Record<string, unknown>).__fsResolve = null;
         Element.prototype.requestFullscreen = function () {
            return new Promise((resolve) => { (window as never as Record<string, unknown>).__fsResolve = resolve; });
         };
      });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      await expect(page.getByRole("dialog")).toBeVisible();
      // Client navigation unmounts the island with the dialog open and the permission in flight.
      await page.goto("/practice");
      await page.waitForLoadState("networkidle");
      await page.evaluate(() => {
         const resolve = (window as never as Record<string, unknown>).__fsResolve as (() => void) | null;
         resolve?.();
      }).catch(() => {});
      await page.waitForTimeout(300);
      const clean = await page.evaluate(() => document.fullscreenElement === null);
      expect(clean, "no browser full screen left behind after leaving the page").toBe(true);
   });

   test("Back closes the dialog and never the page; Close leaves no extra history entry", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      // A preceding page, so the no-extra-entry half has somewhere to go back to.
      await page.goto("/practice");
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await page.goBack();
      await expect(dialog, "Back closes the dialog").toHaveCount(0);
      expect(page.url(), "Back never leaves the page").toContain(route);
      // And the other way round: Close removes the pushed entry, so Back then leaves the page entirely.
      await page.getByRole("button", { name: "Full screen" }).click();
      await expect(dialog).toBeVisible();
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
      await page.goBack();
      expect(page.url(), "Close leaves no dead entry behind").toContain("/practice");
   });

   test("client navigation with the dialog open ends full screen and the lock cleanly", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      // The page behind the dialog is inert by design; the test navigates the way client navigation
      // really reaches the island — a link activation — with the inertness lifted by the harness,
      // because no real input can pass it. What is pinned is the island's unmount clean-up.
      await page.evaluate(() => {
         document.querySelectorAll("[inert]").forEach((el) => el.removeAttribute("inert"));
      });
      await page.evaluate(() => {
         const link = document.querySelector<HTMLAnchorElement>('header a[href="/"]');
         if (!link) throw new Error("no home link in the header");
         link.click();
      });
      await page.waitForURL((url) => !url.pathname.startsWith("/problems/"), { timeout: 10000 });
      // The ending is genuinely asynchronous — React commits the unmount when the concurrent
      // navigation settles, and exitFullscreen resolves after it — so a fixed wait is load noise,
      // not a measurement. The invariant is unchanged: browser full screen must end, and this polls
      // until it provably has (or fails against the same truth).
      await expect(async () => {
         const clean = await page.evaluate(() => document.fullscreenElement === null);
         expect(clean, "no browser full screen left after client navigation").toBe(true);
      }).toPass({ timeout: 10000, intervals: [200, 400, 800] });
   });

   test("leaving browser full screen with the system gesture ends the rotation cleanly", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      // Headless Chromium grants the lock, so the mode is real: no sideways layout while full screen lasts.
      await expect(async () => {
         const fs = await page.evaluate(() => document.fullscreenElement !== null);
         expect(fs, "browser full screen entered").toBe(true);
      }).toPass({ timeout: 5000 });
      expect(await dialog.getAttribute("data-flow-sideways"), "no sideways layout while the lock holds").toBeNull();
      // The system gesture leaves browser full screen without any control of ours: the rotation must
      // end clean — the dialog stays usable in the sideways layout, nothing half-rotated behind it.
      await page.evaluate(() => document.exitFullscreen());
      await expect(async () => {
         expect(await dialog.getAttribute("data-flow-sideways"), "sideways layout once the gesture ends full screen").not.toBeNull();
      }).toPass({ timeout: 5000 });
      await dialog.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
   });

   test("at 320 the dialog header wraps and Close stays inside the window", async ({ page }) => {
      await page.setViewportSize({ width: 320, height: 700 });
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      const close = dialog.getByRole("button", { name: "Close" });
      await expect(close).toBeVisible();
      const box = await close.boundingBox();
      expect(box!.x + box!.width, "Close ends inside the window").toBeLessThanOrEqual(320);
      expect(box!.x, "Close starts inside the window").toBeGreaterThanOrEqual(0);
      await close.click();
      await expect(dialog).toHaveCount(0);
   });

   test("a phone that rotates to landscape while the dialog is open drops the sideways layout at once", async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, route);
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(async () => {
         expect(await dialog.getAttribute("data-flow-sideways"), "sideways while upright").not.toBeNull();
      }).toPass({ timeout: 5000 });
      // The reader turns the phone themselves: the portrait media query stops matching, so no transform
      // survives even though the sideways mode is still on — the drawing is never left cropped.
      // (The harness can resize the window only once browser full screen is left; on a device the turn
      // is the system's own, not a window resize.)
      await page.evaluate(() => document.exitFullscreen?.().catch?.(() => {}));
      await page.setViewportSize({ width: 844, height: 390 });
      const transform = await dialog.evaluate((el) => getComputedStyle(el).transform);
      expect(transform, "the rotation drops out in real landscape").toBe("none");
      const box = await dialog.boundingBox();
      expect(Math.abs(box!.width - 844)).toBeLessThanOrEqual(2);
      expect(Math.abs(box!.height - 390)).toBeLessThanOrEqual(2);
      await page.getByRole("button", { name: "Close" }).click();
      await expect(dialog).toHaveCount(0);
   });
});


for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440]) {
      test.describe(`visual evidence ${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("the flow diagram, highlight target and snapshot render readably", async ({ page }, testInfo) => {
            await gotoCore(page, route);
            await expect(page.locator("html")).toHaveClass(colorScheme === "dark" ? /\bdark\b/ : /^(?!.*\bdark\b)/);
            const card = page.locator("#architecture-card");
            await card.scrollIntoViewIfNeeded();
            await expect(card).toBeVisible();
            // Narrow or wide is decided by the frame width (below 640 px the lit-parts list replaces the
            // diagram, item 7), not the viewport: the sidebar and the practice reserve both narrow the frame.
            const frameBox = await page.locator("[data-flow-frame]").boundingBox();
            if ((frameBox?.width ?? 0) < 640) {
               await expect(card.getByText(/of 3 parts in this step/)).toBeVisible();
            } else {
               await expect(card.getByRole("button", { name: "Beta admission" })).toBeVisible();
               // Every box renders whole inside the viewport: an invalid scale declaration once dropped the
               // SVG back to 100 % width and cut the leftmost box in half while every other pin here passed.
               for (const name of ["Alpha client", "Gamma store"]) {
                  const box = await card.getByRole("button", { name }).boundingBox();
                  expect(box, `${name} measurable`).not.toBeNull();
                  expect(box!.x, `${name} inside the viewport on the left`).toBeGreaterThanOrEqual(-1);
                  expect(box!.x + box!.width, `${name} inside the viewport on the right`).toBeLessThanOrEqual(width + 1);
               }
            }
            await expect(page.getByRole("button", { name: /Highlight in the diagram/ }).first()).toBeVisible();
            await page.screenshot({ path: testInfo.outputPath(`interaction-${width}-${colorScheme}.png`), fullPage: false });
         });
      });
   }
}

for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`box-label contrast ${colorScheme}`, () => {
      test.use({ colorScheme });

      test("inactive box labels keep at least 4.5:1 contrast against their box fill", async ({ page }) => {
         await gotoCore(page, route);
         const card = page.locator("#architecture-card");
         await expect(card).toBeVisible();
         const ratios = await page.evaluate(() => {
            const luminance = (rgb: number[]): number => {
               const channel = rgb.map((v) => {
                  const c = v / 255;
                  return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
               });
               return 0.2126 * channel[0] + 0.7152 * channel[1] + 0.0722 * channel[2];
            };
            const parse = (color: string): number[] => color.match(/[\d.]+/g)!.map(Number);
            const contrast = (fg: number[], bg: number[]): number => {
               const [l1, l2] = [luminance(fg), luminance(bg)];
               return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
            };
            const out: { label: string; ratio: number }[] = [];
            for (const group of document.querySelectorAll<SVGGElement>("#architecture-card [data-flow-box]")) {
               const text = group.querySelector("text");
               const path = group.querySelector("path");
               if (!text || !path) continue;
               const fg = parse(getComputedStyle(text).fill).slice(0, 3);
               const bg = parse(getComputedStyle(path).fill).slice(0, 3);
               if (fg.length < 3 || bg.length < 3) continue;
               out.push({ label: text.textContent ?? "", ratio: contrast(fg, bg) });
            }
            return out;
         });
         expect(ratios.length).toBeGreaterThan(2);
         for (const { label, ratio } of ratios) {
            expect(ratio, `${label} label contrast in ${colorScheme}`).toBeGreaterThanOrEqual(4.5);
         }
      });
   });
}

test.describe("flow walkthrough transport", () => {
   test.beforeEach(async ({ page }) => {
      // The wide diagram needs a frame of at least 640 px; with the Track sidebar auto-expanded the
      // default viewport falls under that and the design's narrow list correctly replaces it.
      await page.setViewportSize({ width: 1440, height: 900 });
   });

   test("next and previous step the walkthrough, naming the step, aria-disabled at the ends", async ({ page }) => {
      await gotoCore(page, route);
      const group = page.getByRole("group", { name: "Walkthrough controls" });
      await expect(group).toBeVisible();
      // Step 1 on load, per the spec; Previous rests aria-disabled, never disabled — a control that
      // disables while focused drops keyboard focus.
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(group.getByRole("button", { name: "Previous" })).toHaveAttribute("aria-disabled", "true");
      await expect(group.getByRole("button", { name: "Previous" })).toHaveJSProperty("disabled", false);
      await group.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Synthetic outcome stored" })).toBeVisible();
      await expect(group.getByRole("button", { name: "Next" })).toHaveAttribute("aria-disabled", "true");
      await expect(group.getByRole("button", { name: "Next" })).toHaveJSProperty("disabled", false);
      await group.getByRole("button", { name: "Previous" }).click();
      await expect(page.getByRole("heading", { name: "Synthetic request admitted" })).toBeVisible();
   });

   test("play is user-started, advances every 4.5 seconds and stops at the end", async ({ page }) => {
      await gotoCore(page, route);
      const group = page.getByRole("group", { name: "Walkthrough controls" });
      // No autoplay: the walkthrough sits on step 1 until the learner asks.
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await group.getByRole("button", { name: "Play" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible({ timeout: 6000 });
      // It stops at the end rather than looping.
      await page.waitForTimeout(5000);
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await expect(group.getByRole("button", { name: "Pause" })).toHaveCount(0);
   });

   test("keyboard: the transport buttons operate from the keyboard and keep focus", async ({ page }) => {
      await gotoCore(page, route);
      const next = page.getByRole("group", { name: "Walkthrough controls" }).getByRole("button", { name: "Next" });
      await next.focus();
      await page.keyboard.press("Enter");
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await expect(next).toBeFocused();
   });

   test("arrow keys change the step while focus is inside the diagram block", async ({ page }) => {
      await gotoCore(page, route);
      const beta = page.locator("#architecture-card").getByRole("button", { name: "Beta admission" });
      await beta.focus();
      await page.keyboard.press("ArrowRight");
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await page.keyboard.press("ArrowLeft");
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
   });

   test("what moves in this step lists one row per distinct pair, closed by default", async ({ page }) => {
      await gotoCore(page, route);
      const details = page.locator("[data-flow-what-moves]");
      await expect(details).toBeVisible();
      await expect(details).not.toHaveAttribute("open", "");
      await details.getByText(/What moves in this step/).click();
      await expect(details.getByText("Alpha client → Beta admission")).toBeVisible();
   });

   test("a problem without a payload shows no transport", async ({ page }) => {
      await page.goto(canonical(PLAIN.id));
      expect(await page.getByRole("group", { name: "Walkthrough controls" }).count()).toBe(0);
   });
});

test.describe("flow part and decision views", () => {
   test.beforeEach(async ({ page }) => {
      // The wide diagram needs a frame of at least 640 px; with the Track sidebar auto-expanded the
      // default viewport falls under that and the design's narrow list correctly replaces it.
      await page.setViewportSize({ width: 1440, height: 900 });
   });

   test("selecting a part opens its view with the inspector responsibility, and reselecting returns to the step", async ({ page }) => {
      await gotoCore(page, route);
      const beta = page.locator("#architecture-card").getByRole("button", { name: "Beta admission" });
      await beta.click();
      await expect(beta).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Part", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Beta admission" })).toBeVisible();
      await expect(page.getByText(/Admits only synthetic work the gamma store can durably keep/)).toBeVisible();
      await expect(page.getByText(/It connects to 2 other parts/)).toBeVisible();
      // Selecting the same part again returns to the step.
      await beta.click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
   });

   test("keyboard: Enter opens the part view and focus stays on the selected box after the redraw", async ({ page }) => {
      await gotoCore(page, route);
      const beta = page.locator("#architecture-card").getByRole("button", { name: "Beta admission" });
      await beta.focus();
      await page.keyboard.press("Enter");
      await expect(beta).toHaveAttribute("aria-pressed", "true");
      await expect(beta).toBeFocused();
   });

   test("the key decisions list lights the decision's parts and shows the chosen summary", async ({ page }) => {
      await gotoCore(page, route);
      const decision = page.getByRole("button", { name: "Synthetic admission control" });
      await expect(decision).toBeVisible();
      await decision.click();
      await expect(decision).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByText("Key decision", { exact: true })).toBeVisible();
      await expect(page.getByRole("heading", { name: "Synthetic admission control" })).toBeVisible();
      // The pin view's summary, not the card's inline chosen line — the text now appears in both by design.
      await expect(page.getByRole("paragraph").filter({ hasText: "Admit only feasible synthetic work." }).first()).toBeVisible();
   });

   test("show all parts toggles the all view with aria-pressed", async ({ page }) => {
      await gotoCore(page, route);
      const toggle = page.getByRole("button", { name: "Show all parts" });
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "true");
      await expect(page.getByRole("heading", { name: "All 3 parts" })).toBeVisible();
      await toggle.click();
      await expect(toggle).toHaveAttribute("aria-pressed", "false");
   });

   test("full screen opens a modal dialog with zoom controls and Escape returns focus", async ({ page }) => {
      await gotoCore(page, route);
      const fullScreen = page.getByRole("button", { name: "Full screen" });
      await fullScreen.click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Close" })).toBeFocused();
      await expect(dialog.getByRole("button", { name: "Zoom in" })).toBeVisible();
      await expect(dialog.getByRole("button", { name: "Zoom out" })).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(fullScreen).toBeFocused();
   });
});

for (const colorScheme of ["light", "dark"] as const) {
   test.describe(`flow visual evidence ${colorScheme}`, () => {
      test.use({ colorScheme, viewport: { width: 1440, height: 900 } });

      test("the part view and the decision view render readably", async ({ page }, testInfo) => {
         await gotoCore(page, route);
         await page.locator("#architecture-card").getByRole("button", { name: "Beta admission" }).click();
         await expect(page.getByRole("heading", { name: "Beta admission" })).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`interaction-part-1440-${colorScheme}.png`) });
         await page.getByRole("button", { name: "Synthetic admission control" }).click();
         await expect(page.getByRole("paragraph").filter({ hasText: "Admit only feasible synthetic work." }).first()).toBeVisible();
         await page.screenshot({ path: testInfo.outputPath(`interaction-decision-1440-${colorScheme}.png`) });
      });
   });
}

test.describe("the §6c extras in the reader", () => {
   test("the switch renders in the fixed order and the drill rides the same transport with its state tags", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCore(page, route);
      const group = page.getByRole("group", { name: "Diagram views" });
      await expect(group.getByRole("button", { name: "How it works" })).toBeVisible();
      await expect(group.getByRole("button", { name: "When something breaks" })).toBeVisible();
      await expect(group.getByRole("button", { name: "What if…" })).toBeVisible();
      await expect(group.getByRole("button", { name: "How it works" })).toHaveAttribute("aria-pressed", "true");
      // The drill: same dots and transport, the down tag on the failed store.
      await group.getByRole("button", { name: "When something breaks" }).click();
      await expect(page.getByText("down").first()).toBeVisible();
      await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
   });

   test("What if hides the step controls and shows the authored single-stop answer", async ({ page }) => {
      await gotoCore(page, route);
      await page.getByRole("group", { name: "Diagram views" }).getByRole("button", { name: "What if…" }).click();
      await expect(page.getByRole("button", { name: "Next" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Play" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Show all parts" })).toBeVisible();
      // One question per non-default stop: small and large, never the default normal. The buttons carry
      // the authored questions through the real narrowed path — never the bare stop labels.
      await expect(page.getByRole("button", { name: "What if the synthetic traffic volume were small?" })).toBeVisible();
      await expect(page.getByRole("button", { name: "What if the synthetic traffic volume were large?" })).toBeVisible();
      expect(await page.getByRole("button", { name: "Small", exact: true }).count()).toBe(0);
      expect(await page.getByRole("button", { name: "Normal", exact: true }).count()).toBe(0);
      // …and the selected question is the header title.
      await expect(page.getByRole("heading", { name: "What if the synthetic traffic volume were small?" })).toBeVisible();
      // The answer is the authored row, direction deciding the groups.
      await expect(page.getByText(/Synthetic queue depth/).first()).toBeVisible();
      // The selected question carries the parameter's description plainly under it (8079472619).
      await expect(page.locator("[data-flow-whatif-description]")).toHaveText("Bounded synthetic traffic volume.");
      // Choosing How it works again restores step 1 and the transport.
      await page.getByRole("group", { name: "Diagram views" }).getByRole("button", { name: "How it works" }).click();
      await expect(page.getByText("Step 1 of 2", { exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Next" })).toBeVisible();
   });

   test("the first decision card carries the comparison inline: Used here with Serves and Costs beside the alternative with Pick it when", async ({ page }) => {
      await gotoCore(page, route);
      const card = page.locator("[data-decision-card]").first();
      await expect(card).toBeVisible();
      await expect(card.getByText("Used here", { exact: true })).toBeVisible();
      await expect(card.getByText("Admit only feasible synthetic work.")).toBeVisible();
      await expect(card.getByText("Serves", { exact: true })).toBeVisible();
      await expect(card.getByText("Protects synthetic latency.")).toBeVisible();
      await expect(card.getByText("Costs", { exact: true })).toBeVisible();
      await expect(card.getByText("Some synthetic requests are declined.")).toBeVisible();
      await expect(card.getByText("The other option")).toBeVisible();
      await expect(card.getByText("Queue every synthetic request.")).toBeVisible();
      await expect(card.getByText("Pick it when")).toBeVisible();
      await expect(card.getByText("Queueing is better only when every synthetic request must complete.")).toBeVisible();
   });

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [1440, 1024, 390, 320] as const) {
      test(`the §6c acceptance matrix at ${width} ${colorScheme}: 44 px targets, no sideways scroll`, async ({ page }) => {
         await page.emulateMedia({ colorScheme });
         await page.setViewportSize({ width, height: 900 });
         await gotoCore(page, route);
         const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflow, "no sideways scroll").toBeLessThanOrEqual(0);
         const extras = page.locator("[data-flow-extras]");
         await expect(extras).toBeVisible();
         // The switch choices are 44 px.
         for (const choice of await extras.getByRole("button").all()) {
            const box = await choice.boundingBox();
            if (!box) continue;
            expect(box.height, `${await choice.textContent()} at least 44 px`).toBeGreaterThanOrEqual(44);
         }
         // The decision tier switch choices are 44 px targets.
         for (const choice of await page.locator("[data-decision-tier-switch] button").all()) {
            const box = await choice.boundingBox();
            if (!box) continue;
            expect(box.height, `tier choice ${await choice.textContent()} at least 44 px`).toBeGreaterThanOrEqual(44);
         }
         // The answer summaries in What if… are 44 px targets.
         await extras.getByRole("button", { name: "What if…" }).click();
         for (const summary of await page.locator("[data-flow-whatif-answer] summary").all()) {
            const box = await summary.boundingBox();
            expect(box, "answer summary measurable").not.toBeNull();
            expect(box!.height, `${await summary.textContent()} at least 44 px`).toBeGreaterThanOrEqual(44);
         }
         const overflowAfter = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
         expect(overflowAfter, "no sideways scroll in What if").toBeLessThanOrEqual(0);
      });
   }
}

test("the §6c extras hold under reduced motion", async ({ page }) => {
   await page.emulateMedia({ reducedMotion: "reduce" });
   await page.setViewportSize({ width: 1440, height: 900 });
   await gotoCore(page, route);
   const extras = page.locator("[data-flow-extras]");
   await expect(extras.getByRole("button", { name: "What if…" })).toBeVisible();
   await extras.getByRole("button", { name: "What if…" }).click();
   await expect(page.getByText(/posture|traffic class/i).first()).toBeVisible();
   // The pulse never renders under reduced motion even mid-transport — every pulse path, not only the
   // first (integrator P3): assert the computed style so a zero-size pass cannot hide a drawn line.
   await extras.getByRole("button", { name: "How it works" }).click();
   const pulses = await page.locator("[data-flow-pulse]").all();
   expect(pulses.length, "the pin really sees pulse paths").toBeGreaterThan(0);
   for (const pulse of pulses) {
      const display = await pulse.evaluate((el) => getComputedStyle(el).display);
      expect(display, "every pulse path is display:none under reduced motion").toBe("none");
   }
});
});


test.describe("the practice card steps aside for a broad diagram", () => {
   const broadRoute = "/problems/catalog-e2e-flowscale";
   const smallRoute = route;

   test("broad is the container query's own answer: the wide scene steps aside where the small one fits", async ({ page }) => {
      // The ruling on frontend#253: no server attribute any more — the server writes the breakpoint per
      // drawing and the query on the reading cell decides. At 1920 the cell is widest: the 688 px scene
      // fits beside the card (no --flow-broad, the frame keeps the reserve), the 1192 px scene never can.
      await page.setViewportSize({ width: 1920, height: 900 });
      await gotoCore(page, smallRoute);
      await expect(page.locator("[data-flow-frame]").first()).toHaveCount(1);
      const small = await page.evaluate(() => {
         const root = document.querySelector("[data-flow-root]");
         const frame = document.querySelector("[data-flow-frame]");
         const cell = root?.closest("[style*=container-type]");
         return {
            broad: root ? getComputedStyle(root as HTMLElement).getPropertyValue("--flow-broad").trim() : "?",
            frameW: frame ? Math.round(frame.getBoundingClientRect().width) : 0,
            cellW: cell ? Math.round((cell as HTMLElement).getBoundingClientRect().width) : 0,
         };
      });
      expect(small.broad, "the fitting scene is not broad at 1920").not.toBe("1");
      expect(Math.abs(small.frameW - Math.min(1440, small.cellW - 64 - 328)), "the frame keeps the reserve").toBeLessThanOrEqual(2);
      await gotoCore(page, broadRoute);
      const wide = await page.evaluate(() => {
         const root = document.querySelector("[data-flow-root]");
         const frame = document.querySelector("[data-flow-frame]");
         return {
            broad: root ? getComputedStyle(root as HTMLElement).getPropertyValue("--flow-broad").trim() : "?",
            frameW: frame ? Math.round(frame.getBoundingClientRect().width) : 0,
         };
      });
      expect(wide.broad, "the 1192 px scene is broad even at 1920").toBe("1");
      expect(wide.frameW, "the broad frame uses the full width beside where the card was").toBeGreaterThan(small.frameW);
   });

   for (const width of [1440, 1280, 1024] as const) {
      test(`at ${width} the card hides only while the frame is on screen and returns afterwards`, async ({ page }) => {
         await page.setViewportSize({ width, height: 900 });
         await gotoCore(page, broadRoute);
         const card = page.locator("[data-practice-card]").first();
         const frame = page.locator("[data-flow-frame]").first();
         await expect(frame).toHaveCount(1);
         // Scrolled to the diagram: the frame intersects the viewport and the card is hidden.
         await frame.scrollIntoViewIfNeeded();
         await page.waitForTimeout(400);
         await expect(card, "card hidden while the frame is on screen").toBeHidden();
         // Scrolled well past the diagram: the card returns.
         await page.evaluate(() => window.scrollBy(0, 1400));
         await page.waitForTimeout(400);
         await expect(card, "card returns after scrolling past").toBeVisible();
         // Scrolled back up above the diagram: still visible.
         await page.evaluate(() => window.scrollTo(0, 0));
         await page.waitForTimeout(400);
         await expect(card, "card visible before the diagram").toBeVisible();
      });
   }

   test("below 1024 the card stays visible and never becomes inert while the frame is on screen", async ({ page }) => {
      // The integrator's P2: inert must follow the card's computed visibility — where the stylesheet
      // keeps the card visible (every width under 1024, and the collapse band) it must never go inert.
      await page.setViewportSize({ width: 390, height: 844 });
      await gotoCore(page, broadRoute);
      const card = page.locator("[data-practice-card]").first();
      const frame = page.locator("[data-flow-frame]").first();
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await expect(card, "the card stays visible below 1024").toBeVisible();
      const inert = await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null);
      expect(inert, "the card never becomes inert where it stays visible").toBe(false);
      // The same in the collapse band: 1024 with the sidebar open.
      await page.setViewportSize({ width: 1024, height: 900 });
      const expander = page.getByRole("button", { name: /Expand Track sidebar/ });
      if (await expander.count()) await expander.first().click();
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await expect(card, "the card stays visible in the collapse band").toBeVisible();
      const inertBand = await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null);
      expect(inertBand, "no inert in the collapse band either").toBe(false);
      // One sidebar change while the diagram is on screen: folding the sidebar moves the card beside the
      // column — only then may it hide and go inert; opening it again must bring the card back, never inert.
      const folder = page.getByRole("button", { name: /Fold Track sidebar|Collapse Track sidebar/ });
      if (await folder.count()) {
         await folder.first().click();
         await expect(async () => {
            const afterFold = await card.evaluate((el) => ({
               visible: (el as HTMLElement).getBoundingClientRect().width > 0 && getComputedStyle(el as HTMLElement).visibility !== "hidden",
               inert: (el as HTMLElement).inert || el.closest("[inert]") !== null,
            }));
            expect(afterFold.inert === !afterFold.visible, "inert exactly matches hidden after the fold").toBe(true);
         }).toPass({ timeout: 3000 });
         const expander2 = page.getByRole("button", { name: /Expand Track sidebar/ });
         if (await expander2.count()) await expander2.first().click();
         await page.waitForTimeout(500);
         await expect(card, "the card returns when the sidebar opens again").toBeVisible();
         const inertReopen = await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null);
         expect(inertReopen, "never inert with the sidebar open").toBe(false);
      }
      // And the positive control: at 1440 with the frame on screen the card IS hidden and inert.
      await page.setViewportSize({ width: 1440, height: 900 });
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await expect(card, "the control: hidden at 1440").toBeHidden();
      const inertHidden = await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null);
      expect(inertHidden, "inert exactly where hidden").toBe(true);
   });

   test("at 1024 with the sidebar open the card sits under the title and nothing hides it", async ({ page }) => {
      await page.setViewportSize({ width: 1024, height: 900 });
      await gotoCore(page, broadRoute);
      const expander = page.getByRole("button", { name: /Expand Track sidebar/ });
      if (await expander.count()) await expander.first().click();
      const frame = page.locator("[data-flow-frame]").first();
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await expect(page.locator("[data-practice-card]").first(), "the collapse band never hides the card").toBeVisible();
   });

   test("focus inside the card keeps it visible while the frame is on screen", async ({ page, context }) => {
      await context.addCookies([sessionCookie("entitled", READER_ORIGIN)]);
      await page.setViewportSize({ width: 1440, height: 900 });
      // Lane-independent geometry — and deliberately NOT the lane switch: a click on the lanes bar scrolls
      // it into view, and the frame sits right under it — the click itself would put the frame on screen and
      // rightly hide the card before the pin even starts. Plain navigation keeps the frame off-screen.
      await page.goto(broadRoute);
      const card = page.locator("[data-practice-card]").first();
      const frame = page.locator("[data-flow-frame]").first();
      // Focus is already inside the card before the frame scrolls into view — then the card must never
      // hide, however long the frame stays on screen (the design's hard rule).
      // This fixture problem is not practice-capable, so its card carries no controls — the pin focuses
      // the card itself. The rule is indifferent to which element inside holds the focus.
      const focused = await card.evaluate((el) => {
         (el as HTMLElement).setAttribute("tabindex", "-1");
         (el as HTMLElement).focus();
         return el.contains(document.activeElement);
      });
      expect(focused, "the pin's focus is really inside the card").toBe(true);
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      await expect(card, "focus inside keeps the card visible").toBeVisible();
   });

   for (const width of [1440, 1280, 1024] as const) {
      for (const sidebar of ["open", "closed"] as const) {
         if (width === 1024 && sidebar === "open") continue; // the collapse band: no correction applies there
         test(`at ${width} with the sidebar ${sidebar} the broad block clears the sidebar and the window`, async ({ page }) => {
            await page.setViewportSize({ width, height: 900 });
            await gotoCore(page, broadRoute);
            if (sidebar === "open") {
               const expander = page.getByRole("button", { name: /Expand Track sidebar/ });
               if (await expander.count()) await expander.first().click();
            }
            const frame = page.locator("[data-flow-frame]").first();
            await frame.scrollIntoViewIfNeeded();
            await page.waitForTimeout(450);
            const measure = await page.evaluate(() => {
               const block = document.querySelector("[data-flow-root]");
               const aside = document.querySelector("aside[aria-label=\"Track navigation\"]") ?? document.querySelector("[data-reader] aside");
               if (!block) return null;
               const b = block.getBoundingClientRect();
               const a = aside ? aside.getBoundingClientRect() : null;
               const inside = (el: Element | null) => {
                  if (!el) return true;
                  const r = el.getBoundingClientRect();
                  return r.left >= -1 && r.right <= window.innerWidth + 1;
               };
               return {
                  left: b.left, right: b.right, width: window.innerWidth,
                  asideRight: a ? a.right : 0,
                  legend: inside(document.querySelector("[data-flow-root] [data-flow-legend], [data-flow-root] figure figcaption")),
                  whatMoves: inside(Array.from(document.querySelectorAll("[data-flow-root] h3, [data-flow-root] summary, [data-flow-root] button")).find((el) => /What moves/i.test(el.textContent ?? "")) ?? null),
                  decisions: inside(Array.from(document.querySelectorAll("[data-flow-root] h3, [data-flow-root] h4, [data-flow-root] summary, [data-flow-root] button")).find((el) => /Decisions in this design/i.test(el.textContent ?? "")) ?? null),
               };
            });
            expect(measure, "the broad block exists").not.toBeNull();
            expect(measure!.left, "the block clears the sidebar or rail by 32").toBeGreaterThanOrEqual(measure!.asideRight + 32 - 1);
            expect(measure!.right, "the block ends 32 inside the window").toBeLessThanOrEqual(measure!.width - 32 + 1);
            expect(measure!.legend, "the legend lies inside the window").toBe(true);
            expect(measure!.whatMoves, "'What moves in this step' lies inside").toBe(true);
            expect(measure!.decisions, "'Decisions in this design' lies inside").toBe(true);
         });
      }
   }

   test("a plain load shows the card in the first paint", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCore(page, broadRoute);
      // No hash, a plain navigation: the pre-paint script must not hide the card at all.
      const prehide = await page.evaluate(() => "flowPrehide" in document.documentElement.dataset);
      expect(prehide, "no pre-paint hiding on a plain load").toBe(false);
      await expect(page.locator("[data-practice-card]").first(), "the card shows on a plain load").toBeVisible();
   });

   test("a hash arrival at the diagram never overlaps the card, before or after the observer", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      await gotoCore(page, `${broadRoute}#high-level-design`);
      // As early as the harness can measure: the card must already be hidden or hiding — never overlapping.
      const early = await page.evaluate(() => {
         const card = document.querySelector("[data-practice-card]");
         if (!card) return { overlap: 0, opacity: "1" };
         const frame = document.querySelector("[data-flow-frame]");
         const opacity = getComputedStyle(card).opacity;
         if (!frame) return { overlap: 0, opacity };
         const f = frame.getBoundingClientRect();
         const c = card.getBoundingClientRect();
         const x = Math.min(f.right, c.right) - Math.max(f.left, c.left);
         const y = Math.min(f.bottom, c.bottom) - Math.max(f.top, c.top);
         return { overlap: Number(opacity) > 0.95 ? Math.max(0, x) * Math.max(0, y) : 0, opacity };
      });
      expect(early.overlap, "no overlap on a hash arrival even before the observer runs").toBeLessThanOrEqual(1);
      // And once the observer owns the state the pre-paint attribute is gone.
      await page.waitForTimeout(600);
      const prehide = await page.evaluate(() => "flowPrehide" in document.documentElement.dataset);
      expect(prehide, "the observer removes the pre-paint attribute when it takes over").toBe(false);
   });

   test("a reload at the diagram never overlaps the card", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      // Geometry, lane-independent — and deliberately NOT the lane switch: the choice is not stored, so a
      // reload returns to the default lane and a pin that switched first would compare the request lane's
      // scroll position against the build-up lane's layout. Same lane on both sides of the reload.
      // The build-up chrome (lanes bar, prediction) now stands between the section anchor and the frame,
      // so the hash alone no longer puts the diagram in view — the premise "at the diagram" must be
      // established the way a reader does: scrolling to it. The reload then tests the browser's scroll
      // restoration, which is the invariant this pin exists for.
      await page.goto(broadRoute);
      await page.locator("[data-flow-frame]").first().scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await page.reload();
      // Restoration re-applies as the page re-lays out; one fixed beat samples noise.
      await page.waitForTimeout(600);
      const state = await page.evaluate(() => {
         const frame = document.querySelector("[data-flow-frame]");
         const card = document.querySelector("[data-practice-card]");
         if (!frame || !card) return { inView: false, overlap: 0 };
         const f = frame.getBoundingClientRect();
         const c = card.getBoundingClientRect();
         const inView = f.bottom > 0 && f.top < window.innerHeight;
         const visible = c.width > 0 && Number(getComputedStyle(card).opacity) > 0.95 && getComputedStyle(card).visibility !== "hidden";
         const x = Math.min(f.right, c.right) - Math.max(f.left, c.left);
         const y = Math.min(f.bottom, c.bottom) - Math.max(f.top, c.top);
         return { inView, overlap: visible ? Math.max(0, x) * Math.max(0, y) : 0 };
      });
      expect(state.inView, "the reload really restores the scroll at the diagram").toBe(true);
      expect(state.overlap, "no overlap after the reload").toBeLessThanOrEqual(1);
   });

   test("a small scene that fits leaves the card visible throughout", async ({ page }) => {
      // 1920, not 1440: with the contents column counted (the ruling on frontend#253) the 688 px drawing
      // only fits beside the card at the widest windows, and the card steps aside everywhere narrower.
      await page.setViewportSize({ width: 1920, height: 900 });
      await gotoCore(page, smallRoute);
      const frame = page.locator("[data-flow-frame]").first();
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(400);
      await expect(page.locator("[data-practice-card]").first(), "the card never hides for a fitting scene").toBeVisible();
   });

   // The integrator ruling on frontend#253: the broad decision is the real space beside the card, with the
   // contents column counted — one source, correct at first paint, no overlap anywhere. At every matrix
   // width the frame is exactly the reading cell minus its fixed additions — minus the reserve where the
   // drawing fits and the card stays, minus nothing where it steps aside (measured, never hard-coded).
   for (const width of [1280, 1366, 1440, 1600, 1920] as const) {
      test(`the owner width rule holds at ${width}, sidebar open and closed, both drawings`, async ({ page }) => {
         for (const sceneRoute of [smallRoute, broadRoute] as const) {
            for (const wantSidebar of ["closed", "open"] as const) {
               await page.setViewportSize({ width, height: 900 });
               await page.goto(sceneRoute);
               await expect(page.locator("[data-flow-frame]").first()).toHaveCount(1);
               // The fold persists across navigations: reach the wanted state from wherever the last
               // combination left it.
               for (let attempt = 0; attempt < 2; attempt += 1) {
                  const open = await page.locator("aside[aria-label=\"Track navigation\"]").first().isVisible().catch(() => false);
                  if ((wantSidebar === "open") === open) break;
                  const toggle = page.getByRole("button", { name: open ? /Fold Track sidebar|Collapse Track sidebar/ : /Expand Track sidebar/ });
                  if (!(await toggle.count())) break;
                  await toggle.first().click();
                  await page.waitForTimeout(350);
               }
               const measure = await page.evaluate(() => {
                  const root = document.querySelector("[data-flow-root]");
                  const frame = document.querySelector("[data-flow-frame]");
                  const cell = root?.closest("[style*=container-type]");
                  return {
                     broad: root ? getComputedStyle(root as HTMLElement).getPropertyValue("--flow-broad").trim() : "?",
                     frameW: frame ? Math.round(frame.getBoundingClientRect().width) : 0,
                     cellW: cell ? Math.round((cell as HTMLElement).getBoundingClientRect().width) : 0,
                  };
               });
               expect(measure.cellW, `the measuring cell exists at ${width}`).toBeGreaterThan(0);
               const expected = Math.min(1440, measure.cellW - 64 - (measure.broad === "1" ? 0 : 328));
               expect(Math.abs(measure.frameW - expected), `frame width follows the one decision at ${width} (${sceneRoute}, sidebar ${wantSidebar})`).toBeLessThanOrEqual(2);
               const frame = page.locator("[data-flow-frame]").first();
               const card = page.locator("[data-practice-card]").first();
               await frame.scrollIntoViewIfNeeded();
               await page.waitForTimeout(450);
               if (measure.broad === "1") {
                  await expect(card, `the card steps aside at ${width} (${sceneRoute}, sidebar ${wantSidebar})`).toBeHidden();
               } else {
                  await expect(card, `the card stays at ${width} (${sceneRoute}, sidebar ${wantSidebar})`).toBeVisible();
               }
               const overlap = await page.evaluate(() => {
                  const frameEl = document.querySelector("[data-flow-frame]");
                  const cardEl = document.querySelector("[data-practice-card]");
                  if (!frameEl || !cardEl) return 0;
                  const visible = cardEl.getBoundingClientRect().width > 0 && getComputedStyle(cardEl).visibility !== "hidden" && Number(getComputedStyle(cardEl).opacity) > 0.95;
                  if (!visible) return 0;
                  const f = frameEl.getBoundingClientRect();
                  const c = cardEl.getBoundingClientRect();
                  const x = Math.min(f.right, c.right) - Math.max(f.left, c.left);
                  const y = Math.min(f.bottom, c.bottom) - Math.max(f.top, c.top);
                  return Math.max(0, x) * Math.max(0, y);
               });
               expect(overlap, `no overlap at ${width} (${sceneRoute}, sidebar ${wantSidebar})`).toBeLessThanOrEqual(1);
            }
         }
      });
   }

   test("a direct link that opens at the diagram never overlaps the card", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      // The section anchor opens the page with the diagram already on screen — before any observer
      // runs, the card must not sit over the frame. The CSS makes the hidden state the default.
      await gotoCore(page, `${broadRoute}#high-level-design`);
      await page.waitForTimeout(100);
      // The pin is vacuous if the anchor never put the diagram on screen (integrator P3): assert it first.
      const inViewport = await page.evaluate(() => {
         const frame = document.querySelector("[data-flow-frame]");
         if (!frame) return false;
         const r = frame.getBoundingClientRect();
         return r.bottom > 0 && r.top < window.innerHeight;
      });
      expect(inViewport, "the direct link really opens with the frame in the viewport").toBe(true);
      const overlap = await page.evaluate(() => {
         const frame = document.querySelector("[data-flow-frame]");
         const card = document.querySelector("[data-practice-card]");
         if (!frame || !card) return 0;
         const f = frame.getBoundingClientRect();
         const c = card.getBoundingClientRect();
         const visible = c.width > 0 && getComputedStyle(card).visibility !== "hidden" && Number(getComputedStyle(card).opacity) > 0.05;
         if (!visible) return 0;
         const x = Math.min(f.right, c.right) - Math.max(f.left, c.left);
         const y = Math.min(f.bottom, c.bottom) - Math.max(f.top, c.top);
         return Math.max(0, x) * Math.max(0, y);
      });
      expect(overlap, "no overlap even before the observer runs").toBeLessThanOrEqual(1);
   });
});

test.describe("review fixes of the e7572ed round", () => {
   test("keyboard focus on a diagram part shows the focus stroke (computed style)", async ({ page }) => {
      await page.setViewportSize({ width: 1440, height: 900 });
      // The stroke rule is universal across both lanes, and the lane switch's click would scroll the
      // diagram region — noise the pin never needed. Plain navigation.
      await page.goto(route);
      // A presentation attribute, never inline: the focus-visible stroke-width 3 rule must win. The pin
      // reads the COMPUTED width both ways — before focus it is the resting width, after keyboard focus
      // it is 3 — the first version of this pin could pass vacuously against the inline style.
      const box = page.locator("[data-flow-box]").first();
      const path = box.locator("path").first();
      const resting = await path.evaluate((el) => getComputedStyle(el).strokeWidth);
      expect(Number.parseFloat(resting), "a resting stroke width is drawn").toBeLessThan(3);
      await box.focus();
      const isFocusVisible = await box.evaluate((el) => el.matches(":focus-visible"));
      if (!isFocusVisible) {
         // Programmatic focus does not always match :focus-visible in a headless run; tabbing from the
         // page body does. Walk forward until the first box holds focus.
         await page.locator("body").click({ position: { x: 2, y: 2 } });
         for (let press = 0; press < 60; press += 1) {
            await page.keyboard.press("Tab");
            if (await box.evaluate((el) => el.matches(":focus-visible"))) break;
         }
      }
      expect(await box.evaluate((el) => el.matches(":focus-visible")), "the first part really holds keyboard focus").toBe(true);
      const focused = await path.evaluate((el) => getComputedStyle(el).strokeWidth);
      expect(Number.parseFloat(focused), "the focus stroke is visible at width 3").toBe(3);
      // Integrator review of 0d06b24: 2 to 3 px in the same colour does not distinguish focus from "lit" —
      // the ring colour must come with the width. The colour reads through --flow-focus-stroke because a
      // stylesheet rule cannot beat an inline stroke; the pin resolves var(--ring) on a probe and compares
      // computed rgb both ways.
      const colours = await path.evaluate((el) => {
         const probe = document.createElement("span");
         probe.style.color = "var(--ring)";
         document.body.appendChild(probe);
         const ring = getComputedStyle(probe).color;
         probe.remove();
         return { stroke: getComputedStyle(el).stroke, ring };
      });
      expect(colours.stroke, "the focus stroke carries the ring colour").toBe(colours.ring);
   });

   test("the view tabs' focus ring draws whole inside the scroller, at 1440 and 390", async ({ page }) => {
      // Design re-check of a7514bb: the outward ring clipped against the scroll container in both themes.
      // The inset ring must read -2 px computed, and the button's box — the ring's outer edge exactly —
      // must lie inside the scroller's visible area.
      for (const width of [1440, 390] as const) {
         await page.setViewportSize({ width, height: 900 });
         await gotoCore(page, route);
         // The first tab: at rest it sits exactly at the scroller's edge, where the outward ring lost
         // its outer half — the exact clip the design lane measured.
         const tab = page.getByRole("button", { name: "How it works" }).first();
         await tab.focus();
         expect(await tab.evaluate((el) => el === document.activeElement), "the tab really holds focus").toBe(true);
         const report = await tab.evaluate((el) => {
            const scroller = el.closest("[role='group']");
            if (!scroller) return { error: "no scroller" } as const;
            const button = el.getBoundingClientRect();
            const port = scroller.getBoundingClientRect();
            return {
               offset: getComputedStyle(el).outlineOffset,
               inside: button.left >= port.left - 0.5 && button.right <= port.right + 0.5 && button.top >= port.top - 0.5 && button.bottom <= port.bottom + 0.5,
            } as const;
         });
         if ("error" in report) throw new Error(report.error);
         expect(report.offset, `the ring is inset at ${width}`).toBe("-2px");
         expect(report.inside, `the whole ring lies inside the visible area at ${width}`).toBe(true);
      }
   });

   test("opening the sidebar at 1152 with the frame in view returns a clickable card, never a visible inert one", async ({ page }) => {
      await page.setViewportSize({ width: 1152, height: 900 });
      // Start with the sidebar folded: at 1024-1279 the card then sits beside the column and the broad
      // frame hides it. Opening the sidebar collapses the card under the title — visible again — and the
      // inert must be recomputed even though neither resize nor intersection fires (Devin Review P2).
      await page.addInitScript(() => window.localStorage.setItem("in:reader-sidebar", "closed"));
      await gotoCore(page, "/problems/catalog-e2e-flowscale");
      const frame = page.locator("[data-flow-frame]").first();
      await frame.scrollIntoViewIfNeeded();
      await page.waitForTimeout(500);
      const card = page.locator("[data-practice-card]").first();
      await expect(async () => {
         expect(await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null), "the hidden card starts inert").toBe(true);
      }).toPass({ timeout: 3000 });
      const expander = page.getByRole("button", { name: /Expand Track sidebar/ });
      await expander.first().click();
      await expect(card, "the card is visible again with the sidebar open").toBeVisible();
      await expect(async () => {
         expect(await card.evaluate((el) => (el as HTMLElement).inert || el.closest("[inert]") !== null), "a visible card is never inert").toBe(false);
      }).toPass({ timeout: 3000 });
   });
});

test.describe("full screen scrolls to the lit parts", () => {
   test.use({ hasTouch: true, isMobile: true });

   test("on a sideways phone the scroll correction reaches a deep step's far-right lit parts", async ({ page }) => {
      // Integrator review of 0d06b24: the first-step pin passed even with the inverted rotation mapping,
      // because step one's lit parts cluster near the start. This pin opens at 100 % (the default zoom),
      // advances Next twice into the drawing, and demands both evidence that a correction happened (the
      // scroll moved off zero) and the corrected result (a lit part inside the visible area). With the
      // inverted mapping the part moves further out — measured (-680, 1100) in a turned 380 x 800 box —
      // so the inside assertion fails on the wrong sign.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, "/problems/catalog-e2e-flowscale");
      // The broad flowscale drawing overflows the turned visible area at 100 %, so a correction is
      // genuinely needed — the small interaction figure fits whole and could never exercise the mapping.
      // The step controls live in the page's walkthrough row, not inside the dialog, so Next walks the
      // page before full screen opens — the dialog then opens AT the deep step, which is the state under
      // test: lit parts far right and low in the wide drawing, at the default 100 % zoom.
      // The exact-name buttons of the walkthrough figure — the same selectors the other walkthrough pins
      // use; the page's smaller embedded figures carry different accessible names.
      const nextOnPage = page.getByRole("button", { name: "Next" });
      await nextOnPage.click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(async () => {
         expect(await dialog.getAttribute("data-flow-sideways"), "sideways active").not.toBeNull();
      }).toPass({ timeout: 5000 });
      await expect(async () => {
         const report = await page.evaluate(() => {
            const container = document.querySelector("[data-flow-dialog] .overflow-auto");
            if (!container) return { error: "no container" } as const;
            const area = container.getBoundingClientRect();
            const lit = Array.from(container.querySelectorAll("[data-flow-box][data-lit]")).map((el) => el.getBoundingClientRect());
            if (lit.length === 0) return { error: "no lit parts" } as const;
            const inside = (r: DOMRect) => r.left >= area.left - 2 && r.right <= area.right + 2 && r.top >= area.top - 2 && r.bottom <= area.bottom + 2;
            return {
               total: lit.length,
               insideCount: lit.filter(inside).length,
               firstInside: inside(lit[0]),
               scrollLeft: container.scrollLeft,
               scrollTop: container.scrollTop,
            } as const;
         });
         if ("error" in report) throw new Error(report.error);
         expect(Math.abs(report.scrollLeft) + Math.abs(report.scrollTop), `a correction really happened at this step (scroll ${report.scrollLeft},${report.scrollTop})`).toBeGreaterThan(0);
         const ok = report.insideCount === report.total || report.firstInside;
         expect(ok, `lit visible after the correction: ${report.insideCount} of ${report.total}, first ${report.firstInside}`).toBe(true);
      }).toPass({ timeout: 5000 });
   });
   const litReport = () => {
      const container = document.querySelector("[data-flow-dialog] .overflow-auto");
      if (!container) return { error: "no container" } as const;
      const area = container.getBoundingClientRect();
      const lit = Array.from(container.querySelectorAll("[data-flow-box][data-lit]")).map((el) => el.getBoundingClientRect());
      if (lit.length === 0) return { error: "no lit parts" } as const;
      const inside = (r: DOMRect) => r.left >= area.left - 2 && r.right <= area.right + 2 && r.top >= area.top - 2 && r.bottom <= area.bottom + 2;
      return {
         total: lit.length,
         insideCount: lit.filter(inside).length,
         firstInside: inside(lit[0]),
         scrollLeft: container.scrollLeft,
         scrollTop: container.scrollTop,
      } as const;
   };

   test("a rotation to landscape while the dialog is open re-scrolls to the lit parts", async ({ page }) => {
      // Integrator order on a7514bb: the correction must run again when the box changes — after a real
      // rotation the sideways transform drops out and the old sideways scroll offsets point at nothing.
      await page.setViewportSize({ width: 390, height: 844 });
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, "/problems/catalog-e2e-flowscale");
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(async () => {
         expect(await dialog.getAttribute("data-flow-sideways"), "sideways active while upright").not.toBeNull();
      }).toPass({ timeout: 5000 });
      // The reader turns the phone: the portrait media query stops matching. The sideways attribute stays
      // set, so a correction that trusted the attribute alone would swap the axes in a natural box.
      await page.evaluate(() => document.exitFullscreen?.().catch?.(() => {}));
      await page.setViewportSize({ width: 844, height: 390 });
      await expect(async () => {
         const report = await page.evaluate(litReport);
         if ("error" in report) throw new Error(report.error);
         const ok = report.insideCount === report.total || report.firstInside;
         expect(ok, `lit visible after the rotation: ${report.insideCount} of ${report.total}, first ${report.firstInside} (scroll ${report.scrollLeft},${report.scrollTop})`).toBe(true);
      }).toPass({ timeout: 5000 });
   });

   test("full screen opened directly in landscape scrolls to the lit parts", async ({ page }) => {
      // The same integrator order, second half: the phone is already landscape when the dialog opens —
      // the sideways state never applies, the correction must still land on the lit parts.
      await page.setViewportSize({ width: 844, height: 390 });
      await page.addInitScript(() => {
         Object.defineProperty(screen.orientation, "lock", { value: () => Promise.reject(new DOMException("lock not allowed", "NotAllowedError")) });
      });
      await gotoCore(page, "/problems/catalog-e2e-flowscale");
      await page.getByRole("button", { name: "Next" }).click();
      await expect(page.getByText("Step 2 of 2", { exact: true })).toBeVisible();
      await page.getByRole("button", { name: "Full screen" }).click();
      const dialog = page.getByRole("dialog");
      await expect(dialog).toBeVisible();
      await expect(async () => {
         const report = await page.evaluate(litReport);
         if ("error" in report) throw new Error(report.error);
         const ok = report.insideCount === report.total || report.firstInside;
         expect(ok, `lit visible in direct landscape: ${report.insideCount} of ${report.total}, first ${report.firstInside} (scroll ${report.scrollLeft},${report.scrollTop})`).toBe(true);
      }).toPass({ timeout: 5000 });
   });
});

test("the diagram's selected view never bleeds into the next Problem on client navigation", async ({ page }) => {
   // Devin Review on e7572ed: React can keep a component instance alive across a dynamic-route navigation,
   // so a selection made on one Problem could survive onto the next. Both fixture Problems sit in the
   // Track sidebar, giving a real client navigation between them.
   await page.setViewportSize({ width: 1440, height: 900 });
   await gotoCore(page, route);
   const box = page.locator("[data-flow-box]").first();
   await box.click();
   await expect(box, "the click really selects the part").toHaveAttribute("aria-pressed", "true");
   await page.getByRole("link", { name: /Flow Scale Fixture Problem/ }).first().click();
   await page.waitForURL("**/problems/catalog-e2e-flowscale");
   await expect(page.locator("[data-flow-root]").first(), "the second problem's diagram renders").toBeVisible();
   const pressed = await page.locator("[data-flow-box][aria-pressed='true']").count();
   expect(pressed, "no part stays selected on the second problem").toBe(0);
});
