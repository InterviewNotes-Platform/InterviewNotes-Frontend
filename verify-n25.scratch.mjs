// N2/N5 verification: sidebar fold uniformity + one-chapter lesson chapter count.
import { spawn } from "node:child_process";
import { chromium } from "@playwright/test";

const ROOT = "/home/ubuntu/repos/InterviewNotes-Frontend";
const [API_PORT, AUTH_PORT, APP_PORT] = [3181, 3182, 3183];
const API = `http://127.0.0.1:${API_PORT}`;
const APP = `http://localhost:${APP_PORT}`;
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
   NEXT_DIST_DIR: `.next-n25-${APP_PORT}`,
   NEXT_TELEMETRY_DISABLED: "1",
   API_URL: API,
   NEXT_PUBLIC_API_URL: API,
   CATALOG_PREVIEW_TOKEN: "",
   NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${AUTH_PORT}`,
   NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: "smoke-key",
});
await waitFor(`${API}/health`);
await waitFor(`${APP}/`);
console.log("harness up");

const browser = await chromium.launch();
// find a real one-chapter lesson route and a problem route from the catalog
const catalogItems = await (await fetch(`${API}/catalog/items?limit=100`)).json().catch(() => null);
const browser2 = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await browser2.newPage();

// N5: a one-chapter lesson — the free e2e lesson has one h2.
await page.goto(`${APP}/lessons/catalog-e2e-free`, { waitUntil: "networkidle", timeout: 60000 });
await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20000 });
const ofZero = await page.getByText(/chapter 1 of 0|1 \/ 0/i).count();
const ariaOfZero = await page.locator('[aria-label*="of 0"]').count();
check("N5: no 'of 0' chapter count anywhere on a one-chapter lesson", ofZero === 0 && ariaOfZero === 0, `visible=${ofZero} aria=${ariaOfZero}`);
const chapterText = await page.getByText(/chapter/i).allTextContents().catch(() => []);
console.log("PROBE chapter texts:", JSON.stringify(chapterText.slice(0, 6)));
const ariaLabels = await page.locator("[aria-label*=hapter]").evaluateAll((els) => els.map((el) => el.getAttribute("aria-label")));
console.log("PROBE aria chapter labels:", JSON.stringify(ariaLabels));

// N2: at 1440 the sidebar renders the same on a lesson and a problem — both auto-expanded.
for (const [type, slug] of [["lessons", "catalog-e2e-free"], ["problems", "catalog-e2e-related"]]) {
   await page.goto(`${APP}/${type}/${slug}`, { waitUntil: "networkidle", timeout: 60000 });
   await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20000 });
   const rail = page.getByRole("complementary", { name: "Track navigation" });
   const railVisible = await rail.count();
   if (railVisible === 0) {
      console.log(`PROBE ${type}: no rail (outline absent for this item)`);
      continue;
   }
   const expanded = await page.locator("[data-reader]").getAttribute("data-reader-sidebar-state");
   const sidebarVisible = await page.locator(".reader-sidebar").first().isVisible().catch(() => false);
   console.log(`PROBE ${type} at 1440: state=${expanded} sidebarVisible=${sidebarVisible}`);
   check(`N2: ${type} sidebar auto-expanded at 1440`, sidebarVisible === true, `state=${expanded}`);
}
// N2: fold toggle persists across page types — open on the lesson, still open after navigating to a problem.
await page.goto(`${APP}/lessons/catalog-e2e-free`, { waitUntil: "networkidle", timeout: 60000 });
const toggle = page.getByRole("button", { name: /Track sidebar/ });
if (await toggle.count()) {
   const expandedBefore = await page.locator("[data-reader]").getAttribute("data-reader-sidebar-state");
   if (expandedBefore !== "open") {
      await page.getByRole("button", { name: "Expand Track sidebar" }).click();
   }
   // collapse explicitly, then verify the problem page also starts collapsed
   const stateNow = await page.locator("[data-reader]").getAttribute("data-reader-sidebar-state");
   if (stateNow === "open") await page.getByRole("button", { name: "Collapse Track sidebar" }).click();
   await page.goto(`${APP}/problems/catalog-e2e-related`, { waitUntil: "networkidle", timeout: 60000 });
   await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20000 });
   const stateOnProblem = await page.locator("[data-reader]").getAttribute("data-reader-sidebar-state");
   check("N2: the explicit fold carries across page types", stateOnProblem === "closed", `state=${stateOnProblem}`);
}
// N2 static-page leg: the fold carries onto a statically rendered Module page through the pre-paint record.
// The check is two-part: <html> carries the override before hydration finishes, and the rail obeys it.
const tracks = await (await fetch(`${API}/catalog/tracks`)).json().catch(() => null);
const track = tracks?.items?.find((item) => item.slug?.includes("catalog-e2e")) ?? tracks?.items?.[0];
if (track) {
   const detail = await (await fetch(`${API}/catalog/tracks/${track.slug}`)).json().catch(() => null);
   const moduleKey = detail?.modules?.[0]?.key ?? detail?.modules?.[0]?.module_key;
   if (moduleKey) {
      // fold closed first, on the lesson
      await page.goto(`${APP}/lessons/catalog-e2e-free`, { waitUntil: "networkidle", timeout: 60000 });
      for (let attempt = 0; attempt < 3; attempt++) {
         const stateNow = await page.locator("[data-reader]").getAttribute("data-reader-sidebar-state").catch(() => null);
         if (stateNow === "closed") break;
         await page.getByRole("button", { name: /Track sidebar/ }).first().click();
         await page.waitForTimeout(200);
      }
      await page.goto(`${APP}/tracks/${track.slug}/modules/${moduleKey}`, { waitUntil: "domcontentloaded", timeout: 60000 });
      // as early as the parser allows: the override must already record the fold
      const override = await page.evaluate(() => document.documentElement.dataset.readerSidebarOverride ?? null);
      check("N2: the pre-paint record carries the fold onto the static Module page", override === "closed", `override=${override}`);
      await page.getByRole("heading", { level: 1 }).waitFor({ timeout: 20000 });
      const sidebarVisible = await page.locator(".reader-sidebar").first().isVisible().catch(() => false);
      check("N2: the stored fold holds on the static Module page", sidebarVisible === false, `visible=${sidebarVisible}`);
      // and back the other way: an explicit open survives the same crossing
      const toggleOnModule = page.getByRole("button", { name: /Track sidebar/ });
      if (await toggleOnModule.count()) {
         await page.getByRole("button", { name: "Expand Track sidebar" }).click();
         await page.goto(`${APP}/tracks/${track.slug}/modules/${moduleKey}`, { waitUntil: "domcontentloaded", timeout: 60000 });
         const overrideOpen = await page.evaluate(() => document.documentElement.dataset.readerSidebarOverride ?? null);
         check("N2: a stored open is recorded before paint the same way", overrideOpen === "open", `override=${overrideOpen}`);
      }
   } else {
      console.log("PROBE no module key in catalog detail; static-page leg skipped");
   }
} else {
   console.log("PROBE no track in catalog; static-page leg skipped");
}
await browser2.close();
await browser.close();
console.log(failures.length === 0 ? "ALL PASS" : `FAILURES: ${failures.join(" | ")}`);
stopAll();
process.exit(failures.length === 0 ? 0 : 1);
