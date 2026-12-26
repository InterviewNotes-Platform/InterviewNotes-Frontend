import { expect, test } from "./catalog/harness";

test("sitemap lists the public catalog without private workspaces or duplicate URLs", async ({ request }) => {
   const response = await request.get("/sitemap.xml");
   expect(response.status()).toBe(200);
   expect(response.headers()["content-type"]).toContain("application/xml");
   const xml = await response.text();
   const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);

   for (const path of [
      "/",
      "/learn",
      "/tracks",
      "/knowledge",
      "/practice",
      "/pricing",
      "/tracks/catalog-e2e-home",
      "/lessons/catalog-e2e-free",
      "/knowledge/catalog-e2e-sections",
      "/problems/catalog-e2e-related",
   ]) expect(urls).toContain(`https://interviewnotes.io${path}`);

   expect(new Set(urls).size).toBe(urls.length);
   expect(xml).not.toContain("/prepare");
   expect(xml).not.toContain("/account");
   expect(xml).not.toContain("/demo");
   // /progress is private owner state: §5.6 keeps it out of the sitemap although it is a real page.
   expect(urls).not.toContain("https://interviewnotes.io/progress");
});

test("robots.txt names the sitemap, and public pages carry a canonical while private ones are noindex", async ({ request }) => {
   const robots = await (await request.get("/robots.txt")).text();
   expect(robots).toContain("Sitemap: https://interviewnotes.io/sitemap.xml");

   const lesson = await request.get("/lessons/catalog-e2e-free");
   expect(await lesson.text()).toContain('<link rel="canonical" href="https://interviewnotes.io/lessons/catalog-e2e-free"');
   expect(lesson.headers()["x-robots-tag"]).toBeUndefined();

   for (const path of ["/login", "/signup", "/account/billing"]) {
      expect((await request.get(path)).headers()["x-robots-tag"], path).toBe("noindex, nofollow");
   }
});

test("only the host's own netlify.app address redirects to the public origin", async ({ request }) => {
   const moved = await request.get("/tracks?x=1", { headers: { host: "interviewnote-s.netlify.app" }, maxRedirects: 0 });
   expect(moved.status()).toBe(308);
   expect(moved.headers()["location"]).toBe("https://interviewnotes.io/tracks?x=1");

   const branch = await request.get("/tracks", { headers: { host: "dev--interviewnote-s.netlify.app" }, maxRedirects: 0 });
   expect(branch.status()).toBe(200);
});
