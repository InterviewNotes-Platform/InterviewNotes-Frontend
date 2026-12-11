import { expect, test } from "./catalog/harness";

test("sitemap lists the public catalog without private workspaces or duplicate URLs", async ({ request }) => {
   const response = await request.get("/sitemap.xml");
   expect(response.status()).toBe(200);
   expect(response.headers()["content-type"]).toContain("application/xml");
   const xml = await response.text();
   const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map(([, url]) => url);

   for (const path of [
      "/",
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
});
