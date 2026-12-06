import { chromium } from "playwright";
const browser = await chromium.launch();
const ctx = await browser.newContext({ javaScriptEnabled: false });
const page = await ctx.newPage();
await page.goto("http://127.0.0.1:3100/lessons/local-free-lesson", { waitUntil: "load", timeout: 30000 });
const result = await page.evaluate(() => {
   const links = [...document.querySelectorAll("a[href]")].map((a) => a.getAttribute("href"));
   return {
      h1: document.querySelector("h1")?.textContent?.trim() ?? null,
      practiceLinks: links.filter((h) => h?.includes("practice")).length,
      problemLinks: links.filter((h) => h?.startsWith("/problems/")).length,
      lessonLinks: links.filter((h) => h?.startsWith("/lessons/")).length,
      knowledgeLinks: links.filter((h) => h?.startsWith("/knowledge/")).length,
      bodyText: document.body.innerText.length,
      hasNext: document.body.innerText.includes("Next"),
   };
});
console.log(JSON.stringify(result));
await browser.close();
