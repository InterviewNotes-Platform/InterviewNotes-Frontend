// Visual verification of the preparation screens behind the flags, against the fixture-backed repository.
import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { chromium } from "@playwright/test";

const ROOT = "/tmp/prep-worktree";
const fixture = JSON.parse(readFileSync(join(ROOT, "tests/e2e/catalog/fixture.json"), "utf8"));
const [API_PORT, AUTH_PORT, APP_PORT] = [3186, 3187, 3188];
const API = `http://127.0.0.1:${API_PORT}`;
const AUTH = `http://127.0.0.1:${AUTH_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
const OUT = "/tmp/prep-evidence";
mkdirSync(OUT, { recursive: true });
const children = [];
const failures = [];
function start(command, args, env) {
   children.push(spawn(command, args, { cwd: ROOT, env: { ...process.env, ...env }, stdio: "ignore", detached: true }));
}
function stopAll() {
   for (const { pid } of children) {
      try { process.kill(-pid, "SIGTERM"); } catch {}
   }
}
function check(name, ok, detail = "") {
   console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`);
   if (!ok) failures.push(name);
}
async function waitFor(url) {
   for (let i = 0; i < 240; i++) {
      try { if ((await fetch(url, { redirect: "manual" })).status > 0) return; } catch {}
      await new Promise((r) => setTimeout(r, 1000));
   }
   throw new Error(`${url} did not come up`);
}
process.on("exit", stopAll);

start("node", ["tests/e2e/catalog/fake-api.mjs", String(API_PORT), String(AUTH_PORT)], {});
start("npx", ["next", "dev", "--webpack", "-p", String(APP_PORT)], {
   NEXT_DIST_DIR: `.next-prep-${APP_PORT}`,
   NEXT_TELEMETRY_DISABLED: "1",
   API_URL: API,
   NEXT_PUBLIC_API_URL: API,
   CATALOG_PREVIEW_TOKEN: "",
   NEXT_PUBLIC_SUPABASE_URL: AUTH,
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
   NEXT_PUBLIC_PREP_ENABLED: "true",
   NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED: "true",
   NEXT_PUBLIC_PRACTICE_ENABLED: "true",
});
await waitFor(`${API}/health`);
await waitFor(`${APP}/login`);
console.log("harness up");

const { identity } = { identity: fixture.identities.unentitled };
const session = { access_token: identity.token, refresh_token: "unused", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: identity.user };
const cookie = { name: `sb-${new URL(AUTH).hostname.split(".")[0]}-auth-token`, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url: APP };

const PAGES = [
   ["home", "/prep", [/Today|daily|goal/i]],
   ["progress", "/prep/progress", [/weak|no weak signal|not enough evidence/i]],
   ["mistakes", "/prep/mistakes", [/mistake|revision|resolved/i]],
   ["external", "/prep/external", [/self-reported|external|assist/i]],
   ["mocks", "/prep/mocks", [/mock|activatable|available/i]],
];

const browser = await chromium.launch();
for (const width of [390, 768, 1440]) {
   for (const scheme of width === 768 ? ["light"] : ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, colorScheme: scheme });
      await context.addCookies([cookie]);
      const page = await context.newPage();
      const problems = [];
      page.on("pageerror", (error) => problems.push(`pageerror ${error.message}`));
      for (const [name, path, expects] of PAGES) {
         const label = `${name} ${width} ${scheme}`;
         await page.goto(`${APP}${path}`, { waitUntil: "networkidle", timeout: 60000 });
         // Loading resolves into either the ready layout or an honest failure with retry — never a blank or spinner forever.
         await page.waitForTimeout(2500);
         const bodyText = await page.evaluate(() => document.body.innerText);
         const rendered = expects.some((pattern) => pattern.test(bodyText));
         check(`${label}: expected content renders`, rendered, rendered ? "" : bodyText.slice(0, 120).replace(/\n/g, " "));
         check(`${label}: no horizontal overflow`, !(await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)));
         check(`${label}: no mastery vocabulary`, !/mastery|mastered|proficien/i.test(bodyText));
         if (width !== 768) await page.screenshot({ path: `${OUT}/prep-${name}-${width}-${scheme}.png`, fullPage: false });
      }
      check(`prep ${width} ${scheme}: no page errors`, problems.length === 0, problems.join(" | ").slice(0, 200));
      await context.close();
   }
}
await browser.close();
console.log(failures.length === 0 ? "ALL PASS" : `FAILURES: ${failures.join(" | ")}`);
stopAll();
process.exit(failures.length === 0 ? 0 : 1);
