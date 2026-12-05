// Signed-in journeys for tests/perf/browser-perf.mjs (local stack only: synthetic identities, disposable data).
// Each returns named `*Ms` timings measured in the page clock (performance.now) from the user's action to the visible
// result; the harness adds the request waterfall. AI routes are answered by a deterministic fake at the browser boundary
// (PERF_AI_LATENCY_MS models provider time), so no provider is ever called.
const now = (page) => page.evaluate(() => performance.now());
const until = (page, fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: "raf" }).then((h) => h.jsonValue());
const notLoading = () => (!/Loading/.test(document.querySelector("main")?.innerText ?? "Loading") ? performance.now() : false);

async function goto(page, target, path) {
   const t = Date.now();
   await page.goto(new URL(path, target.base).href, { waitUntil: "commit", timeout: 90000 });
   return t;
}

async function navTiming(page) {
   return page.evaluate(() => {
      const n = performance.getEntriesByType("navigation")[0];
      return { ttfbMs: n.responseStart, htmlDoneMs: n.responseEnd, hydratedMs: window.__perf?.hydratedAt ?? null };
   });
}

async function newAnswer(page, target, question = "Tell me about a time you disagreed with your manager.") {
   await page.goto(new URL("/prepare/new", target.base).href, { waitUntil: "load", timeout: 90000 });
   await page.getByRole("radio", { name: "Write your own" }).check({ force: true });
   await page.getByRole("textbox", { name: "Your question" }).fill(question);
   const start = await now(page);
   await page.getByRole("button", { name: "Start answer" }).click();
   const urlAt = await until(page, () => (/\/prepare\/answers\//.test(location.pathname) ? performance.now() : false));
   const readyAt = await until(page, () => (document.querySelector("h1")?.textContent === "Your answer" && !/Loading your answer/.test(document.querySelector("main").innerText) ? performance.now() : false));
   return { id: page.url().split("/").pop(), urlMs: urlAt - start, editorReadyMs: readyAt - start };
}

function fakeAi(context, api) {
   const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "GET,POST,OPTIONS" };
   const latency = Number(process.env.PERF_AI_LATENCY_MS ?? 0);
   return context.route(`${api}/me/prep/ai/**`, async (route) => {
      const { pathname } = new URL(route.request().url());
      if (route.request().method() === "OPTIONS") return route.fulfill({ status: 204, headers: cors });
      const reply = (body) => route.fulfill({ status: 200, contentType: "application/json", headers: cors, body: JSON.stringify(body) });
      if (pathname.endsWith("/consent")) return reply({ document_id: "privacy-and-ai-use", required_version: "2026-10-28", accepted: true, accepted_at: "2026-10-30T00:00:00Z", withdrawn_at: null, ai_available: true });
      await new Promise((r) => setTimeout(r, latency));
      if (pathname.endsWith("/draft")) return reply({ action: "draft", result: { framework: "star", fields: { situation: "Generated situation.", task: "Generated task.", action: "Generated action.", result: "Generated result." }, body: null, questions_to_ask_yourself: ["What was the impact?"] } });
      return route.fulfill({ status: 404, headers: cors, body: "{}" });
   });
}

export const journeys = {
   /** Full load of the Prepare workspace to the answer shelf rendered. */
   async workspace({ page, target, idle }) {
      await goto(page, target, "/prepare");
      const readyAt = await until(page, notLoading);
      await idle();
      return { ...(await navTiming(page)), readyMs: readyAt };
   },
   async storyBank({ page, target, idle }) {
      await goto(page, target, "/prepare/stories");
      const readyAt = await until(page, () => (document.querySelector("h1")?.textContent === "Your Story Bank" && !/Loading/.test(document.querySelector("main").innerText) ? performance.now() : false));
      await idle();
      return { ...(await navTiming(page)), readyMs: readyAt };
   },
   async storyCreate({ page, target, rec, idle }) {
      await page.goto(new URL("/prepare/stories/new", target.base).href, { waitUntil: "load", timeout: 90000 });
      await page.getByRole("textbox", { name: "Title" }).fill(`Perf story ${Date.now()}`);
      await idle(300);
      rec.reset(0);
      const start = await now(page);
      await page.getByRole("button", { name: "Create story" }).click();
      const urlAt = await until(page, () => (/\/prepare\/stories\/[0-9a-f-]{36}/.test(location.pathname) ? performance.now() : false));
      const readyAt = await until(page, notLoading);
      await idle();
      return { urlMs: urlAt - start, readyMs: readyAt - start };
   },
   /** Write-your-own question to the editor ready on the new answer. */
   async answerCreate({ page, target, rec, idle }) {
      await page.goto(new URL("/prepare/new", target.base).href, { waitUntil: "load", timeout: 90000 });
      await idle(300);
      rec.reset(0);
      const { urlMs, editorReadyMs } = await newAnswer(page, target).catch(async (e) => { throw e; });
      await idle();
      return { urlMs, editorReadyMs };
   },
   /** A full load of an existing answer (a bookmarked or refreshed edit page). */
   async answerOpen({ page, target, rec, idle }) {
      const { id } = await newAnswer(page, target);
      await idle();
      rec.reset(0);
      await goto(page, target, `/prepare/answers/${id}`);
      const readyAt = await until(page, () => (document.querySelector("h1")?.textContent === "Your answer" && !/Loading your answer/.test(document.querySelector("main").innerText) ? performance.now() : false));
      await idle();
      return { ...(await navTiming(page)), editorReadyMs: readyAt };
   },
   /** Last keystroke to the server-confirmed save (AUTOSAVE_DELAY_MS debounce included) and to the status line saying so. */
   async autosave({ page, target, rec, idle }) {
      await newAnswer(page, target);
      await idle();
      const box = page.getByRole("textbox", { name: "Situation" }).or(page.getByRole("textbox", { name: "Your answer" })).first();
      rec.reset(0);
      await box.click();
      await box.pressSequentially("We had two weeks to ship.", { delay: 15 });
      const typedAt = await now(page);
      const saved = page.waitForResponse((r) => r.request().method() !== "GET" && /\/me\/prep\/answers\//.test(r.url()), { timeout: 30000 });
      await saved;
      const savedAt = await now(page);
      const shownAt = await until(page, () => ([...document.querySelectorAll("main [role=status]")].some((n) => /^Saved/.test(n.textContent.trim())) ? performance.now() : false), null, 30000).catch(() => null);
      await idle();
      return { keystrokeToServerMs: savedAt - typedAt, keystrokeToStatusMs: shownAt === null ? null : shownAt - typedAt };
   },
   /** Switching collections in the question picker: a soft navigation that re-reads the collection's Lessons on the server. */
   async questionSwitch({ page, target, rec, idle }) {
      await page.goto(new URL("/prepare/new", target.base).href, { waitUntil: "load", timeout: 90000 });
      await idle();
      const out = {};
      for (const [name, label] of [["amazon", "Amazon Leadership Principles"], ["google", "Googleyness & Leadership"], ["behavioral", "General Behavioral"]]) {
         rec.reset(0);
         const start = await now(page);
         await page.getByRole("navigation", { name: "Collections" }).getByRole("link", { name: label }).click();
         const urlAt = await until(page, (n) => (location.search.includes(`collection=${n}`) || (n === "behavioral" && !location.search.includes("collection=")) ? performance.now() : false), name);
         const readyAt = await until(page, (l) => (document.querySelector(`nav[aria-label=Collections] a[aria-current=page]`)?.getAttribute("aria-label") === l || [...document.querySelectorAll("nav[aria-label=Collections] a[aria-current]")].some((a) => a.textContent.includes(l.split(" ")[0])) ? performance.now() : false), label, 30000).catch(() => null);
         await idle(300);
         out[`${name}UrlMs`] = urlAt - start;
         out[`${name}ReadyMs`] = readyAt === null ? null : readyAt - start;
      }
      return out;
   },
   /** Draft from my notes, answered by the fake: click to the preview shown, and the share of it that is not provider time. */
   async aiDraft({ page, target, rec, idle }) {
      await fakeAi(page.context(), target.apiOrigins[0]);
      await newAnswer(page, target);
      const star = page.getByRole("radio", { name: "STAR" });
      if (await star.count()) await star.check({ force: true });
      await page.getByRole("textbox", { name: "Situation" }).fill("Our build kept failing.");
      await idle();
      rec.reset(0);
      const start = await now(page);
      await page.getByRole("button", { name: "Draft from my notes" }).click();
      await page.getByRole("region", { name: "Draft preview" }).or(page.getByRole("dialog", { name: "Draft preview" })).first().waitFor({ timeout: 30000 });
      const shownAt = await now(page);
      await idle();
      return { clickToPreviewMs: shownAt - start, fakeProviderMs: Number(process.env.PERF_AI_LATENCY_MS ?? 0) };
   },
};
