import { CANARY, expect, exposures, legacyCourse, test } from "./catalog/harness";

// The owner decision of 2026-12-26 (spec §5.6) resurrected `/learn` as the learning area's entry page: the
// root serves the Learn page itself, while every legacy `/learn/*` deep link keeps its P8 conservation
// redirect to `/tracks`. The chapter routes stay retired; only the root returned.
const [freeChapter, premiumChapter] = legacyCourse.chapters;
const DEEP_PATHS = [
   `/learn/${legacyCourse.slug}`,
   `/learn/${legacyCourse.slug}/${freeChapter.slug}`,
   `/learn/${legacyCourse.slug}/${premiumChapter.slug}`,
   "/learn/behavioral-interviews/story-bank",
   "/learn/unknown-course/unknown-chapter",
];

test("/learn answers 200 and every deep /learn path answers 307 with /tracks as its Location", async ({ request }) => {
   const root = await request.get("/learn", { maxRedirects: 0 });
   expect(root.status(), "the Learn root serves its page").toBe(200);
   for (const path of DEEP_PATHS) {
      const response = await request.get(path, { maxRedirects: 0 });
      expect(response.status(), path).toBe(307);
      expect(response.headers().location, path).toBe("/tracks");
   }
});

test("a deep /learn redirect keeps the query string", async ({ request }) => {
   const response = await request.get("/learn/some-course?ref=newsletter&x=1", { maxRedirects: 0 });
   expect(response.status()).toBe(307);
   expect(response.headers().location).toBe("/tracks?ref=newsletter&x=1");
});

test("a browser ends on the Learn page at the root and on /tracks from the deep links — never a legacy page, a blank page or an error", async ({ page, traffic }) => {
   await page.goto("/learn");
   await expect(page, "the root stays on the Learn page").toHaveURL("/learn");
   await expect(page.getByRole("heading", { level: 1, name: "Learn" }), "the Learn landing renders").toBeVisible();
   for (const path of DEEP_PATHS) {
      await page.goto(path);
      await expect(page, path).toHaveURL("/tracks");
      await expect(page.getByRole("heading", { level: 1, name: "Learn in order, one Track at a time." }), path).toBeVisible();
      await expect(page.getByRole("heading", { name: "Interview Paths" }), path).toHaveCount(0);
      await expect(page.getByText("Sign in to read this chapter."), path).toHaveCount(0);
   }
   expect(await exposures(page, await traffic.responses(), CANARY)).toEqual([]);
});
