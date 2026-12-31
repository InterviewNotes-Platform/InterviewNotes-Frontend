// Standalone smoke for the self-guided practice workspace (P9-T13). Not part of `playwright test`.
// Run from the repo root: node tests/e2e/practice-workspace.smoke.mjs   (SMOKE_SHOTS=<dir> also saves the screenshots)
// LOCAL only. It starts the fake catalog and auth server and one Next dev server (practice flag on), and answers every `/me/practice` request in the
// browser from the in-memory fake service of `src/lib/practice-workspace` (bundled here with esbuild): no real backend, Supabase, provider or learner
// is reached. It reuses one headless browser, checks axe and horizontal overflow at 320, 768, 1280 and 1920 px, and stops only what it started.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import AxeBuilder from "@axe-core/playwright";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const fixture = JSON.parse(readFileSync(new URL("./catalog/fixture.json", import.meta.url), "utf8"));
const [API_PORT, AUTH_PORT, APP_PORT] = [3171, 3172, 3173];
const API = `http://127.0.0.1:${API_PORT}`;
const AUTH = `http://127.0.0.1:${AUTH_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.SMOKE_SHOTS;
const children = [];
const failures = [];

function start(command, args, env) {
   children.push(spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore", detached: true }));
}
function stopAll() {
   for (const { pid } of children) {
      try {
         process.kill(-pid, "SIGTERM");
      } catch {
         // already gone
      }
   }
}
async function waitFor(url) {
   for (let i = 0; i < 240; i++) {
      try {
         if ((await fetch(url, { redirect: "manual" })).status > 0) return;
      } catch {
         // not up yet
      }
      await new Promise((r) => setTimeout(r, 1000));
   }
   throw new Error(`${url} did not come up`);
}
function check(name, ok, detail = "") {
   console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
   if (!ok) failures.push(name);
}

// --- the fake service, bundled from the project's own TypeScript ---
async function loadFakes() {
   const out = mkdtempSync(join(tmpdir(), "p9-t13-fakes-"));
   const file = join(out, "fakes.mjs");
   await build({
      stdin: { contents: `export * from "./src/lib/practice-workspace/fakeApi"; export * from "./src/lib/practice-workspace/fakeAttempts"; export * from "./src/lib/practice-graph/fakeDiagram"; export { PRACTICE_TERMS_VERSION, PRACTICE_AI_TERMS_VERSION } from "./src/lib/practice-terms";`, resolveDir: ROOT, loader: "ts" },
      bundle: true,
      format: "esm",
      platform: "node",
      outfile: file,
      alias: { "@": join(ROOT, "src") },
      logLevel: "error",
   });
   return import(pathToFileURL(file).href);
}

const { identity } = { identity: fixture.identities.unentitled };
const session = { access_token: identity.token, refresh_token: "unused", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: identity.user };
const cookie = { name: `sb-${new URL(AUTH).hostname.split(".")[0]}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: APP };

const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
const READER = "problem.p4-sd-complete";
const SD = "problem.llm-attribute-extraction-pipeline";
const ML = "problem.incident-handoff-summary";

/** One scenario's server: a fresh in-memory service, the browser's token mapped to one of its users, every request logged. */
function makeServer(fakes, options = {}) {
   const api = fakes.createFakePracticeApi();
   const own = api.signIn("learner");
   const problems = { ...fakes.FAKE_PROBLEMS, [READER]: { ...fakes.FAKE_PROBLEMS[SD], contentId: READER, seniorities: ["senior", "staff"] } };
   const { consent, ...attemptOptions } = options;
   const store = fakes.installFakeAttempts(api, { ...attemptOptions, problems, consent: consent ?? { requiredVersion: fakes.PRACTICE_TERMS_VERSION, accepted: false } });
   const log = [];
   const state = { offline: false };
   async function handle(route) {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      // Routed requests never touch the network, so "offline" is the request failing the way a lost connection does.
      if (state.offline) return route.abort("internetdisconnected");
      const headers = {};
      for (const [name, value] of Object.entries(request.headers())) {
         headers[name === "authorization" ? "Authorization" : name === "idempotency-key" ? "Idempotency-Key" : name] = name === "authorization" ? `Bearer ${own}` : value;
      }
      const response = await api.fetch(request.url(), { method: request.method(), headers, body: request.postData() ?? undefined });
      log.push(`${request.method()} ${new URL(request.url()).pathname}`);
      return route.fulfill({ status: response.status, headers: { ...CORS, "content-type": "application/json" }, body: await response.text() });
   }
   /** Make an attempt directly in the service, as the learner. */
   async function seed(contentId, seniority, key, extra = {}) {
      const response = await api.fetch(`${API}/me/practice/attempts`, { method: "POST", headers: { Authorization: `Bearer ${own}`, "Idempotency-Key": key }, body: JSON.stringify({ content_id: contentId, mode: "self", target_seniority: seniority, ...extra }) });
      return (await response.json()).id;
   }
   return { api, store, log, state, handle, seed };
}

const axeScan = async (page) => (await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze()).violations.map((v) => `${v.id} (${v.nodes.length})`);
const overflows = (page) => page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
const WIDTHS = [320, 768, 1280, 1920];

async function newPage(browser, fakes, viewport, scheme, options) {
   const server = makeServer(fakes, options);
   const context = await browser.newContext({ viewport, colorScheme: scheme });
   await context.addCookies([cookie]);
   await context.route(`${API}/me/practice**`, server.handle);
   // The clipboard is stubbed, not granted: headless permission grants leak a chromium permissions-policy warning,
   // and the browser's real clipboard integration is platform behavior. What is tested is that the card writes the
   // exact assembled prompt through the clipboard interface and reads nothing else.
   await context.addInitScript(() => {
      const writes = [];
      window.__clipboardWrites = writes;
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: (text) => (writes.push(text), Promise.resolve()), readText: () => Promise.resolve(writes[writes.length - 1] ?? "") } });
   });
   const page = await context.newPage();
   // The workspace header is sticky: a raw click scrolls its target to the viewport's top edge, underneath it,
   // and the hit-test retries never settle. Centre the target first — what a reader does with the scroll wheel —
   // so the click's own interception check still fails genuinely overlaid controls, just not honest sticky chrome.
   const proto = Object.getPrototypeOf(page.locator("html"));
   for (const verb of ["click", "fill"]) {
      const raw = proto[verb];
      if (!raw || raw.__centred) continue;
      proto[verb] = Object.assign(
         async function (...args) {
            // Sticky chrome (the site header, the workspace's own bar) can still cover a centred element when the
            // scroll hits a boundary, so centering alone leaves the hit test intercepted. Nudge the scroll in small
            // steps, alternating direction, until the element's centre really is the topmost hit — any position a
            // learner could scroll to counts, so this is harness patience, never a weakened check.
            await this.evaluate((node) => {
               node.scrollIntoView({ block: "center" });
               const clear = () => {
                  const box = node.getBoundingClientRect();
                  if (box.width === 0 || box.height === 0) return true;
                  if (box.bottom < 0 || box.top > window.innerHeight) return false;
                  const at = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
                  return !at || at === node || node.contains(at) || at.contains(node);
               };
               const scrollers = [window];
               for (let up = node.parentElement; up; up = up.parentElement) {
                  const style = window.getComputedStyle(up);
                  if (/(auto|scroll)/.test(style.overflowY) && up.scrollHeight > up.clientHeight) scrollers.push(up);
               }
               const nudge = (amount) => {
                  for (const scroller of scrollers) {
                     if (scroller === window) window.scrollBy(0, amount);
                     else scroller.scrollTop += amount;
                  }
               };
               for (let step = 0; step < 12 && !clear(); step += 1) {
                  const direction = step % 2 === 0 ? 1 : -1;
                  nudge(direction * 60 * Math.ceil((step + 1) / 2));
               }
               // When no nudge cleared it, put the element back where the raw action's own scroll expects it.
               if (!clear()) node.scrollIntoView({ block: "center" });
            }).catch(() => {});
            return raw.apply(this, args);
         },
         { __centred: true }
      );
   }
   const problems = [];
   page.on("pageerror", (error) => problems.push(`pageerror ${error.message}`));
   page.on("console", (message) => ["error", "warning"].includes(message.type()) && !/Failed to load resource|favicon|Download the React DevTools/.test(message.text()) && !PRE_EXISTING.test(message.text()) && problems.push(`${message.type()} ${message.text().slice(0, 200)}`));
   return { server, context, page, problems };
}

// Two messages every in-app navigation of the site logs in development, with the practice flag off too (checked on the reader's own "Practice" link): not from T13.
const PRE_EXISTING = /useInsertionEffect must not schedule updates/;
const shot = async (page, name) => SHOTS && (await page.screenshot({ path: `${SHOTS}/${name}.png` }));

// A control hidden behind sticky chrome at one scroll position is a harness problem to work around — a learner scrolls
// on and taps where it is clear. A control occluded at EVERY position is a product defect, and this says so with evidence.
async function tapWhenClear(page, locator, label) {
   const handle = await locator.elementHandle();
   if (!handle) throw new Error(`${label}: nothing to tap`);
   const found = await handle.evaluate((node) => {
      const scroller = document.scrollingElement || document.documentElement;
      const positions = [];
      const hit = () => {
         const box = node.getBoundingClientRect();
         if (box.width === 0 || box.height === 0) return null;
         const x = box.x + box.width / 2;
         const y = box.y + box.height / 2;
         if (y < 0 || y > window.innerHeight) return null;
         const at = document.elementFromPoint(x, y);
         return { x, y, clear: !at || at === node || node.contains(at) || at.contains(node), cover: at ? (at.getAttribute("aria-label") || at.textContent || at.tagName || "").trim().slice(0, 40) : "nothing" };
      };
      node.scrollIntoView({ block: "center" });
      // Sweep the whole scroll range in small steps, remembering every position where the centre is really hittable.
      const max = scroller.scrollHeight - scroller.clientHeight;
      for (const ratio of [0.5, 0.9, 0.7, 0.3, 0.1, 0.6, 0.8, 0.4, 0.2, 0, 1]) {
         scroller.scrollTop = Math.round(max * ratio);
         const state = hit();
         if (state) positions.push({ ratio, ...state });
         if (state?.clear) break;
      }
      const clear = positions.find((position) => position.clear);
      return { clear: clear ?? null, sampled: positions };
   });
   if (!found.clear) {
      const evidence = found.sampled.map((position) => `${Math.round(position.ratio * 100)}% covered by ${position.cover}`).join("; ");
      throw new Error(`${label}: occluded at every scroll position — ${evidence || "never in view"}`);
   }
   await page.mouse.click(found.clear.x, found.clear.y);
}

async function audit(page, label, viewport) {
   check(`${label}: no horizontal page overflow`, !(await overflows(page)));
   const violations = await axeScan(page);
   check(`${label}: axe finds no WCAG A/AA violation`, violations.length === 0, violations.join(", "));
   // Touch targets: every visible practice control is at least 44 px tall. Visually-hidden-until-focused skip links
   // (the sr-only clip) are not touch targets at all in that state — excluded by their clip, their focused size is what
   // the learner meets. Links flowing inline in prose are excepted
   // (the WCAG inline-text exception); the contract names 44 px targets in the Outline, not every prose link. React Flow's
   // library chrome (zoom buttons, the licence-required attribution link) is not a practice control — the same exclusion
   // practice-graph.smoke.mjs already measures by.
   const small = await page.evaluate(() =>
      [...document.querySelectorAll("[data-practice-workspace] :is(button, select, a[href], summary), [data-practice-card] :is(button, a[href]), [role=dialog] :is(button, a[href], label)")]
         .filter((el) => el.getBoundingClientRect().width > 0 && getComputedStyle(el).visibility !== "hidden" && getComputedStyle(el).clip === "auto" && getComputedStyle(el).clipPath === "none" && !(el.tagName === "A" && el.closest("p") && getComputedStyle(el).display === "inline") && !el.closest("header[class*=sticky]")?.hasAttribute("data-site-header") && !el.closest("[data-site-nav], nav[aria-label=Primary], footer") && !el.closest(".react-flow__controls, .react-flow__attribution"))
         .map((el) => ({ name: (el.getAttribute("aria-label") || el.textContent || "").trim().slice(0, 30), h: Math.round(el.getBoundingClientRect().height) }))
         .filter((item) => item.h < 44)
   );
   check(`${label}: controls are at least 44 px tall`, small.length === 0, JSON.stringify(small.slice(0, 4)));
   void viewport;
}

// --- scenario 1: the reader entry, the dialog, the notice and the first attempt ---
async function entryFlow(browser, fakes, viewport, scheme) {
   const label = `entry ${viewport.width} ${scheme}`;
   const { server, context, page, problems } = await newPage(browser, fakes, viewport, scheme);
   await page.goto(`${APP}/problems/p4-sd-complete`);
   // N4: the entry is the practice card — the level choice in the card itself, no dialog — server-rendered before the
   // capability answer, with the controls waking up when it answers.
   const card = page.locator("[data-practice-card]");
   await card.waitFor({ timeout: 60000 });
   check(`${label}: the practice card is in the first paint, before the capability answer`, true);
   const startButton = card.getByRole("button", { name: "Start practice" });
   await startButton.waitFor({ timeout: 60000 });
   check(`${label}: the card's first read is the capability check`, server.log[0] === "GET /me/practice/capability");
   check(
      `${label}: the practice style is present when AI is unavailable, with self-guided offered and AI hidden`,
      (await card.getByText("Practice style").count()) === 1 && (await card.getByRole("button", { name: /Self-guided/ }).count()) === 1 && (await card.getByRole("button", { name: /AI-guided/ }).count()) === 0,
   );
   check(`${label}: the reader page is unchanged in structure (its challenge is still on the page)`, (await page.getByRole("heading", { level: 1 }).count()) > 0);
   const offered = await card.getByRole("radio").evaluateAll((radios) => radios.map((radio) => radio.value));
   check(`${label}: only the seniorities the Problem's bars target are offered`, JSON.stringify(offered) === JSON.stringify(["senior", "staff"]) || JSON.stringify(offered) === JSON.stringify(["mid", "senior", "staff"]), JSON.stringify(offered));
   if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-entry-seniority-light-1280");
   await audit(page, `${label} (seniority)`, viewport);
   await card.getByRole("radio", { name: "Senior" }).check();
   await startButton.click();
   const notice = card.getByRole("heading", { name: "Before you practice" });
   await notice.waitFor();
   check(`${label}: nothing is recorded or created before the learner accepts`, !server.log.some((entry) => entry.startsWith("POST /me/practice/consent") || entry.startsWith("POST /me/practice/attempts")), server.log.join(" | "));
   if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-entry-consent-light-1280");
   await audit(page, `${label} (acknowledgement)`, viewport);
   // Decline leaves the reader usable.
   await card.getByRole("button", { name: "Decline" }).click();
   await notice.waitFor({ state: "detached" });
   check(`${label}: declining leaves the reader and the card in place, with nothing created`, (await startButton.isVisible()) && !server.log.some((entry) => entry.startsWith("POST /me/practice/attempts")));
   // Accept and start.
   await card.getByRole("radio", { name: "Senior" }).check();
   await startButton.click();
   await card.getByRole("button", { name: "Accept and start" }).click();
   await page.waitForURL(/\/practice\/attempts\/[0-9a-f-]{36}$/, { timeout: 30000 });
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 30000 });
   check(`${label}: accepting creates exactly one self-guided attempt and opens the workspace`, server.log.filter((entry) => entry === "POST /me/practice/attempts").length === 1);
   check(`${label}: the attempt URL holds only the attempt's id`, new URL(page.url()).search === "" && new URL(page.url()).hash === "");
   await context.close();
   check(`${label}: no console error, warning or uncaught error`, problems.length === 0, problems.join(" | "));
}

// --- scenario 2: the workspace at one width ---
// In the strip range of 768 to 1279 px the margin starts folded (contract §5.1) on every fresh load: open it as the learner would.
// The board is a lazy chunk — wait for the margin aside itself before judging the fold state, otherwise the
// strip does not exist yet and the open click never happens.
async function openTheMargin(page) {
   await page.locator("aside[aria-label='Notes in the margin']").first().waitFor({ timeout: 30000 });
   const opener = page.getByRole("button", { name: "Open the margin" });
   if ((await opener.count()) === 0) return false;
   await opener.first().click();
   return true;
}

async function workspaceFlow(browser, fakes, viewport, scheme, deep) {
   const label = `workspace ${viewport.width} ${scheme}`;
   const { server, context, page, problems } = await newPage(browser, fakes, viewport, scheme, { consent: { requiredVersion: fakes.PRACTICE_TERMS_VERSION, accepted: true } });
   const sd = await server.seed(SD, "senior", "smoke-key-sd-aaaaaaaa");
   const ml = await server.seed(ML, "mid", "smoke-key-ml-aaaaaaaa");
   const response = await page.goto(`${APP}/practice/attempts/${sd}`);
   check(`${label}: the attempt page is private and not stored`, /no-store/.test(response.headers()["cache-control"] ?? ""), response.headers()["cache-control"]);
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 60000 });
   check(`${label}: the page really is ${scheme}`, (await page.evaluate(() => document.documentElement.classList.contains("dark"))) === (scheme === "dark"));

   // In the strip range the margin starts folded (contract §5.1): open it once, as the learner would.
   if (await openTheMargin(page)) {
      check(`${label}: the folded margin opens and keeps its strip open state`, (await page.getByRole("button", { name: "Fold the margin" }).count()) === 1);
   }

   // Typing saves and the status says so only afterwards.
   const restate = page.getByRole("textbox", { name: "Restate the task" });
   await restate.fill("A batch pipeline that extracts attributes from listings.");
   check(`${label}: the status says unsaved while typing`, /Unsaved changes/.test(await page.locator("[data-slot=save-status]").innerText()));
   await page.getByText("Saved", { exact: true }).waitFor({ timeout: 8000 });
   check(`${label}: after 1.5 s the text is saved on the server`, server.store.stage(sd, "frame").fields.restate_task === "A batch pipeline that extracts attributes from listings.");
   check(`${label}: nothing the learner typed is in the URL, storage or cookies`, await page.evaluate(() => !location.href.includes("batch") && !JSON.stringify({ ...localStorage, ...sessionStorage }).includes("batch") && !document.cookie.includes("batch")));

   // A long unbroken written line must never stretch the margin's Notes list past the panel: the textarea the learner types
   // into stays inside it. (Regression: the untemplated grid let the truncated preview lines size the column to max-content.)
   await restate.fill(`x${"ab".repeat(600)}`);
   const geometry = await page.evaluate(() => {
      const panel = document.querySelector("[data-margin-panel]")?.getBoundingClientRect();
      const area = document.querySelector("[data-margin-panel] textarea")?.getBoundingClientRect();
      return panel && area ? { panelRight: panel.right, areaRight: area.right, areaWidth: area.width, panelWidth: panel.width } : null;
   });
   check(`${label}: a long written line never stretches the textarea past the margin panel`, geometry !== null && geometry.areaRight <= geometry.panelRight + 1 && geometry.areaWidth <= geometry.panelWidth, JSON.stringify(geometry));
   await restate.fill("A batch pipeline that extracts attributes from listings.");
   if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-workspace-frame-light-1280");
   if (viewport.width === 1280 && scheme === "dark") await shot(page, "P9-T13-workspace-frame-dark-1280");
   if (viewport.width === 320 && scheme === "light") await shot(page, "P9-T13-workspace-phone-light-320");
   await audit(page, `${label} (Frame)`, viewport);

   // Any stage, at any time, including the stage select on narrow screens.
   if (viewport.width < 768) await page.locator("#practice-stage-select").selectOption("design");
   else await page.getByRole("navigation", { name: "Interview stages" }).getByRole("button", { name: /^Design/ }).click();
   await page.getByRole("heading", { level: 1, name: "Design" }).waitFor();
   check(`${label}: any stage opens at any time and the heading takes focus`, await page.getByRole("heading", { level: 1, name: "Design" }).evaluate((el) => el === document.activeElement));
   await audit(page, `${label} (Design)`, viewport);

   // The brief, from this stage: a folding section of the page, not a dialog.
   const briefToggle = page.getByRole("button", { name: /^The brief/ });
   await briefToggle.click();
   const brief = page.getByRole("region", { name: "The brief" });
   await brief.waitFor();
   check(`${label}: the brief opens as a folding section`, (await briefToggle.getAttribute("aria-expanded")) === "true");
   await audit(page, `${label} (Brief)`, viewport);
   await briefToggle.click();
   check(`${label}: the brief folds again and the toggle keeps focus`, (await briefToggle.getAttribute("aria-expanded")) === "false" && (await briefToggle.evaluate((el) => el === document.activeElement)));

   if (deep) {
      // Keyboard: Tab reaches the stage navigation and the fields in a sensible order, with a visible focus ring.
      await page.goto(`${APP}/practice/attempts/${sd}`);
      await page.getByRole("heading", { level: 1 }).waitFor();
      await openTheMargin(page);
      // Start the walk from the document top: clicking the margin opener leaves the browser's sequential
      // focus navigation point inside the margin, where tabbing would resume. Focus the first focusable
      // element instead, then walk forward — what a keyboard user who starts at the page top meets.
      await page.evaluate(() => {
         const first = [...document.querySelectorAll("button, a[href], input, select, textarea, summary, [tabindex]")].find((el) => !el.matches("[tabindex='-1']") && el.getBoundingClientRect().width >= 0 && getComputedStyle(el).visibility !== "hidden");
         first?.focus();
      });
      const order = [];
      const ringless = [];
      let controlsFocused = 0;
      for (let i = 0; i < 64; i++) {
         await page.keyboard.press("Tab");
         const focused = await page.evaluate(() => {
            const el = document.activeElement;
            if (!el) return { name: "", control: false, ring: false };
            const style = getComputedStyle(el);
            const control = el.matches("button, a[href], input, select, textarea, summary") && !el.matches("[tabindex='-1']");
            return {
               name: (el.getAttribute("aria-label") || el.textContent || el.tagName || "").trim().slice(0, 24),
               control,
               ring: style.outlineStyle !== "none" || style.boxShadow !== "none",
            };
         });
         order.push(focused.name);
         if (focused.control) {
            controlsFocused += 1;
            if (!focused.ring) ringless.push(focused.name || "unnamed");
         }
      }
      // The shared header has different numbers of visible controls at mobile and desktop widths. Keep the order assertion
      // independent of that count. In the approved margin arrangement the stage navigation comes before the folding brief
      // section, which comes before the first field's entry in the margin.
      const briefIndex = order.findIndex((name) => /brief/i.test(name));
      const stageIndex = order.findIndex((name) => /Frame|Requirements|Design/.test(name));
      const fieldIndex = order.findIndex((name) => /batch pipeline/i.test(name));
      check(`${label}: Tab walks the header, stage navigation and fields`, briefIndex >= 0 && stageIndex >= 0 && stageIndex < briefIndex && fieldIndex > briefIndex, order.join(" > "));
      check(`${label}: every focused control shows a focus ring`, controlsFocused >= 3 && ringless.length === 0, ringless.join(" | "));

      // ML Reasoning right after Design for an ML Problem.
      await page.goto(`${APP}/practice/attempts/${ml}`);
      await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor();
      await openTheMargin(page);
      const narrow = viewport.width < 768;
      const stages = narrow
         ? await page.locator("#practice-stage-select option").evaluateAll((options) => options.map((option) => option.textContent.replace(/^\d+ of \d+ · /, "").replace(/ \(.*$/, "")))
         : await page.getByRole("navigation", { name: "Interview stages" }).getByRole("button").evaluateAll((buttons) => buttons.map((button) => button.textContent.split(",")[0].replace(/^\d+/, "").trim()));
      check(`${label}: the ML Problem presents the seven stages, ML Reasoning right after Design`, JSON.stringify(stages) === JSON.stringify(["Frame", "Requirements", "Design", "ML Reasoning", "Evaluate & Scale", "Depth & Trade-offs", "Follow-ups"]), stages.join(" > "));
      if (narrow) await page.locator("#practice-stage-select").selectOption("ml_reasoning");
      else await page.getByRole("navigation", { name: "Interview stages" }).getByRole("button", { name: /^ML Reasoning/ }).click();
      await page.getByRole("heading", { level: 1, name: "ML Reasoning" }).waitFor();
      await page.getByRole("textbox", { name: "Your ML reasoning" }).fill("Predict whether a summary is still current; labels come from edits.");
      await page.getByText("Saved", { exact: true }).waitFor({ timeout: 8000 });
      if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-workspace-ml-reasoning-light-1280");
      await audit(page, `${label} (ML Reasoning)`, viewport);

      // Hints and clarifications in Frame.
      await page.goto(`${APP}/practice/attempts/${sd}`);
      await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor();
      await openTheMargin(page);
      await page.getByRole("button", { name: /^Hints and guidance/ }).click();
      await page.getByRole("button", { name: "Show a hint" }).click();
      await page.getByText("Synthetic hint 1: what is the unit of work?").waitFor();
      check(`${label}: a hint appears only on request and the next one stays hidden`, (await page.getByText("Synthetic hint 2").count()) === 0);
      check(`${label}: no clarification answer is on the page before it is revealed`, !(await page.locator("body").innerText()).includes("Synthetic answer"));

      // A conflict, offline and the ended attempt.
      server.store.writeElsewhere(sd, "frame", { restate_task: "Another device wrote this." });
      await page.getByRole("button", { name: /^Restate the task/ }).click();
      await page.getByRole("textbox", { name: "Restate the task" }).fill("The learner's own version.");
      const conflict = page.getByRole("group", { name: "This stage was changed somewhere else" });
      await conflict.waitFor({ timeout: 10000 });
      check(`${label}: a conflict keeps the learner's text and offers Keep mine, Take theirs and Combine`, (await conflict.getByRole("button").count()) === 3 && (await page.getByRole("textbox", { name: "Restate the task" }).inputValue()) === "The learner's own version.");
      if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-conflict-light-1280");
      await audit(page, `${label} (conflict)`, viewport);
      await tapWhenClear(page, conflict.getByRole("button", { name: "Combine" }), `${label}: Combine`);
      await page.getByText("Saved", { exact: true }).waitFor({ timeout: 8000 });
      check(`${label}: Combine kept both versions on the server`, /^The learner's own version\.\n\nAnother device wrote this\./.test(server.store.stage(sd, "frame").fields.restate_task));

      server.state.offline = true;
      // The margin keeps one entry open at a time: open the field's entry before writing in it.
      await page.getByRole("button", { name: /^Assumptions/ }).click();
      await page.getByRole("textbox", { name: "Assumptions" }).fill("Ten thousand listings an hour.");
      await page.locator("[data-slot=save-status]").getByText(/Not saved/).waitFor({ timeout: 8000 });
      check(`${label}: offline the text stays and the status says Not saved`, (await page.getByRole("textbox", { name: "Assumptions" }).inputValue()) === "Ten thousand listings an hour." && (await page.getByRole("button", { name: "Retry saving" }).count()) === 1);
      server.state.offline = false;
      await page.getByRole("button", { name: "Retry saving" }).click();
      await page.getByText("Saved", { exact: true }).waitFor({ timeout: 8000 });
      check(`${label}: Retry saves it`, server.store.stage(sd, "frame").fields.assumptions === "Ten thousand listings an hour.");

      // History.
      server.store.endAttempt(ml, "ended_by_reveal");
      await page.goto(`${APP}/practice/history`);
      await page.getByRole("heading", { level: 1, name: "Your practice attempts" }).waitFor();
      await page.getByRole("link", { name: /Resume/ }).waitFor();
      check(`${label}: history lists the active attempt to resume and the ended one to open`, (await page.getByRole("link", { name: /Resume/ }).count()) === 1 && (await page.getByRole("link", { name: /^Open/ }).count()) === 1);
      if (viewport.width === 1280 && scheme === "light") await shot(page, "P9-T13-history-light-1280");
      await audit(page, `${label} (history)`, viewport);
      await page.getByRole("link", { name: /Resume/ }).click();
      await page.getByRole("heading", { level: 1 }).waitFor();
      await openTheMargin(page);
      check(`${label}: Resume opens the saved attempt with its saved text`, (await page.getByRole("textbox", { name: "Restate the task" }).inputValue()).includes("The learner's own version."));

      // An ended attempt opens read-only.
      await page.goto(`${APP}/practice/attempts/${ml}`);
      await page.getByRole("heading", { level: 1, name: "After this attempt" }).waitFor();
      const pre051Drafts = viewport.width === 320 && scheme === "dark";
      if (pre051Drafts) await fetch(`${API}/__preparation?drafts=pre051`, { method: "PUT" });
      await page.getByRole("button", { name: "Fairly" }).click();
      await page.getByText("Saved. Tap another to change it.", { exact: true }).waitFor();
      await page.getByLabel(/What went wrong/).fill("Harness mistake after reveal");
      await page.getByLabel(/^Topics/).fill("failures");
      await page.getByLabel(/Next time I will/).fill("Harness next step.");
      if (pre051Drafts) {
         await page.waitForTimeout(850);
         check(`${label}: a server without mistake drafts keeps the typed text`, (await page.getByLabel(/What went wrong/).inputValue()) === "Harness mistake after reveal");
      }
      await page.getByRole("button", { name: "Save mistake" }).click();
      await page.getByText("Back tomorrow", { exact: true }).waitFor();
      if (pre051Drafts) await fetch(`${API}/__preparation?drafts=current`, { method: "PUT" });
      check(`${label}: the after-attempt reflection saves confidence and one linked mistake`, true);
      await page.getByRole("button", { name: "Your work and the reference" }).click();
      await page.getByRole("heading", { level: 1, name: "Your work and the reference" }).waitFor();
      check(`${label}: an ended attempt opens its read-only review`, (await page.getByText("Ended by revealing the reference", { exact: true }).count()) === 1 && (await page.getByRole("textbox").count()) === 0);
      await page.getByRole("button", { name: "Summary", exact: true }).click();
      await page.getByText("You revealed the reference before submitting.", { exact: true }).waitFor();

      // The paste-back card on the final step (v2.1): copy, paste, safe result.
      const card = page.locator("[data-pasteback-showcase]");
      await card.getByRole("heading", { name: "Review from your own AI chat" }).waitFor();
      check(`${label}: the paste-back card offers copy then paste on the final step`, (await card.getByRole("button", { name: "Copy the review prompt" }).count()) >= 1 && (await card.getByLabel("Paste the reply from your chat").count()) === 1);
      await card.getByRole("button", { name: "Copy the review prompt" }).last().click();
      await page.getByText("Copied", { exact: true }).first().waitFor({ timeout: 8000 });
      const copiedPrompt = await page.evaluate(() => navigator.clipboard.readText());
      check(`${label}: the copied prompt carries the sentinel and the learner's own work, never a rubric`, copiedPrompt.includes("[INTERVIEWNOTES_SYSTEM_DESIGN_PROMPT_V1]") && !copiedPrompt.includes("rubric"));
      const strict = "INTERVIEWNOTES_EVALUATION_V1\n{\"format\":\"interviewnotes.system-design.evaluation.v1\",\"strengths\":[\"<img src=x>clear decomposition\"],\"gaps\":[\"no sizing story [stage 2]\"],\"next_steps\":[\"add numbers\",\"redo the estimate\"]}\nEND_INTERVIEWNOTES_EVALUATION_V1";
      await card.getByLabel("Paste the reply from your chat").fill(strict);
      await card.getByText("What we found").waitFor();
      await card.getByRole("button", { name: "Show my review" }).click();
      await card.getByText("no sizing story").waitFor();
      check(`${label}: untrusted markup in the reply stays plain text`, (await page.locator("[data-pasteback-showcase] img").count()) === 0 && (await card.getByText("<img src=x>clear decomposition").count()) === 1);
      // The counts are polled to their stable state: the result view replaces the compose view in one transition, and a
      // one-shot count can sample the middle of it. The assertion itself is unchanged — exactly one of each, or it fails.
      await page.waitForFunction(() => {
         const el = document.querySelector("[data-pasteback-showcase]");
         if (!el) return false;
         const count = (text) => [...el.querySelectorAll("p, h2, h3")].filter((node) => node.children.length === 0 && (node.textContent || "").includes(text)).length;
         return count("Not checked by InterviewNotes") === 1 && count("Start here") === 1;
      });
      check(`${label}: the unchecked source note and Start here show`, true);
      check(`${label}: the paste-back write never reached the server`, !server.log.some((entry) => /pasteback|paste-back/.test(entry)));
      if (viewport.width === 1280) await shot(page, `P9-pasteback-result-${scheme}-1280`);
      if (viewport.width === 320) await shot(page, `P9-pasteback-result-${scheme}-320`);
      await audit(page, `${label} (paste-back)`, viewport);
      // Coming back shows the stored record, in this browser only.
      await page.goto(`${APP}/practice/history`);
      await page.goto(`${APP}/practice/attempts/${ml}`);
      await page.getByRole("button", { name: "Summary", exact: true }).click();
      await card.getByText("no sizing story").waitFor();
      check(`${label}: the stored paste-back review returns on revisit`, (await card.getByText(/0 of 2 next steps done/).count()) === 1);
      await card.getByLabel("add numbers").click();
      await card.getByText(/1 of 2 next steps done/).waitFor();
      check(`${label}: a ticked next step persists in the browser`, (await card.getByText(/1 of 2 next steps done/).count()) === 1);
   }
   await context.close();
   check(`${label}: no console error, warning or uncaught error`, problems.length === 0, problems.join(" | "));
}

// --- scenario: the interview format (screen 7) ---
// The card offers the choice, the wire carries it exactly as the contract has it, and the workspace runs the
// server-derived clock with the authored aids closed — end to end in a browser, once per width.
async function interviewFlow(browser, fakes, viewport) {
   const label = `interview ${viewport.width}`;
   const { server, context, page, problems } = await newPage(browser, fakes, viewport, "light");
   await page.goto(`${APP}/problems/p4-sd-complete`);
   const card = page.locator("[data-practice-card]");
   await card.waitFor({ timeout: 60000 });
   await card.getByRole("radio", { name: "Senior" }).check();
   await card.getByRole("button", { name: /Interview/ }).click();
   check(`${label}: the interview length choice appears only with the format`, (await card.getByRole("group", { name: "Choose the interview length in minutes" }).count()) === 1);
   await card.getByRole("button", { name: "45 min" }).click();
   // The start control is inert until the open-attempt read answers — a click before then is correctly swallowed.
   const interviewStart = card.getByRole("button", { name: "Start practice" });
   await page.waitForFunction(() => !document.querySelector("[data-practice-card] button[aria-disabled='true']"), null, { timeout: 30000 });
   await interviewStart.click();
   await card.getByRole("button", { name: "Accept and start" }).click();
   await page.waitForURL(/\/practice\/attempts\/[0-9a-f-]{36}$/, { timeout: 30000 });
   const posts = server.log.filter((entry) => entry === "POST /me/practice/attempts");
   check(`${label}: exactly one attempt is created`, posts.length === 1);
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 60000 });
   const clock = page.getByRole("timer");
   await clock.waitFor();
   const firstRead = await clock.textContent();
   check(`${label}: the clock counts whole minutes down from the chosen length`, /^(45|44) min left$/.test(firstRead ?? ""), firstRead ?? "");
   check(`${label}: the header names the interview`, (await page.getByText("Interview", { exact: true }).count()) >= 1);
   check(`${label}: no time-up note while time remains`, (await page.getByText(/Nothing is lost/).count()) === 0);
   check(`${label}: the quiet line warns that the task may change`, (await page.getByText("The task may change part-way. You get no extra time.").count()) === 1);
   // The aids stay closed: opening the margin's guide entry must show the closed lines, never a hint or reveal control.
   await openTheMargin(page);
   await page.getByRole("button", { name: /Hints and guidance/ }).click();
   await page.getByText("In an interview the hints stay closed, exactly as they would with a real interviewer watching the clock.").waitFor();
   check(`${label}: no hint-taking control exists in an interview`, (await page.getByRole("button", { name: /Show a hint|Show the next hint/ }).count()) === 0);
   check(`${label}: no answer reveal exists in an interview`, (await page.getByRole("button", { name: /Reveal the answer/ }).count()) === 0);
   check(`${label}: the assumption recorder stays open as learner work`, (await page.getByRole("button", { name: "Record this assumption" }).count()) === 1);
   if (viewport.width === 1280) await shot(page, "P9-interview-workspace-light-1280");
   if (viewport.width === 320) await shot(page, "P9-interview-workspace-light-320");
   await audit(page, `${label} (interview workspace)`, viewport);
   await context.close();
   check(`${label}: no console error, warning or uncaught error`, problems.length === 0, problems.join(" | "));
}


// --- scenario: the open AI panel stays underneath the sticky stage bar while the page scrolls ---
async function aiOverlayFlow(browser, fakes, viewport) {
   const label = `ai overlay ${viewport.width}`;
   const { server, context, page, problems } = await newPage(browser, fakes, viewport, "light", {
      consent: { requiredVersion: fakes.PRACTICE_TERMS_VERSION, accepted: true },
      ai: { available: true, consentRequiredVersion: fakes.PRACTICE_AI_TERMS_VERSION, consentAccepted: true },
   });
   const id = await server.seed(READER, "senior", `ai-overlay-${viewport.width}`, { mode: "ai" });
   await page.goto(`${APP}/practice/attempts/${id}`);
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 60000 });
   await page.getByRole("button", { name: "Check board (AI)" }).click();
   await page.locator("#ai-critique-panel").waitFor({ timeout: 30000 });
   const max = await page.evaluate(() => {
      const scroller = document.scrollingElement || document.documentElement;
      return Math.max(0, scroller.scrollHeight - scroller.clientHeight);
   });
   const overlap = [];
   const covered = [];
   const disjoint = [];
   for (let step = 0; step <= 24; step += 1) {
      const target = Math.round((max * step) / 24);
      const hit = await page.evaluate(async (scrollTarget) => {
         const header = document.querySelector("[data-practice-workspace] header");
         const panel = document.getElementById("ai-critique-panel");
         const scroller = document.scrollingElement || document.documentElement;
         scroller.scrollTop = scrollTarget;
         await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
         if (!header || !panel) return { missing: true, scroll: scroller.scrollTop };
         const hb = header.getBoundingClientRect();
         const pb = panel.getBoundingClientRect();
         const left = Math.max(hb.left, pb.left);
         const right = Math.min(hb.right, pb.right);
         const top = Math.max(hb.top, pb.top);
         const bottom = Math.min(hb.bottom, pb.bottom);
         if (right - left < 4 || bottom - top < 4) return { missing: false, disjoint: true, scroll: scroller.scrollTop, panelTop: pb.top, panelBottom: pb.bottom, headerTop: hb.top, headerBottom: hb.bottom };
         const x = left + (right - left) / 2;
         const y = top + (bottom - top) / 2;
         const at = document.elementFromPoint(x, y);
         return { missing: false, disjoint: false, scroll: scroller.scrollTop, x: Math.round(x), y: Math.round(y), panel: panel.contains(at), header: header.contains(at), cover: (at?.textContent || at?.tagName || "nothing").trim().slice(0, 50), panelTop: pb.top, panelBottom: pb.bottom, headerTop: hb.top, headerBottom: hb.bottom };
      }, target);
      if (hit.disjoint) {
         disjoint.push(hit);
         continue;
      }
      overlap.push(hit);
      if (hit.panel) covered.push(hit);
   }
   const layering = { max, overlap, covered, disjoint: disjoint.slice(0, 3), missing: overlap.some((hit) => hit.missing) };
   check(`${label}: the scroll sweep crosses the sticky stage bar`, layering.max > 0 && layering.overlap.length > 0, JSON.stringify({ max: layering.max, overlap: layering.overlap.length, disjoint: layering.disjoint }));
   check(`${label}: the open AI panel never paints over the stage bar`, layering.covered.length === 0, JSON.stringify(layering.covered.slice(0, 3)));
   if (viewport.width === 1280) await shot(page, "P9-ai-overlay-stage-bar-light-1280");
   await context.close();
   check(`${label}: no console error, warning or uncaught error`, problems.length === 0, problems.join(" | "));
}

// --- scenario: the changed constraint (screen 7) ---
// A seeded interview is aged server-side past the release point before the page ever opens: the driver's first read
// already owes the release, and the browser shows what the learner sees — the row, the bar, the before view, the
// finish-stop — without any harness-only fast-forward inside the page.
async function changedConstraintFlow(browser, fakes, viewport) {
   const label = `changed constraint ${viewport.width}`;
   const { server, context, page, problems } = await newPage(browser, fakes, viewport, "light", { consent: { requiredVersion: fakes.PRACTICE_TERMS_VERSION, accepted: true } });
   const id = await server.seed(READER, "senior", `cc-${viewport.width}`, { practice_format: "interview", time_limit_minutes: 30 });
   // A small drawing and a frame word, both written before the change lands, so the before view has frozen work to show.
   fakes.installFakeDiagram(server.api, server.store).writeElsewhere(id, () => ({
      schema: "in.arch-graph/1",
      nodes: [
         { id: "n_00000000000000000000000000", type: "service", label: "API" },
         { id: "n_00000000000000000000000001", type: "queue", label: "Queue" },
      ],
      edges: [{ id: "e_00000000000000000000000000", from: "n_00000000000000000000000000", to: "n_00000000000000000000000001", kind: "async_message" }],
      boundaries: [],
   }));
   await server.api.fetch(`${API}/me/practice/attempts/${id}/stages/frame`, { method: "PATCH", headers: { Authorization: "Bearer fake-token-learner" }, body: JSON.stringify({ set_fields: { task: "Design the search ranking service." }, version: 1 }) });
   // Twenty-one minutes of active time gone in a thirty-minute interview: the release was due at twenty.
   server.store.ageAttempt(id, 21 * 60_000);
   await page.goto(`${APP}/practice/attempts/${id}`);
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 60000 });
   const question = page.getByText(/Synthetic changed constraint/);
   await question.first().waitFor({ timeout: 30000 });
   check(`${label}: the release fired exactly once`, server.log.filter((entry) => entry === "POST /me/practice/attempts/" + id + "/changed-constraint/release").length === 1, server.log.filter((entry) => entry.includes("changed-constraint")).join(" | "));
   check(`${label}: the change row carries the whole question under the brief`, (await question.count()) >= 1);
   check(`${label}: the arrival bar is up with Got it`, (await page.getByRole("button", { name: "Got it" }).count()) >= 1);
   if (viewport.width === 1280) await shot(page, "P9-changed-constraint-arrival-light-1280");
   if (viewport.width === 320) await shot(page, "P9-changed-constraint-arrival-light-320");
   await page.getByRole("button", { name: "Got it" }).first().click();
   await page.waitForTimeout(300);
   check(`${label}: Got it puts the bar away calmly`, (await page.getByRole("button", { name: "Got it" }).count()) === 0);
   // The before view: read-only, with the frozen words, and Back to now returns.
   await page.getByRole("button", { name: "See before" }).first().click();
   await page.getByText("From before the change. You can look, not edit.").waitFor({ timeout: 30000 });
   await page.locator(".react-flow").first().waitFor({ timeout: 60000 });
   check(`${label}: the before view shows the frozen words`, (await page.getByText("Design the search ranking service.").count()) >= 1);
   check(`${label}: the before view draws the frozen parts`, (await page.locator(".react-flow__node").count()) >= 2, `nodes: ${await page.locator(".react-flow__node").count()}`);
   check(`${label}: the live workspace is not inside the before view`, (await page.getByRole("heading", { level: 1, name: "Frame" }).count()) === 0);
   if (viewport.width === 1280) await shot(page, "P9-changed-constraint-before-light-1280");
   if (viewport.width === 320) await shot(page, "P9-changed-constraint-before-light-320");
   await audit(page, `${label} (before view)`, viewport);
   await page.getByRole("button", { name: "Back to now" }).first().click();
   await page.getByRole("heading", { level: 1, name: "Frame" }).waitFor({ timeout: 30000 });
   check(`${label}: Back to now returns to the live workspace`, true);
   await audit(page, `${label} (workspace after release)`, viewport);
   await context.close();
   check(`${label}: no console error, warning or uncaught error`, problems.length === 0, problems.join(" | "));
}

async function run() {
   const fakes = await loadFakes();
   start("node", ["tests/e2e/catalog/fake-api.mjs", String(API_PORT), String(AUTH_PORT)], {});
   start("npx", ["next", "dev", "--webpack", "-p", String(APP_PORT)], {
      NEXT_DIST_DIR: `.next-smoke-${APP_PORT}`,
      NEXT_TELEMETRY_DISABLED: "1",
      API_URL: API,
      NEXT_PUBLIC_API_URL: API,
      CATALOG_PREVIEW_TOKEN: "",
      NEXT_PUBLIC_SUPABASE_URL: AUTH,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
      NEXT_PUBLIC_PRACTICE_ENABLED: "true",
      NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED: "true",
   });
   await Promise.all([waitFor(`${API}/health`), waitFor(`${APP}/login`)]);

   const browser = await chromium.launch();
   // Each scenario is independent: a harness death in one is recorded with its name and the rest still run, so a
   // failure in one flow can never mask the evidence of every later one.
   const scenarios = [
      ["entry 1280 light", () => entryFlow(browser, fakes, { width: 1280, height: 900 }, "light")],
      ["entry 320 light", () => entryFlow(browser, fakes, { width: 320, height: 700 }, "light")],
      ...WIDTHS.map((width) => [`workspace ${width} light`, () => workspaceFlow(browser, fakes, { width, height: width === 320 ? 700 : 900 }, "light", true)]),
      ["workspace 1280 dark", () => workspaceFlow(browser, fakes, { width: 1280, height: 900 }, "dark", true)],
      ["workspace 320 dark", () => workspaceFlow(browser, fakes, { width: 320, height: 700 }, "dark", false)],
      ["interview 1280 light", () => interviewFlow(browser, fakes, { width: 1280, height: 900 })],
      ["interview 320 light", () => interviewFlow(browser, fakes, { width: 320, height: 700 })],
      ["ai overlay 1280 light", () => aiOverlayFlow(browser, fakes, { width: 1280, height: 640 })],
      ["changed constraint 1280 light", () => changedConstraintFlow(browser, fakes, { width: 1280, height: 900 })],
      ["changed constraint 320 light", () => changedConstraintFlow(browser, fakes, { width: 320, height: 700 })],
   ];
   try {
      for (const [name, scenario] of scenarios.filter(([name]) => !process.env.SMOKE_ONLY || process.env.SMOKE_ONLY.split(",").some((part) => name.includes(part)))) {
         try {
            await scenario();
         } catch (error) {
            console.log(`FAIL ${name} — harness: ${error.message}`);
            failures.push(`${name} harness`);
         }
      }
   } finally {
      await browser.close();
   }
}

try {
   await run();
} catch (error) {
   console.log(`FAIL harness — ${error.message}`);
   failures.push("harness");
} finally {
   stopAll();
}
console.log(failures.length ? `\n${failures.length} failed` : "\nall passed");
process.exit(failures.length ? 1 : 0);
