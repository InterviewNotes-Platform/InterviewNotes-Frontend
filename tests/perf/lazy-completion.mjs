#!/usr/bin/env node
// Measures what browser-perf's waterfall does not capture: the wall-clock time from navigation start until the lazy
// loader reports every chunk settled (`data-lazy-outcome="complete"`), plus the marks the loader writes per chunk.
//   node tests/perf/lazy-completion.mjs <url> <runs>
import { chromium } from "playwright";

const url = process.argv[2];
const runs = Number(process.argv[3] ?? 5);
const browser = await chromium.launch();
const rows = [];

for (let i = 0; i < runs; i++) {
   const page = await browser.newPage();
   const t0 = Date.now();
   await page.goto(url, { waitUntil: "domcontentloaded" });
   try {
      await page.waitForSelector('[data-lazy-outcome="complete"], [data-lazy-outcome="stale"], [data-lazy-outcome="failed"]', { timeout: 30000 });
   } catch {
      // baseline or broken variant: no loader present
   }
   const outcome = await page.evaluate(() => {
      const el = document.querySelector("[data-lazy-outcome]");
      const marks = performance.getEntriesByType("mark").filter((m) => m.name.startsWith("lazy-")).map((m) => `${m.name}@${Math.round(m.startTime)}`);
      return { outcome: el?.getAttribute("data-lazy-outcome") ?? "none", variant: el?.getAttribute("data-lazy-variant") ?? "baseline", marks };
   });
   rows.push({ run: i, ms: Date.now() - t0, ...outcome });
   await page.close();
}
await browser.close();
console.log(JSON.stringify(rows, null, 1));
