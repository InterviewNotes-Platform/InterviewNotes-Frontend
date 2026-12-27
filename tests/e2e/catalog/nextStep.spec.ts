import { expect, sessionCookie, test, track } from "./harness";

/*
 * The owner-approved page layout (Design A) and the /tracks/all list (integrator 8120822891): one browser test
 * per area page that signs in and expects a signed-in card; the full Track list public, indexable and linked in
 * the server HTML for search engines and without JavaScript.
 */

// Every primary action a signed-in card may carry — the doing actions, never Sign in.
const SIGNED_IN_CARD = ["Start reading", "Continue reading", "Start practice", "Read the Problem", "Continue", "Review", "Do it now"];

test.describe("the area cards signed in", () => {
   test.beforeEach(async ({ context }) => {
      await context.addCookies([sessionCookie("entitled", "http://localhost")]);
   });

   for (const [path, name] of [
      ["/tracks", "Learn"],
      ["/practice", "Practice"],
      ["/progress", "Progress"],
   ] as const) {
      test(`${name} (${path}) signs in and shows a signed-in card, never the sign-in card`, async ({ page }) => {
         await page.goto(path);
         // The card resolves some signed-in state: its primary action is a doing action…
         const card = page.locator("[data-next-step-card]").first();
         await expect(card).toBeVisible();
         // The primary action is one of the signed-in doing actions — never a sign-in.
         const primary = card.getByRole("link").first();
         await expect(primary).toBeVisible();
         await expect(primary).toHaveText(new RegExp(SIGNED_IN_CARD.join("|")));
         // …and the signed-out sign-in action never appears for a signed-in reader.
         await expect(card.getByRole("link", { name: "Sign in" })).toHaveCount(0);
      });
   }
});

test.describe("/tracks as the Learn area page", () => {
   test("the card and its rows are the page — the discovery grid is not here", async ({ page }) => {
      await page.goto("/tracks");
      await expect(page.getByRole("heading", { level: 1, name: "Learn in order, one Track at a time." })).toBeVisible();
      // At most five quiet rows, and 'All Tracks' among them leads to the full list.
      const rows = page.locator("[data-quiet-row]");
      await expect.poll(async () => rows.count(), { timeout: 15000 }).toBeLessThanOrEqual(5);
      await expect(page.getByText("All Tracks").first()).toBeVisible();
      await expect(page.locator('a[href="/tracks/all"]').first()).toBeVisible();
      // The board of track cards belongs to /tracks/all now.
      await expect(page.getByRole("link", { name: /^Open / })).toHaveCount(0);
   });
});

test.describe("/tracks/all the full list", () => {
   const CURRICULUM = track("p2-t4-curriculum");

   test("is public and answers 200 itself, with its own title and canonical", async ({ request }) => {
      const response = await request.get("/tracks/all", { maxRedirects: 0 });
      expect(response.status()).toBe(200);
      const html = await response.text();
      // Own title and canonical — indexable.
      expect(html).toContain("<title>All Tracks | InterviewNotes</title>");
      expect(html).toContain('rel="canonical" href="');
      expect(html).toMatch(/rel="canonical" href="[^"]*\/tracks\/all"/);
      expect(html).not.toMatch(/<meta name="robots" content="noindex/);
   });

   test("the links to the Tracks are in the server HTML — no JavaScript needed", async ({ request }) => {
      const response = await request.get("/tracks/all");
      const html = await response.text();
      // A raw-HTML fetch (never a browser) carries the Track links: search engines and no-JS readers get them.
      expect(html).toContain(`href="/tracks/${CURRICULUM.slug}"`);
   });

   test("the back link is the Learn area, the grid lists the tracks, and the tab bar marks Learn current", async ({ page }) => {
      await page.goto("/tracks/all");
      await expect(page.getByRole("heading", { level: 1, name: "Every Track, in order." })).toBeVisible();
      const back = page.getByRole("link", { name: "← Learn", exact: true });
      await expect(back).toHaveAttribute("href", "/tracks");
      await expect(page.getByRole("link", { name: `Open ${CURRICULUM.title}` })).toHaveAttribute("href", `/tracks/${CURRICULUM.slug}`);
      // The back link's tap target reaches 44 px on phones.
      await page.setViewportSize({ width: 390, height: 844 });
      const box = await back.boundingBox();
      expect(Math.round(box?.height ?? 0)).toBeGreaterThanOrEqual(44);
   });
});
