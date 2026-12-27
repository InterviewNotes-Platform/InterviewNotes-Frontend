import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";

const fixture = JSON.parse(readFileSync("tests/e2e/catalog/fixture.json", "utf8"));
const identity = fixture.identities.entitled;
const session = {
   access_token: identity.token,
   refresh_token: "e2e-unused-refresh-token",
   token_type: "bearer",
   expires_in: 3600,
   expires_at: 4102444800,
   user: identity.user,
};
const cookieName = "sb-127-auth-token";
const cookieValue = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;

// The practice double at the network edge: capability ready, and either no attempts (closed box + line)
// or a submitted one (open box). The harness fake-api does not serve /me/practice at all.
function practiceRoutes(page, attempts) {
   return page.route("**/me/practice/**", (route) => {
      const url = route.request().url();
      if (url.includes("capability")) {
         return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ practice_available: true, practice_ready: true, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null, seniorities: ["senior", "staff"] }) });
      }
      if (url.includes("/attempts")) {
         return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: attempts, next_cursor: null }) });
      }
      if (url.includes("preference")) {
         return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ target_seniority: null }) });
      }
      return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "unscripted" }) });
   });
}

const CONTENT = "problem.p4-sd-complete";
const browser = await chromium.launch();
for (const [w, h, tag] of [[390, 844, "390"], [1280, 900, "1280"]]) {
   for (const state of ["closed", "open"]) {
      const attempts =
         state === "open"
            ? [{ id: "att-shot-1", content_id: CONTENT.replace("problem.", "problem.") , mode: "self", target_seniority: "senior", status: "submitted", stages_done: 6, stages_total: 6, updated_at: "2026-12-20T10:00:00.000Z", created_at: "2026-12-20T09:00:00.000Z", submitted_at: "2026-12-20T10:00:00.000Z" }]
            : [];
      const context = await browser.newContext({ viewport: { width: w, height: h } });
      const page = await context.newPage();
      await practiceRoutes(page, attempts);
      await context.addCookies([{ name: cookieName, value: cookieValue, url: "http://localhost:3100" }]);
      const resp = await page.goto(`http://localhost:3100/problems/p4-sd-complete`, { waitUntil: "networkidle" });
      // Let the reads resolve.
      await page.waitForTimeout(1500);
      const probe = await page.evaluate(() => {
         const box = document.querySelector("[data-summary-place]");
         const line = document.querySelector("[data-practice-first-line]");
         return { open: box?.hasAttribute("open") ?? null, line: line !== null };
      });
      console.log(tag, state, resp?.status(), JSON.stringify(probe));
      await page.evaluate(() => window.scrollTo(0, 260));
      await page.waitForTimeout(300);
      await page.screenshot({ path: `/tmp/rd1-${state}-${tag}.png`, fullPage: false });
      await context.close();
   }
}
await browser.close();
