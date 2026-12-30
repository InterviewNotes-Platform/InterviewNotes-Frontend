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

test("steps as text is closed behind its button with scripting, always there without it and in print", async ({ page }) => {
   // RD-1 §5 (the design review of the first head): closed by default WITH JavaScript, but the text is the
   // server HTML either way — the no-scripting read and print keep it whole.
   await page.goto(route);
   const body = page.locator("[data-buildup-text-body]").first();
   await expect(body).toBeAttached();
   await expect(body).toBeHidden();
   const toggle = page.getByRole("button", { name: "Steps as text" });
   await expect(toggle).toHaveAttribute("aria-expanded", "false");
   // The 44 px target.
   const box = await toggle.boundingBox();
   expect(box?.height ?? 0, "the disclosure button is a full-height target").toBeGreaterThanOrEqual(44);
   await toggle.click();
   await expect(toggle).toHaveAttribute("aria-expanded", "true");
   await expect(body).toBeVisible();
   // The derivation line shape: '{id}, {title}. Adds {labels}. Why: {trace}'.
   await expect(body.getByText(/Why: Synthetic trace for FR-1\./).first()).toBeVisible();
   // Print re-opens it: the print stylesheet's rule beats the scripting one.
   await page.emulateMedia({ media: "print" });
   await expect(body).toBeVisible();
   await page.emulateMedia({ media: "screen" });
});

test("steps as text renders whole without JavaScript", async ({ browser }) => {
   const context = await browser.newContext({ javaScriptEnabled: false });
   const page = await context.newPage();
   await page.goto(route);
   await expect(page.locator("[data-buildup-text-body]").first()).toBeVisible();
   await expect(page.getByText(/Why: Synthetic trace for FR-1\./).first()).toBeVisible();
   await context.close();
});

test("steps as text follows the lane: build-up rows in Build it up, request rows in Follow a request", async ({ page }) => {
   await page.goto(route);
   const toggle = page.getByRole("button", { name: "Steps as text" });
   await expect(toggle).toBeVisible();
   await page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Follow a request" }).click();
   // The build-up derivation is hidden, and the same disclosure now carries the active request scenario.
   await expect(page.locator("[data-flow-root] ~ [data-buildup-text]")).toBeHidden();
   await expect(toggle).toBeVisible();
   await toggle.click();
   const body = page.locator("[data-flow-root] [data-buildup-text-body]").first();
   await expect(body).toBeVisible();
   await expect(body.getByText("Synthetic request admitted.")).toBeVisible();
   await expect(body.getByText("The synthetic alpha client sends a request the beta admission accepts.")).toBeVisible();
   await expect(body.getByText(/Why: Synthetic trace for FR-1\./)).toHaveCount(0);
   await page.getByRole("group", { name: "Diagram views" }).getByRole("button", { name: "When something breaks" }).click();
   await expect(body.getByText("The gamma store stops accepting synthetic writes.")).toBeVisible();
   await expect(body.getByText("The synthetic alpha client sends a request the beta admission accepts.")).toHaveCount(0);
   await page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Build it up" }).click();
   await expect(page.getByRole("button", { name: "Steps as text" })).toBeVisible();
});

test("print keeps the build-up and request ordered text after lane and What-if changes", async ({ page }) => {
   await page.goto(route);
   const external = page.locator("[data-flow-root] ~ [data-buildup-text]");
   await page.locator("[data-flow-lanes]").first().getByRole("button", { name: "Follow a request" }).click();
   await expect(external).toBeHidden();
   const requestBody = page.locator("[data-flow-root] [data-buildup-text-body]").first();
   await expect(requestBody).toBeHidden();
   await page.emulateMedia({ media: "print" });
   await expect(external).toBeVisible();
   await expect(external.locator("[data-buildup-text-body]")).toBeVisible();
   await expect(requestBody).toBeVisible();
   await page.emulateMedia({ media: "screen" });

   await page.getByRole("group", { name: "Diagram views" }).getByRole("button", { name: "What if…" }).click();
   const printRequest = page.locator("[data-flow-print-request-text]");
   await expect(printRequest).toBeHidden();
   await page.emulateMedia({ media: "print" });
   await expect(printRequest).toBeVisible();
   await expect(printRequest.getByText("The synthetic alpha client sends a request the beta admission accepts.")).toBeVisible();
   await page.emulateMedia({ media: "screen" });
});

test("selecting a part in the build-up lane keeps the step and highlights the part", async ({ page }) => {
   // Integrator review of the first head: the part view hid every line and lit nothing, because the lane
   // filled its visibility and lit sets only for step views. The kept step — visible parts, lines and
   // placeholders — must hold, with the selected part lit inside it.
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   const linesBefore = await page.locator("[data-flow-diagram] path").count();
   const alpha = page.locator('[data-flow-box][data-flow-node="alpha"]').first();
   await alpha.click();
   // The step is kept: gamma's space is still dashed. The header is the part's own, exactly as in Follow a
   // request — the page says "select any part to see what it does", so the part's description must arrive
   // (the design re-check; the first repair wrongly kept the step header here).
   await expect(page.locator("[data-flow-box-placeholder]").first()).toBeAttached();
   await expect(page.getByText(/^Part$/).first()).toBeVisible();
   await expect(page.getByText(/Build the design/).first()).toBeHidden();
   // And the step's trace note does not follow into it: the note is about the step's own parts, never the
   // selected one (the one-line re-check).
   expect(await page.getByText(/trace note/).count(), "no trace note in the part view").toBe(0);
   // The selected part is lit, and lines are still drawn — never the empty view of the first head.
   await expect(alpha).toHaveAttribute("data-lit", "");
   // A selection can only add ink (the active line's chevron), never remove it — the first head's defect
   // was every line dropping out.
   expect(await page.locator("[data-flow-diagram] path").count(), "lines stay drawn with a part selected").toBeGreaterThanOrEqual(linesBefore);
   expect(linesBefore, "the step draws lines at all").toBeGreaterThan(0);
});

test("selecting a not-yet-built part reveals it as a real box, and a decision carries its own header", async ({ page }) => {
   // The design re-check: the selection reveals like the requirement highlight — even from a step where the
   // part is still to come, the box is real, lit and labelled, never the empty dashed shell.
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   // Show all parts first — the exact path the re-check walked — then select the still-to-come gamma.
   const root = page.locator("[data-flow-root]").first();
   await root.focus();
   await page.keyboard.press("End");
   await page.waitForTimeout(300);
   const gamma = page.locator('[data-flow-box][data-flow-node="gamma"]').first();
   await gamma.click();
   // The part view keeps gamma real and lit — never back to the empty dashed box of the re-check.
   await expect(gamma).toBeAttached();
   await expect(gamma).toHaveAttribute("data-lit", "");
   await expect(gamma).toHaveAttribute("aria-label", /gamma/i);
   // The header is the part's own: the word Part as the kicker, never the step's build-up header.
   await expect(page.getByText(/^Part$/).first()).toBeVisible();
   await expect(page.getByText(/Build the design/).first()).toBeHidden();
   // A decision carries the decision header the same way: kicker "Key decision", never the step's header.
   await page.getByRole("button", { name: "Synthetic admission control" }).first().click();
   await expect(page.getByText(/^Key decision$/).first()).toBeVisible();
   await expect(page.getByText(/Build the design/).first()).toBeHidden();
   // Closing the view returns to the step it came from.
   await page.getByRole("button", { name: "Synthetic admission control" }).first().click();
   await expect(page.getByText(/Step 1 of \d+/).first()).toBeVisible();
});

test("a requirement highlight reveals its still-to-come parts, lit and reachable; clearing reverts", async ({ page }) => {
   // The design ruling: the reader's choice wins over the build order. FR-2's gamma is still to come at
   // step 1 — choosing FR-2 in the prose draws it as a real box, labelled, lit, without the new pill.
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   // Before: gamma keeps its space dashed.
   await expect(page.locator("[data-flow-box-placeholder]").first()).toBeAttached();
   expect(await page.locator('[data-flow-box][data-flow-node="gamma"]').count(), "gamma is not a real box yet").toBe(0);
   // FR-2's own row — FR-1's parts are already built at step 1, so only FR-2 exercises the reveal.
   const fr2Row = page.locator("li", { hasText: "FR-2" }).first();
   const highlight = fr2Row.getByRole("button", { name: /Highlight in the diagram/ });
   await highlight.click();
   const gamma = page.locator('[data-flow-box][data-flow-node="gamma"]').first();
   await expect(gamma).toBeAttached();
   await expect(gamma).toHaveAttribute("data-lit", "");
   // Labelled — never the no-text placeholder — and without the new pill.
   await expect(gamma).toHaveAttribute("aria-label", /gamma/i);
   expect(await gamma.locator("[data-flow-new-pill]").count(), "a revealed part never carries the pill").toBe(0);
   // Reachable by keyboard: focus lands.
   await gamma.focus();
   expect(await gamma.evaluate((el) => el === document.activeElement), "the revealed part takes focus").toBe(true);
   // The step, its header and the counts do not change.
   await expect(page.getByText(/Step 1 of \d+/).first()).toBeVisible();
   // Clearing puts gamma back to dashed.
   await fr2Row.getByRole("button", { name: /Clear highlight/ }).click();
   expect(await page.locator('[data-flow-box][data-flow-node="gamma"]').count(), "clearing reverts the reveal").toBe(0);
   await expect(page.locator("[data-flow-box-placeholder]").first()).toBeAttached();
});

test("lines the build-up lane draws carry arrowheads, and the switch shows its state", async ({ page }) => {
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   // Built lines use the all-parts look: more than one path per edge — the line plus its chevron.
   const arrowed = await page.evaluate(() => {
      const paths = [...document.querySelectorAll("[data-flow-diagram] g[aria-hidden]")];
      return paths.some((g) => g.querySelectorAll("path").length >= 2);
   });
   expect(arrowed, "built lines carry arrowheads in the build-up lane").toBe(true);
   // The prediction switch is visibly a switch: the track element exists inside it.
   const switchButton = page.getByRole("switch", { name: /Ask me to predict before each step/ });
   await expect(switchButton).toBeVisible();
   expect(await switchButton.locator("span").count(), "the switch carries its visible track and thumb").toBeGreaterThan(0);
});

test("phone below 640 compresses to the parts-so-far sentence and the marked list without SVG instructions", async ({ page }) => {
   await page.setViewportSize({ width: 390, height: 844 });
   await page.goto(route);
   await expect(page.locator("[data-flow-lanes]").first()).toBeVisible();
   await expect(page.getByText(/\d+ of \d+ parts so far, \d+ new/).first()).toBeVisible();
   // New parts are marked in the ordered list.
   await expect(page.locator("[data-flow-narrow] li", { hasText: "— new" }).first()).toBeVisible();
   // The list replaces the drawing here, so the SVG-only selection instruction is not shown.
   await expect(page.getByText("Select any part to see what it does.")).toBeHidden();
   await expect(page.locator("[data-flow-narrow] ol")).toHaveCSS("padding-left", "28px");
});

test("the SVG selection instruction remains on the wide diagram", async ({ page }) => {
   await page.setViewportSize({ width: 1440, height: 900 });
   await page.goto(route);
   await expect(page.getByText("Select any part to see what it does.")).toBeVisible();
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
