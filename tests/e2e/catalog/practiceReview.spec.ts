import { expect, B1_ORIGIN, test } from "./harness";

test.use({ baseURL: B1_ORIGIN, identity: "unentitled" });

for (const colorScheme of ["light", "dark"] as const) {
   for (const width of [390, 768, 1440] as const) {
      test.describe(`${colorScheme} at ${width}px`, () => {
         test.use({ colorScheme, viewport: { width, height: 900 } });

         test("a terminal review wraps long authored text and renders safe markdown", async ({ page, traffic }, testInfo) => {
            traffic.acknowledgeConsoleError({ reason: "the expected first read of an absent preparation mistake draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
            await page.goto("/practice/attempts/22222222-2222-4222-8222-222222222222");
            await page.getByRole("button", { name: "Your work and the reference" }).click();

            await expect(page.getByRole("heading", { name: "Harness sources" })).toBeVisible();
            await expect(page.getByRole("link", { name: "Harness guide" })).toHaveAttribute("href", "https://example.com/harness-reference-guide");
            const widths = await page.evaluate(() => ({ viewport: window.innerWidth, document: document.documentElement.scrollWidth, body: document.body.scrollWidth }));
            expect(widths.document).toBeLessThanOrEqual(widths.viewport);
            expect(widths.body).toBeLessThanOrEqual(widths.viewport);
            await page.screenshot({ path: testInfo.outputPath(`practice-review-${width}-${colorScheme}.png`), fullPage: true });
         });
      });
   }
}

test("a four-column table keeps ordinary words whole at 390 px", async ({ page, traffic }) => {
   traffic.acknowledgeConsoleError({ reason: "the expected first read of an absent preparation mistake draft", matches: (error) => error.includes("Failed to load resource: the server responded with a status of 404") });
   await page.setViewportSize({ width: 390, height: 900 });
   await page.goto("/practice/attempts/22222222-2222-4222-8222-222222222222");
   await page.getByRole("button", { name: "Your work and the reference" }).click();

   const table = page.getByRole("region", { name: "Harness reference" }).locator("table");
   await expect(table).toBeVisible();
   const probeWords = ["alphabetically", "benchmarking", "configuration", "deterministically", "estimation", "factorization", "granularity", "codealphabet"];
   const outcome = await table.evaluate((node, probes) => {
      const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
      const textNodes: Text[] = [];
      let current = walker.nextNode();
      while (current) {
         textNodes.push(current as Text);
         current = walker.nextNode();
      }
      const rectCounts = Object.fromEntries(
         probes.map((probe) => {
            const textNode = textNodes.find((candidate) => candidate.data.includes(probe));
            if (!textNode) return [probe, 0];
            const at = textNode.data.indexOf(probe);
            const range = document.createRange();
            range.setStart(textNode, at);
            range.setEnd(textNode, at + probe.length);
            return [probe, range.getClientRects().length];
         }),
      );
      const wrapper = node.parentElement;
      return {
         rectCounts,
         wrapperClient: wrapper?.clientWidth ?? 0,
         wrapperScroll: wrapper?.scrollWidth ?? 0,
         viewport: window.innerWidth,
         document: document.documentElement.scrollWidth,
         body: document.body.scrollWidth,
      };
   }, probeWords);

   expect(outcome.rectCounts).toEqual(Object.fromEntries(probeWords.map((probe) => [probe, 1])));
   expect(outcome.wrapperScroll).toBeGreaterThan(outcome.wrapperClient);
   expect(outcome.document).toBeLessThanOrEqual(outcome.viewport);
   expect(outcome.body).toBeLessThanOrEqual(outcome.viewport);
});
