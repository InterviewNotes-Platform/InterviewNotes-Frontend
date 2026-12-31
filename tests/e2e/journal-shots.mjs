// Standalone screenshot harness for the interview journal screen (PR evidence). Not part of `playwright test`.
// Same fake-services pattern as margin-shots.mjs, on its own ports. Produces desktop and phone screenshots,
// light and dark, of the real implementation. All data is synthetic.
import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const fixture = JSON.parse(readFileSync(new URL("./catalog/fixture.json", import.meta.url), "utf8"));
const [API_PORT, AUTH_PORT, APP_PORT] = [4181, 4182, 4183];
const API = `http://127.0.0.1:${API_PORT}`;
const AUTH = `http://127.0.0.1:${AUTH_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.SHOTS_DIR || "/tmp/journal-shots";
const children = [];

function start(command, args, env) {
   children.push(spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore", detached: true }));
}
function stopAll() {
   for (const { pid } of children) {
      try { process.kill(-pid, "SIGTERM"); } catch { /* gone */ }
   }
}
async function waitFor(url) {
   for (let i = 0; i < 240; i++) {
      try { if ((await fetch(url, { redirect: "manual" })).status > 0) return; } catch { /* not up */ }
      await new Promise((r) => setTimeout(r, 1000));
   }
   throw new Error(`${url} did not come up`);
}

const { identity } = { identity: fixture.identities.unentitled };
const session = { access_token: identity.token, refresh_token: "unused", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: identity.user };
const cookie = { name: `sb-${new URL(AUTH).hostname.split(".")[0]}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: APP };
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };

/* A tiny synthetic in-memory journal API: enough of the preparation surface for the screen to render and write. */
function makeJournal() {
   const now = new Date().toISOString();
   const entries = [
      {
         id: "je-1", title: "System design, sample company", stage: "system_design", company: "Sample company", role: null,
         mission_id: null, mission_title: null, interview_on: "2026-12-29", format: "remote_video", outcome: "pending",
         sensitivity: "normal", tags: [],
         reflection: "Synthetic reflection: the round opened with a sizing question and I jumped to components too early.",
         questions_recalled: "Synthetic question one: design the estimation path.\nSynthetic question two: what breaks first?",
         lessons: "Synthetic lesson: say the rate arithmetic before picking any component.",
         next_actions: "Synthetic next: redo the sizing drill without looking.",
         created_at: now, updated_at: now, version: 3,
      },
      {
         id: "je-2", title: "Behavioral, another sample company", stage: "behavioral", company: "Another sample company", role: "Senior engineer",
         mission_id: null, mission_title: null, interview_on: "2026-12-20", format: "phone", outcome: "advanced",
         sensitivity: "confidential", tags: [],
         reflection: "Synthetic reflection: the conflict story landed; the failure story rambled.",
         questions_recalled: "", lessons: "Synthetic lesson: cut the failure story to ninety seconds.", next_actions: "",
         created_at: now, updated_at: now, version: 1,
      },
   ];
   const plans = [
      {
         id: "cp-1", title: "Salary conversation with the manager", kind: "negotiation", goal: "A number in writing by the end of the week.",
         audience: null, mission_id: null, mission_title: null, planned_on: "2027-01-06",
         opening: "", key_points: "", objections_responses: "", desired_commitment: "", audience_concerns: "", context: "", outcome_reflection: "",
         status: "preparing", sensitivity: "normal", created_at: now, updated_at: now, version: 0,
      },
      {
         id: "cp-2", title: "Asking for the staff project", kind: "other", goal: "The project or a clear answer why not.",
         audience: null, mission_id: null, mission_title: null, planned_on: null,
         opening: "Synthetic opening: I want to talk about the migration track.",
         key_points: "Synthetic point: the delivery record.\nSynthetic point: the team cost of waiting.",
         objections_responses: "", desired_commitment: "A yes or a date for a decision.", audience_concerns: "", context: "", outcome_reflection: "",
         status: "ready", sensitivity: "normal", created_at: now, updated_at: now, version: 2,
      },
   ];
   const drafts = new Map();
   let writes = 0;

   function json(body, status = 200) {
      return { status, body: JSON.stringify(body) };
   }
   function readBody(request) {
      try { return JSON.parse(request.postData() || "{}"); } catch { return {}; }
   }
   async function handle(route) {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const url = new URL(request.url());
      const path = url.pathname.replace(/^\/me\/prep\/preparation/, "") || "/";
      const method = request.method();
      let out = json({ error: "not_found" }, 404);
      const entriesMatch = path.match(/^\/journal-entries(?:\/([^/]+))?$/);
      const plansMatch = path.match(/^\/conversation-plans(?:\/([^/]+))?$/);
      const draftsMatch = path.match(/^\/drafts\/(.+)$/);
      if (entriesMatch) {
         const id = entriesMatch[1];
         if (!id && method === "GET") {
            out = json({ items: entries, total: entries.length });
         } else if (!id && method === "POST") {
            const body = readBody(request);
            writes += 1;
            const row = { id: `je-new-${writes}`, stage: "system_design", company: null, role: null, mission_id: null, mission_title: null, interview_on: null, format: "unknown", outcome: "unknown", sensitivity: "normal", tags: [], reflection: "", questions_recalled: "", lessons: "", next_actions: "", ...body, created_at: now, updated_at: now, version: 0 };
            delete row.source_draft_version;
            entries.push(row);
            out = json(row, 201);
         } else if (id && method === "GET") {
            const row = entries.find((e) => e.id === id);
            out = row ? json(row) : json({ error: "not_found" }, 404);
         } else if (id && method === "PATCH") {
            const row = entries.find((e) => e.id === id);
            const body = readBody(request);
            if (!row) out = json({ error: "not_found" }, 404);
            else if (body.version !== row.version) out = json({ error: "conflict" }, 409);
            else {
               Object.assign(row, Object.fromEntries(Object.entries(body).filter(([k]) => !["version", "source_draft_version"].includes(k))));
               row.version += 1;
               row.updated_at = new Date().toISOString();
               out = json(row);
            }
         } else if (id && method === "DELETE") {
            const row = entries.find((e) => e.id === id);
            const version = Number(url.searchParams.get("version"));
            if (!row) out = json({ error: "not_found" }, 404);
            else if (version !== row.version) out = json({ error: "conflict" }, 409);
            else {
               entries.splice(entries.indexOf(row), 1);
               out = { status: 204, body: "" };
            }
         }
      } else if (plansMatch) {
         const id = plansMatch[1];
         if (!id && method === "GET") {
            out = json({ items: plans, total: plans.length });
         } else if (!id && method === "POST") {
            const body = readBody(request);
            writes += 1;
            const row = { id: `cp-new-${writes}`, kind: "other", audience: null, mission_id: null, mission_title: null, planned_on: null, opening: "", key_points: "", objections_responses: "", desired_commitment: "", audience_concerns: "", context: "", outcome_reflection: "", status: "preparing", sensitivity: "normal", ...body, created_at: now, updated_at: now, version: 0 };
            delete row.source_draft_version;
            plans.push(row);
            out = json(row, 201);
         } else if (id && method === "GET") {
            const row = plans.find((p) => p.id === id);
            out = row ? json(row) : json({ error: "not_found" }, 404);
         } else if (id && method === "PATCH") {
            const row = plans.find((p) => p.id === id);
            const body = readBody(request);
            if (!row) out = json({ error: "not_found" }, 404);
            else if (body.version !== row.version) out = json({ error: "conflict" }, 409);
            else {
               Object.assign(row, Object.fromEntries(Object.entries(body).filter(([k]) => !["version", "source_draft_version"].includes(k))));
               row.version += 1;
               out = json(row);
            }
         } else if (id && method === "DELETE") {
            const row = plans.find((p) => p.id === id);
            const version = Number(url.searchParams.get("version"));
            if (!row) out = json({ error: "not_found" }, 404);
            else if (version !== row.version) out = json({ error: "conflict" }, 409);
            else {
               plans.splice(plans.indexOf(row), 1);
               out = { status: 204, body: "" };
            }
         }
      } else if (draftsMatch) {
         const key = decodeURIComponent(draftsMatch[1]);
         if (method === "GET") {
            const row = drafts.get(key);
            out = row ? json(row) : json({ error: "not_found" }, 404);
         } else if (method === "PUT") {
            const body = readBody(request);
            const existing = drafts.get(key);
            if (existing && body.version !== existing.version) {
               out = json({ error: "conflict" }, 409);
            } else if (!existing && body.version !== 0) {
               out = json({ error: "conflict" }, 409);
            } else {
               const row = { key, schema_version: body.schema_version, payload: body.payload, version: (existing?.version ?? -1) + 1, updated_at: new Date().toISOString() };
               drafts.set(key, row);
               out = json(row);
            }
         } else if (method === "DELETE") {
            drafts.delete(key);
            out = { status: 204, body: "" };
         }
      }
      return route.fulfill({ status: out.status, headers: { ...CORS, "content-type": "application/json" }, body: out.body });
   }
   return { handle };
}

start("node", ["tests/e2e/catalog/fake-api.mjs", String(API_PORT), String(AUTH_PORT)], {});
start("npx", ["next", "dev", "--webpack", "-p", String(APP_PORT)], {
   NEXT_DIST_DIR: `.next-smoke-journal`,
   NEXT_TELEMETRY_DISABLED: "1",
   API_URL: API,
   NEXT_PUBLIC_API_URL: API,
   CATALOG_PREVIEW_TOKEN: "",
   NEXT_PUBLIC_SUPABASE_URL: AUTH,
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
   NEXT_PUBLIC_PRACTICE_ENABLED: "true",
   NEXT_PUBLIC_PREP_ENABLED: "true",
   NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED: "true",
   NEXT_PUBLIC_JOURNAL_COMMUNICATION_ENABLED: "true",
});
await Promise.all([waitFor(`${API}/health`), waitFor(`${APP}/login`)]);

const browser = await chromium.launch();
const journal = makeJournal();
const shots = [];
async function shoot(page, name) {
   await page.waitForTimeout(600);
   const file = `${SHOTS}/${name}.png`;
   await page.screenshot({ path: file });
   shots.push(file);
   console.log(`shot ${name}`);
}
try {
   for (const scheme of ["light", "dark"]) {
      for (const viewport of [
         { width: 1440, height: 900, tag: "desktop" },
         { width: 768, height: 1024, tag: "tablet" },
         { width: 390, height: 844, tag: "phone" },
      ]) {
         const context = await browser.newContext({ viewport: { width: viewport.width, height: viewport.height }, colorScheme: scheme });
         await context.addCookies([cookie]);
         await context.route(`${API}/me/prep/preparation**`, journal.handle);
         const page = await context.newPage();
         const errors = [];
         page.on("pageerror", (error) => errors.push(String(error)));
         if (process.env.JOURNAL_SHOTS_DEBUG === "1") {
            page.on("response", (response) => {
               if (response.url().includes("/me/prep")) console.log("DEBUG RESP", response.status(), response.url().slice(-80));
            });
            page.on("requestfailed", (request) => {
               if (request.url().includes("/me/prep")) console.log("DEBUG FAILED", request.url().slice(-80), request.failure()?.errorText);
            });
         }
         await page.goto(`${APP}/practice/journal`, { waitUntil: "networkidle" });
         if (process.env.JOURNAL_SHOTS_DEBUG === "1") {
            await page.waitForTimeout(3000);
            console.log("DEBUG PAGE TEXT:", (await page.locator("body").innerText()).slice(0, 500));
         }
         await page.waitForSelector("text=Conversations coming up", { timeout: 20000 });
         await shoot(page, `${viewport.tag}-${scheme}-list`);
         // Open the entry.
         await page.getByRole("button", { name: /System design, sample company/ }).first().click();
         await page.waitForSelector("text=What happened", { timeout: 10000 });
         await shoot(page, `${viewport.tag}-${scheme}-entry`);
         // Phone: back to the list, then the strip's Write it into the plan.
         if (viewport.tag === "phone") {
            await page.getByRole("button", { name: "← All entries" }).click();
            await page.waitForTimeout(400);
            await page.getByRole("button", { name: "Write it" }).click();
            await page.waitForSelector("text=My main points", { timeout: 10000 });
            await shoot(page, `${viewport.tag}-${scheme}-plan-writeit`);
         } else {
            await page.getByRole("button", { name: /Salary conversation with the manager/ }).first().click();
            await page.waitForSelector("text=How I start", { timeout: 10000 });
            await shoot(page, `${viewport.tag}-${scheme}-plan`);
            if (viewport.tag === "desktop" && scheme === "light") {
               await page.getByRole("button", { name: /Asking for the staff project/ }).first().click();
               await page.waitForTimeout(800);
               await page.getByRole("button", { name: "Read it through" }).click();
               await page.waitForTimeout(600);
               await shoot(page, "desktop-light-readthrough");
               await page.getByRole("button", { name: "Back to writing" }).click();
            }
         }
         if (errors.length) console.log(`PAGE ERRORS ${viewport.tag}-${scheme}:`, errors.slice(0, 3));
         await context.close();
      }
   }
} finally {
   await browser.close();
   stopAll();
}
console.log(`done: ${shots.length} shots in ${SHOTS}`);
