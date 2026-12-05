import { chromium } from "playwright";
const browser = await chromium.launch();
const rows = [];
for (let i = 0; i < 3; i++) {
   const page = await browser.newPage();
   const t0 = Date.now();
   await page.goto("http://127.0.0.1:3100/problems/local-practice-problem", { waitUntil: "domcontentloaded" });
   await page.waitForSelector("[data-lazy-variant]");
   // A reader scrolling steadily to the bottom in steps, pausing a beat per screenful.
   for (let y = 0; y < 12; y++) {
      await page.mouse.wheel(0, 800);
      await page.waitForTimeout(400);
   }
   const result = await page.evaluate(() => {
      const el = document.querySelector("[data-lazy-outcome]");
      return {
         outcome: el?.getAttribute("data-lazy-outcome"),
         marks: performance.getEntriesByType("mark").filter((m) => m.name.startsWith("lazy-")).map((m) => `${m.name}@${Math.round(m.startTime)}`),
      };
   });
   rows.push({ run: i, wall: Date.now() - t0, ...result });
   await page.close();
}
await browser.close();
console.log(JSON.stringify(rows));
