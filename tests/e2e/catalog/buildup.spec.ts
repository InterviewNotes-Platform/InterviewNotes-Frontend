import { canonical, expect, test } from "./harness";

// RD-1 §4: the build-up view of the flow diagram — one more view, never a separate widget. The synthetic
// interaction fixture carries a requirement_map (FR-1 alpha+beta, FR-2 gamma), so the switch appears.

const route = canonical("problem.catalog-e2e-interaction");

test.beforeEach(async ({ page }) => {
   await page.addInitScript(() => {
      try {
         window.localStorage.removeItem("in-predict");
         window.localStorage.setItem("in-depth", "reference");
      } catch {}
   });
});

test("the switch shows only with a requirement_map and defaults to Build it up", async ({ page }) => {
   await page.goto(route);
   const lanes = page.locator("[data-flow-lanes]").first();
   await expect(lanes).toBeVisible();
   const buildup = lanes.getByRole("button", { name: "Build it up" });
   const follow = lanes.getByRole("button", { name: "Follow a request" });
   await expect(buildup).toHaveAttribute("aria-pressed", "true");
   await expect(follow).toHaveAttribute("aria-pressed", "false");
   // The header carries the build-up kicker.
   await expect(page.getByText(/Build the design/).first()).toBeVisible();
   await expect(page.getByText(/Step 1 of \d+, \d+ of \d+ parts/).first()).toBeVisible();
   // The author's trace note sits under the requirement sentence.
   await expect(page.getByText(/trace note/i).first()).toBeVisible();
   // The choice is not stored: switching to Follow a request and reloading returns to Build it up.
   await follow.click();
   await expect(follow).toHaveAttribute("aria-pressed", "true");
   await page.reload();
   await expect(lanes.getByRole("button", { name: "Build it up" })).toHaveAttribute("aria-pressed", "true");
});

test("the box states hold: later parts dashed and silent, this step's parts marked new", async ({ page }) => {
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   // Step 1 shows FR-1's parts (alpha, beta) plus actors; gamma is still to come.
   const placeholders = page.locator("[data-flow-box-placeholder]");
   await expect(placeholders.first()).toBeAttached();
   expect(await placeholders.count(), "at least one later part keeps its space").toBeGreaterThan(0);
   // Placeholders are aria-hidden and carry no readable label.
   const first = placeholders.first();
   await expect(first).toHaveAttribute("aria-hidden", "true");
   expect(await first.textContent(), "no text in a later part").toBe("");
   // The new pill marks this step's parts.
   const pills = page.locator("[data-flow-new-pill]");
   expect(await pills.count(), "step 1 adds new parts").toBeGreaterThan(0);
   // Advancing to the last step leaves nothing dashed.
   const end = page.locator("[data-flow-root]").first();
   await end.focus();
   await page.keyboard.press("End");
   await page.waitForTimeout(300);
   expect(await page.locator("[data-flow-box-placeholder]").count(), "the end state has no later parts").toBe(0);
});

test("keyboard: Right advances, Left returns, Home and End jump, the announcement names the step", async ({ page }) => {
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   const root = page.locator("[data-flow-root]").first();
   await root.focus();
   await page.keyboard.press("ArrowRight");
   await expect(page.getByText(/Step 2 of \d+/).first()).toBeVisible();
   // The polite announcement follows the exact shape.
   await expect(page.getByText(/Step 2 of \d+, FR-2.*\d+ parts? added/).first()).toBeAttached();
   await page.keyboard.press("ArrowLeft");
   await expect(page.getByText(/Step 1 of \d+/).first()).toBeVisible();
   await page.keyboard.press("End");
   // End is the all-parts view (RD-1 §4 [KEYS]): no step kicker, and not one dashed space left — every part stands.
   await expect.poll(async () => page.locator("[data-flow-box-placeholder]").count()).toBe(0);
   expect(await page.locator("[data-flow-box]").count()).toBeGreaterThan(0);
   await page.keyboard.press("Home");
   await expect(page.getByText(/Step 1 of \d+/).first()).toBeVisible();
});

test("the prediction box asks about the next step and the words land above the connections", async ({ page }) => {
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   const box = page.locator("[data-flow-predict]");
   await expect(box).toBeVisible();
   await expect(box.getByText(/What would you add to the picture\?/)).toBeVisible();
   await box.getByRole("textbox").fill("a cache in front of gamma");
   await box.getByRole("button", { name: /Show step 2/ }).click();
   // After the reveal the learner's words stand above the new connections, inside the step view.
   const words = page.locator("[data-flow-prediction-yours]");
   await expect(words).toBeVisible();
   await expect(words.getByText("a cache in front of gamma")).toBeVisible();
   const order = await page.evaluate(() => {
      const wordsEl = document.querySelector("[data-flow-prediction-yours]");
      const movesEl = document.querySelector("[data-flow-what-moves]");
      if (!wordsEl || !movesEl) return "missing";
      return wordsEl.compareDocumentPosition(movesEl) & Node.DOCUMENT_POSITION_FOLLOWING ? "words-first" : "words-after";
   });
   expect(order, "the words stand above the connections details").toBe("words-first");
   // The switch is present and stored default on.
   await expect(page.getByRole("switch", { name: /Ask me to predict before each step/ })).toHaveAttribute("aria-checked", "true");
   // Nothing is stored beyond the switch: the words never reach localStorage.
   const stored = await page.evaluate(() => Object.keys(window.localStorage).filter((k) => k.includes("predict")));
   expect(stored.every((k) => k === "in-predict"), "nothing but the switch preference is ever stored").toBe(true);
});

test("steps as text renders server-side under the diagram", async ({ page }) => {
   await page.goto(route);
   await expect(page.getByText(/FR-1/).first()).toBeVisible();
   // The derivation line shape: '{id}, {title}. Adds {labels}. Why: {trace}'.
   await expect(page.getByText(/Why: Synthetic trace for FR-1\./).first()).toBeVisible();
});

test("phone below 640 compresses to the parts-so-far sentence and the marked list", async ({ page }) => {
   await page.setViewportSize({ width: 390, height: 844 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   await expect(page.getByText(/\d+ of \d+ parts so far, \d+ new/).first()).toBeVisible();
   // New parts are marked in the ordered list.
   await expect(page.locator("[data-flow-narrow] li", { hasText: "— new" }).first()).toBeVisible();
});

test("the extras mode never leaks into the build-up lane: transport, dots and count follow the build-up steps", async ({ page }) => {
   await page.goto(route);
   // Choose What if in the request lane first — the extras control then disappears in the build-up lane,
   // but the choice lingers in state. Nothing in the build-up lane may follow it.
   await page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Follow a request" }).click();
   const whatif = page.getByRole("group", { name: "Diagram views" }).getByRole("button", { name: "What if…" });
   await expect(whatif).toBeVisible();
   await whatif.click();
   // sanity: the transport really is gone in the request lane's what-if mode before the lane switch
   await expect(page.getByRole("button", { name: "Next" })).toHaveCount(0);
   await page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Build it up" }).click();
   // The transport stands: Previous, Next and Play are all there.
   await expect(page.getByRole("button", { name: "Previous" }).first()).toBeVisible();
   await expect(page.getByRole("button", { name: "Next" }).first()).toBeVisible();
   await expect(page.getByRole("button", { name: "Play" }).first()).toBeVisible();
   // The step dots count the build-up steps, not the request walkthrough's.
   const kicker = await page.getByText(/Step 1 of (\d+)/).first().innerText();
   const total = Number(/Step 1 of (\d+)/.exec(kicker)?.[1]);
   const dots = page.locator("[role='group'][aria-label='Steps'] button");
   await expect(dots).toHaveCount(total);
   // And the request answer never surfaces: the header reads the build-up kicker.
   await expect(page.getByText(/Build the design/).first()).toBeVisible();
});
