import { chromium } from "@playwright/test";
import { readFileSync } from "node:fs";
const fixture = JSON.parse(readFileSync("tests/e2e/catalog/fixture.json", "utf8"));
const identity = fixture.identities.entitled;
const session = { access_token: identity.token, refresh_token: "e2e-unused-refresh-token", token_type: "bearer", expires_in: 3600, expires_at: 4102444800, user: identity.user };
const cookieValue = `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`;
const browser = await chromium.launch();
const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
const page = await context.newPage();
page.on("console", (m) => console.log("CONSOLE:", m.text().slice(0, 120)));
page.on("request", (r) => { if (r.url().includes("practice") || r.url().includes("auth")) console.log("REQ:", r.url().slice(0, 110)); });
page.on("response", (r) => { if (r.url().includes("practice") || r.url().includes("auth")) console.log("RESP:", r.status(), r.url().slice(0, 90)); });
await page.route("**/me/practice/**", (route) => {
   const url = route.request().url();
   if (url.includes("capability")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ practice_available: true, practice_ready: true, ai_available: false, voice_available: false, plan: "free", consent: { practice_data: "accepted", practice_ai: "accepted" }, limits: null, seniorities: ["senior", "staff"] }) });
   if (url.includes("/attempts")) return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ items: [], next_cursor: null }) });
   return route.fulfill({ status: 404, contentType: "application/json", body: JSON.stringify({ detail: "unscripted" }) });
});
await context.addCookies([{ name: "sb-127-auth-token", value: cookieValue, url: "http://localhost:3100" }]);
await page.goto("http://localhost:3100/problems/p4-sd-complete", { waitUntil: "networkidle" });
await page.waitForTimeout(2500);
const probe = await page.evaluate(() => ({
   line: document.querySelector("[data-practice-first-line]") !== null,
   card: document.querySelector("[data-practice-card]") !== null,
   cardText: document.querySelector("[data-practice-card]")?.textContent?.slice(0, 120) ?? null,
}));
console.log("PROBE:", JSON.stringify(probe));
await browser.close();
