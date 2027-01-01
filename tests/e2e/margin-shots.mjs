// Standalone screenshot harness for the margin workspace (PR evidence). Not part of `playwright test`.
// Same fake-services pattern as practice-workspace.smoke.mjs, on its own ports. Produces desktop and phone
// screenshots, light and dark, of the real implementation.
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "@playwright/test";
import { build } from "esbuild";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const fixture = JSON.parse(readFileSync(new URL("./catalog/fixture.json", import.meta.url), "utf8"));
const [API_PORT, AUTH_PORT, APP_PORT] = [4171, 4172, 4173];
const API = `http://127.0.0.1:${API_PORT}`;
const AUTH = `http://127.0.0.1:${AUTH_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
const SHOTS = process.env.SHOTS_DIR || "/tmp/margin-shots";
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

async function loadFakes() {
   const out = mkdtempSync(join(tmpdir(), "margin-shots-fakes-"));
   const file = join(out, "fakes.mjs");
   await build({
      stdin: { contents: `export * from "./src/lib/practice-workspace/fakeApi"; export * from "./src/lib/practice-workspace/fakeAttempts"; export { PRACTICE_TERMS_VERSION } from "./src/lib/practice-terms";`, resolveDir: ROOT, loader: "ts" },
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
const SD = "problem.llm-attribute-extraction-pipeline";

function makeServer(fakes) {
   const api = fakes.createFakePracticeApi();
   const own = api.signIn("learner");
   const store = fakes.installFakeAttempts(api, { consent: { requiredVersion: fakes.PRACTICE_TERMS_VERSION, accepted: true } });
   async function handle(route) {
      const request = route.request();
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
      const headers = {};
      for (const [name, value] of Object.entries(request.headers())) {
         headers[name === "authorization" ? "Authorization" : name === "idempotency-key" ? "Idempotency-Key" : name] = name === "authorization" ? `Bearer ${own}` : value;
      }
      const response = await api.fetch(request.url(), { method: request.method(), headers, body: request.postData() ?? undefined });
      return route.fulfill({ status: response.status, headers: { ...CORS, "content-type": "application/json" }, body: await response.text() });
   }
   async function seed(contentId, seniority, key) {
      const response = await api.fetch(`${API}/me/practice/attempts`, { method: "POST", headers: { Authorization: `Bearer ${own}`, "Idempotency-Key": key }, body: JSON.stringify({ content_id: contentId, mode: "self", target_seniority: seniority }) });
      return (await response.json()).id;
   }
   return { api, store, handle, seed };
}

const fakes = await loadFakes();
start("node", ["tests/e2e/catalog/fake-api.mjs", String(API_PORT), String(AUTH_PORT)], {});
start("npx", ["next", "dev", "--webpack", "-p", String(APP_PORT)], {
   NEXT_DIST_DIR: `.next-shots-${APP_PORT}`,
   NEXT_TELEMETRY_DISABLED: "1",
   API_URL: API,
   NEXT_PUBLIC_API_URL: API,
   CATALOG_PREVIEW_TOKEN: "",
   NEXT_PUBLIC_SUPABASE_URL: AUTH,
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
   NEXT_PUBLIC_PRACTICE_ENABLED: "true",
});
await Promise.all([waitFor(`${API}/health`), waitFor(`${APP}/login`)]);

const browser = await chromium.launch();
try {
   for (const scheme of ["light", "dark"]) {
      for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
         const server = makeServer(fakes);
         const context = await browser.newContext({ viewport, colorScheme: scheme });
         await context.addCookies([cookie]);
         await context.route(`${API}/me/practice**`, server.handle);
         const page = await context.newPage();
         const id = await server.seed(SD, "senior", `shots-${scheme}-${viewport.width}`);
         await page.goto(`${APP}/practice/attempts/${id}`);
         await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 60000 });
         // Below 1280 the margin starts folded: open it so the shots show the working surfaces.
         // Wait for the lazy margin aside first — judging the fold state before it renders never clicks.
         await page.locator("aside[aria-label='Notes in the margin']").first().waitFor({ timeout: 30000 });
         const opener = page.getByRole("button", { name: "Open the margin" });
         if ((await opener.count()) > 0) await opener.first().click();
         await page.getByRole("textbox", { name: "Restate the task" }).waitFor({ timeout: 30000 });
         await page.getByRole("textbox", { name: "Restate the task" }).fill("Let a reader borrow a book from any branch.");
         await page.waitForTimeout(600);
         const widthName = viewport.width >= 1000 ? "desktop" : "phone";
         await page.screenshot({ path: `${SHOTS}/margin-frame-${widthName}-${scheme}-${viewport.width}.png` });
         // The design stage, with the drawing beside the margin.
         if (viewport.width < 768) await page.locator("#practice-stage-select").selectOption("design");
         else await page.getByRole("navigation", { name: "Interview stages" }).getByRole("button", { name: /^Design/ }).click();
         await page.getByRole("heading", { level: 1, name: "Design" }).waitFor();
         await page.waitForTimeout(800);
         await page.screenshot({ path: `${SHOTS}/margin-design-${widthName}-${scheme}-${viewport.width}.png` });
         await context.close();
         console.log(`shot ${widthName} ${scheme} ${viewport.width}`);
      }
   }
} finally {
   await browser.close();
   stopAll();
}
console.log("done");
