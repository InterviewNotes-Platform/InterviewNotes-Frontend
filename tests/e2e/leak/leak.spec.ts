import type { Page } from "@playwright/test";
import { appendFileSync, cpSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { P3_CANARIES, P4_CANARIES, P4_CLARIFICATION_QUESTION_CANARY, P4_TARGET_TITLE_CANARY, PROTECTED_CANARIES } from "../../leak/canaries";
import { findMaterializedRoutes, format, prerendered, scanNextBuild, scanResponse, walk } from "../../leak/scanner";
import fixture from "../catalog/fixture.json";
import { ITEM_API_ORIGIN, PREVIEW_DIST, PREVIEW_ORIGIN, PRODUCTION_ORIGIN, READER_ORIGIN, canonical, expect, exposures, exposuresMany, inlinedRsc, item, test, track } from "../catalog/harness";

const sorted = (values: string[]) => [...values].sort();
const holds = (record: object) => PROTECTED_CANARIES.filter((canary) => JSON.stringify(record).includes(canary));

// The transitional Study reader renders every released section, with Practice/review material closed rather than removed.
const studyVisible = (record: object): object => record;

// Every catalog route the fixture serves, with the canaries its Study surface is meant to carry.
const ROUTES = [...fixture.items, ...fixture.tracks].map((record) => ({
   route: canonical(record.id),
   expected: holds(studyVisible(record)),
   premium: "access" in record && record.access === "premium",
}));
/* X-3 (reading-depth amendment 2026-12-25): the authored titles of withheld sections are deliberately disclosed in
   the locked-part note — the owner accepted exactly that, and nowhere else. A canary embedded in such a title
   therefore legitimately reaches raw channels (HTML, RSC, the API payload itself); what never changes is that every
   other canary — bodies, ids, types — is zero-tolerance everywhere, and that the title canaries render only inside
   the disclosure, which the browser scan pins at DOM level. The exemption is computed from the fixture and pinned to
   exactly the two known title canaries so a future one forces a conscious review here; neither appears in any body. */
const PREMIUM_TITLES = fixture.items.flatMap((record) => (record.sections ?? []).filter((section) => section.access === "premium").map((section) => section.title ?? ""));
const TITLE_DISCLOSED_CANARIES = PROTECTED_CANARIES.filter((canary) => PREMIUM_TITLES.some((title) => title.includes(canary)));
const ZERO_TOLERANCE_CANARIES = PROTECTED_CANARIES.filter((canary) => !TITLE_DISCLOSED_CANARIES.includes(canary));

// P4: every Problem served with a spine, with the ids and titles of its premium sections (S-ENT-1b).
const P4_ROUTES = fixture.items
   .filter(({ id }) => id.startsWith("problem.p4-"))
   .map(({ id }) => {
      const sections = item(id).sections ?? [];
      return { id, route: canonical(id), withheld: sections.filter(({ access }) => access === "premium"), released: sections.find(({ access, type }) => access === "free" && type !== "hint")! };
   });
// Every withheld title of the P4 fixtures, not only the canary-bearing ones: each is an approved disclosure inside
// the locked-part note and zero-tolerance everywhere else in the visible DOM (integrator, 8087467208). The check is
// scoped to the owning Problem's own route, and it matches a whole text node exactly: a title is a substring of
// ordinary prose and even of public chrome ("Evaluation" inside the chapter "Evaluation and scale"), so a substring
// test cannot tell a leak from a coincidence even in principle — while every structural leak (a heading, a card, the
// disclosure's own list item) renders the title as its own text node.
const P4_TITLES_BY_ROUTE = new Map(P4_ROUTES.map(({ route, withheld }) => [route, withheld.map((section) => section.title).filter((title): title is string => typeof title === "string" && title.trim().length > 0)]));
// Fixture premium section titles are deliberately distinct from approved fixed chapter names, so a title match means the section title leaked rather than public reader chrome.
// An element id in HTML (id="x") or a prop in an RSC payload ("id":"x", escaped when inlined).
const idPattern = (id: string) => new RegExp(`id\\\\?"?[=:]\\\\?"${id}\\\\?"`);
// What a reveal could have left behind (S-PST-1): cookies, storage as sorted key/value pairs, every IndexedDB record, and the address.
const remembered = (page: Page) =>
   page.evaluate(async () => {
      const pairs = (store: Storage) => Object.keys(store).sort().map((key) => `${key}=${store.getItem(key)}`);
      const show = (value: unknown) => {
         try {
            return JSON.stringify(value) ?? String(value);
         } catch {
            return String(value);
         }
      };
      // Read-only: opening without a version never upgrades, and a readonly transaction cannot write.
      const read = (name: string) =>
         new Promise<string>((resolve) => {
            const request = indexedDB.open(name);
            request.onerror = () => resolve(`${name}: unreadable`);
            request.onsuccess = () => {
               const db = request.result;
               const stores = [...db.objectStoreNames];
               if (stores.length === 0) return (db.close(), resolve(`${name} v${db.version}: no stores`));
               const tx = db.transaction(stores, "readonly");
               const dumps = stores.map(
                  (store) =>
                     new Promise<string>((done) => {
                        const keys = tx.objectStore(store).getAllKeys();
                        const values = tx.objectStore(store).getAll();
                        values.onsuccess = () => done(`${store}: ${show(keys.result)} ${show(values.result)}`);
                        values.onerror = () => done(`${store}: unreadable`);
                     })
               );
               Promise.all(dumps).then((all) => (db.close(), resolve(`${name} v${db.version}: ${all.join(" | ")}`)));
            };
         });
      const names = ((await indexedDB.databases?.()) ?? []).map(({ name }) => name!).sort();
      return {
         cookie: document.cookie,
         local: pairs(localStorage),
         session: pairs(sessionStorage),
         databases: await Promise.all(names.map(read)),
         search: location.search,
         hash: location.hash,
      };
   });
// A title as the channel writes it: HTML-escaped between tags, or a JSON string value (escaped quotes when inlined) in RSC.
const titlePattern = (channel: "HTML" | "inlined RSC" | "fetched RSC", title: string) => {
   const written = channel === "HTML" ? title.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;") : JSON.stringify(title).slice(1, -1);
   return new RegExp(`[>"]${written.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\\\?[<"]`);
};
// Small enough that one chunk's sequential navigations stay well inside the test timeout on a contended runner.
const BROWSER_CHUNK = 8;
const BROWSER_CHUNKS = Array.from({ length: Math.ceil(ROUTES.length / BROWSER_CHUNK) }, (_, index) => ROUTES.slice(index * BROWSER_CHUNK, (index + 1) * BROWSER_CHUNK));
test("the chunks of the signed-out and unentitled route tests hold every catalog route exactly once", () => {
   const chunked = BROWSER_CHUNKS.flat().map(({ route }) => route);
   expect(chunked).toEqual(ROUTES.map(({ route }) => route));
   expect(new Set(chunked).size, "a route is in two chunks").toBe(chunked.length);
   expect(chunked.length).toBe(fixture.items.length + fixture.tracks.length);
});
const PROBLEM = canonical("problem.t24-premium-solution");
const NEIGHBOURS = ["lesson.t24-premium-body", "knowledge.t24-premium-deep-dive"].map((id) => ({
   route: canonical(id),
   title: item(id).title,
}));

// P3: a readable Lesson whose Next is the locked premium Lesson, inside a Track that lists both.
const GATED = {
   track: track("p3-gated"),
   open: canonical("lesson.p3-gate-open"),
   locked: canonical("lesson.p3-locked-premium"),
   lockedItem: item("lesson.p3-locked-premium"),
};
const GATED_TRACK = canonical("track.p3-gated");

const BUILDS = [
   { name: "production", dist: ".next" },
   { name: "preview", dist: PREVIEW_DIST },
];

// Every test here reads the builds or the servers and writes only to its own temporary copy, so they run apart: one file is over a third of the suite's time, and a shard cannot split it otherwise.
test.describe.configure({ mode: "parallel" });

test.describe("build output", () => {
   for (const { name, dist } of BUILDS) {
      test.describe(`${name} build (${dist})`, () => {
         test("holds no premium canary, and every class of artifact was read", () => {
            const { findings, scanned } = scanNextBuild(dist);
            expect(format(findings)).toEqual([]);
            for (const kind of ["static", "server-app", "server-chunks", "server-other", "root"]) {
               expect(scanned[kind] ?? 0, `no ${kind} files scanned`).toBeGreaterThan(0);
            }
            expect(scanned.static, "no client JavaScript scanned").toBeGreaterThan(10);
         });

         test("is scanned by a scanner that finds a canary planted in each class of a copy of it", () => {
            const copy = mkdtempSync(join(tmpdir(), "leak-build-"));
            try {
               cpSync(dist, copy, { recursive: true, filter: (source) => !source.startsWith(join(dist, "cache")) });
               const files = walk(copy);
               const targets = [
                  files.find((file) => file.startsWith("static/") && file.endsWith(".js")),
                  files.find((file) => file.startsWith("server/app/") && file.endsWith(".html")),
                  files.find((file) => file.startsWith("server/app/") && file.endsWith(".rsc")),
                  files.find((file) => file.startsWith("server/chunks/") && file.endsWith(".js")),
                  "server/app-paths-manifest.json",
                  "prerender-manifest.json",
               ].map((file, index) => ({ file: file!, canary: PROTECTED_CANARIES[index % PROTECTED_CANARIES.length] }));
               for (const { file, canary } of targets) appendFileSync(join(copy, file), `\n${canary}`);

               const found = scanNextBuild(copy).findings.map(({ location, canary }) => `${location}: ${canary}`);
               expect(sorted(found)).toEqual(sorted(targets.map(({ file, canary }) => `${file}: ${canary}`)));
            } finally {
               rmSync(copy, { recursive: true, force: true });
            }
         });

         test("builds every catalog route dynamic and prerenders none of them", () => {
            expect(findMaterializedRoutes(dist)).toEqual([]);
            const { routes, files } = prerendered(dist);
            expect(routes, "the manifest reader should see the static pages").toEqual(expect.arrayContaining(["/login", "/signup"]));
            expect(files, "the file reader should see the static pages").toEqual(expect.arrayContaining(["login.html", "signup.html"]));
         });
      });
   }
});

for (const { name, baseURL } of [
   { name: "production", baseURL: PRODUCTION_ORIGIN },
   { name: "preview", baseURL: PREVIEW_ORIGIN },
]) {
   test.describe(`${name} deployment, unauthorized`, () => {
      const NOTICE = { "signed-out": "Sign in to read this content.", unentitled: "Paid access is not available yet." };

      for (const identity of ["signed-out", "unentitled"] as const) {
         test.describe(identity, () => {
            test.use({ baseURL, identity });

            // A chunk per test, as for the browser below: three requests a route, so the whole loop outgrew one test's 30 s under load.
            BROWSER_CHUNKS.forEach((routes, index) => {
               test(`raw HTML and fetched RSC of every catalog route hold no canary (routes ${index * BROWSER_CHUNK + 1}-${index * BROWSER_CHUNK + routes.length} of ${ROUTES.length})`, async ({ page }) => {
                  for (const { route, premium } of routes) {
                     const where = `${route} as ${identity} on ${name}`;
                     const document = await page.request.get(route);
                     expect(document.status(), where).toBe(200);
                     const html = await document.text();
                     expect(inlinedRsc(html), `${where}: no inlined RSC payload decoded`).not.toBe("");
                     expect(format(scanResponse("html", route, html, ZERO_TOLERANCE_CANARIES)), where).toEqual([]);
                     if (premium) expect(html, `${where}: not served as this identity`).toContain(NOTICE[identity]);

                     const flights: Record<string, string>[] = [{ RSC: "1" }, { RSC: "1", "Next-Router-Prefetch": "1" }];
                     for (const headers of flights) {
                        const flight = await page.request.get(route, { headers });
                        expect(flight.headers()["content-type"], where).toContain("text/x-component");
                        const text = await flight.text();
                        expect(text, `${where}: empty RSC payload`).not.toBe("");
                        expect(format(scanResponse("rsc", route, text, ZERO_TOLERANCE_CANARIES)), `${where} ${Object.keys(headers)}`).toEqual([]);
                     }
                  }
               });
            });

            test("every catalog route is rendered on demand, never shared-cacheable or served from a prerender cache", async ({
               page,
            }) => {
               for (const { route } of ROUTES) {
                  const headers = (await page.request.get(route)).headers();
                  expect(headers["cache-control"] ?? "", route).toMatch(/no-store|private/);
                  expect(headers["cache-control"] ?? "", route).not.toMatch(/public|s-maxage/);
                  expect(headers["x-nextjs-cache"], `${route}: served from the Next cache`).toBeUndefined();
               }
            });

            // Every route is loaded in a browser, a chunk per test, so the loop's cost stays inside one test's budget as the fixture grows.
            BROWSER_CHUNKS.forEach((routes, index) => {
               test(`the browser receives no canary through HTML, RSC, DOM or the network (routes ${index * BROWSER_CHUNK + 1}-${index * BROWSER_CHUNK + routes.length} of ${ROUTES.length})`, async ({ page, traffic }) => {
                  for (const { route } of routes) {
                     await page.goto(route);
                     await page.waitForLoadState("networkidle");
                     const received = await traffic.responses();
                     expect(received.some((r) => r.kind === "document" && new URL(r.url).pathname === route), `${route}: no document captured`).toBe(true);
                     const found = await exposuresMany(page, received, ZERO_TOLERANCE_CANARIES);
                     for (const canary of ZERO_TOLERANCE_CANARIES) {
                        expect(found[canary], `${route} as ${identity}: ${canary}`).toEqual([]);
                     }
                     // X-3 placement, two checks that join (integrator, 8088544161):
                     // — the title canaries, as substrings, on every route: the canary strings are unique, so a
                     //   substring match cannot be a coincidence, and one embedded in a longer sentence or rendering
                     //   on a page that is not the owning Problem is still found;
                     // — every withheld title of the owning Problem, as whole text nodes exactly: ordinary titles
                     //   are substrings of public chrome and prose, where only an exact node is a structural leak.
                     const outsideDisclosure = await page.evaluate(({ canaries, titles }) => {
                        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
                        const bad: string[] = [];
                        let node: Node | null;
                        while ((node = walker.nextNode())) {
                           // Inlined RSC scripts serialize the disclosure too; placement is a visible-DOM invariant.
                           const parent = (node as Text).parentElement;
                           if (parent?.closest("script")) continue;
                           if (parent?.closest("[data-locked-parts]")) continue;
                           for (const canary of canaries) {
                              if (node.nodeValue?.includes(canary)) bad.push(canary);
                           }
                           for (const title of titles) {
                              if (node.nodeValue?.trim() === title) bad.push(title);
                           }
                        }
                        return [...new Set(bad)];
                     }, { canaries: TITLE_DISCLOSED_CANARIES, titles: P4_TITLES_BY_ROUTE.get(route) ?? [] });
                     expect(outsideDisclosure, `${route} as ${identity}: withheld title or title canary outside a locked-part disclosure`).toEqual([]);
                  }
               });
            });

            test("every P4 Problem renders Study chapters and carries no premium canary, withheld section id or title in HTML or RSC", async ({ page }) => {
               expect(sorted(TITLE_DISCLOSED_CANARIES), "the title-canary exemption is exactly the two known canaries — a new one is a conscious review here").toEqual(
                  sorted([P4_CLARIFICATION_QUESTION_CANARY, P4_TARGET_TITLE_CANARY]),
               );
               expect(P4_ROUTES.length).toBeGreaterThanOrEqual(12);
               expect(P4_ROUTES.flatMap(({ withheld }) => withheld).length, "the fixture withholds something").toBeGreaterThan(0);
               for (const { route, withheld, released } of P4_ROUTES) {
                  const where = `${route} as ${identity} on ${name}`;
                  const html = await (await page.request.get(route)).text();
                  const rsc = await (await page.request.get(route, { headers: { RSC: "1" } })).text();
                  expect(html, `${where}: not rendered as a readable Problem`).toContain('id="study-problem"');
                  expect(html, `${where}: the id matcher finds a released section`).toMatch(idPattern(released.id));
                  for (const [channel, text] of [
                     ["HTML", html],
                     ["inlined RSC", inlinedRsc(html)],
                     ["fetched RSC", rsc],
                  ] as const) {
                     // The two title-embedded canaries are exempt here for the same X-3 reason; they are not in this list's body duty.
                     for (const canary of P4_CANARIES.filter((canary) => !TITLE_DISCLOSED_CANARIES.includes(canary))) expect(text, `${where} ${channel}: ${canary}`).not.toContain(canary);
                     for (const section of withheld) {
                        expect(text, `${where} ${channel}: withheld id ${section.id}`).not.toMatch(idPattern(section.id));
                        // X-3: the title itself is the approved disclosure and now renders inside the locked-part
                        // note — raw text cannot scope by region, so placement is pinned at DOM level in the browser
                        // scan above; what stays zero-tolerance here is the id and every canary in the channels.
                     }
                  }
               }
            });

            test("a readable Lesson offers its premium Next from public fields, and following it reaches the locked page with none of the body", async ({ page, traffic }) => {
               await page.goto(GATED.open);
               const nav = page.getByRole("navigation", { name: `Next in ${GATED.track.title}` });
               await expect(nav.getByRole("link")).toHaveAccessibleName(`Next lesson: ${GATED.lockedItem.title}, premium`);
               await expect(nav.getByRole("link")).toHaveAttribute("href", GATED.locked);
               await expect(nav).toContainText(GATED.lockedItem.summary);
               await nav.getByRole("link").click();
               await expect(page).toHaveURL(`${baseURL}${GATED.locked}`);
               await expect(page.getByRole("main").getByRole("status")).toContainText(NOTICE[identity]);
               await page.waitForLoadState("networkidle");
               const received = await traffic.responses();
               expect(received.filter((r) => r.kind === "rsc" && new URL(r.url).pathname === GATED.locked).length, "client navigation fetched no RSC").toBeGreaterThan(0);
               for (const canary of P3_CANARIES) {
                  expect(await exposures(page, received, canary), `${GATED.locked} as ${identity}: ${canary}`).toEqual([]);
               }
            });

            test("the Track lists and links the premium Lesson and carries none of its body", async ({ page, traffic }) => {
               await page.goto(GATED_TRACK);
               await page.waitForLoadState("networkidle");
               const row = page.getByRole("navigation", { name: `${GATED.track.title} outline` }).getByRole("link", { name: GATED.lockedItem.title });
               await expect(row).toHaveAttribute("href", GATED.locked);
               await expect(row).toContainText("Premium");
               const received = await traffic.responses();
               for (const canary of P3_CANARIES) {
                  expect(await exposures(page, received, canary), `${GATED_TRACK} as ${identity}: ${canary}`).toEqual([]);
               }
            });

            test("the locked Lesson page is public metadata, a notice and public-track orientation, nothing from the body (S-LSN-18 revised 2026-12-25)", async ({ page }) => {
               expect((await page.goto(GATED.locked))?.status()).toBe(200);
               const main = page.getByRole("main");
               await expect(main.getByRole("heading", { level: 1 })).toHaveText(GATED.lockedItem.title);
               await expect(main.getByRole("status")).toContainText(NOTICE[identity]);
               // The orientation the revision admits, all of it built from the public Track outline: the breadcrumb,
               // the titled Previous across the sequence, and — the locked Lesson being the Track's last — the end-of-Track way back.
               await expect(main.getByRole("navigation", { name: "Breadcrumb" })).toContainText(GATED.track.title);
               await expect(main.getByRole("link", { name: /Previous lesson:/ })).toBeVisible();
               await expect(main.getByRole("navigation", { name: `End of ${GATED.track.title}` })).toBeVisible();
               // Nothing from the body: no chapters, no figures, no working surface, no action.
               await expect(main.getByRole("heading", { level: 2 })).toHaveCount(0);
               await expect(main.getByRole("button")).toHaveCount(0);
               await expect(main.locator("pre, figure, [data-catalog-body]")).toHaveCount(0);
               // The folio's own landmarks by their exact names: a plain "Contents" substring would match the
               // orientation sidebar's "Track contents", which the revision admits.
               await expect(page.getByRole("navigation", { name: "In this lesson" })).toHaveCount(0);
               await expect(page.getByRole("navigation", { name: "Lesson sections" })).toHaveCount(0);
               await expect(page.getByRole("navigation", { name: "Curriculum" })).toHaveCount(0);
            });

            test("client navigation to a premium neighbour fetches RSC that holds no canary", async ({ page, traffic }) => {
               for (const { route, title } of NEIGHBOURS) {
                  await page.goto(PROBLEM);
                  await page.getByRole("main").getByRole("region", { name: /^Related (Knowledge|Lessons|Problems)$/ }).getByRole("link", { name: title }).click();
                  await expect(page).toHaveURL(`${baseURL}${route}`);
                  await page.waitForLoadState("networkidle");
                  const received = await traffic.responses();
                  const fetched = received.filter((r) => r.kind === "rsc" && new URL(r.url).pathname === route);
                  expect(fetched.length, `${route}: client navigation fetched no RSC`).toBeGreaterThan(0);
                  for (const canary of PROTECTED_CANARIES) {
                     expect(await exposures(page, received, canary), `${route} as ${identity}: ${canary}`).toEqual([]);
                  }
               }
            });
         });
      }
   });
}

// P4: every control a Problem offers, pressed in turn. S-PST-1 forbids a trace, and AC-17 and S-TST-6 forbid any further request.
test.describe("every P4 interaction leaves no trace and asks the server for nothing", () => {
   test.use({ viewport: { width: 1440, height: 900 } });

   test("the snapshot sees a changed value under an existing key and a record written to an existing database", async ({ page }) => {
      await page.goto("/login");
      await page.evaluate(async () => {
         localStorage.setItem("probe-key", "one");
         sessionStorage.setItem("probe-key", "one");
         await new Promise<void>((resolve) => {
            const open = indexedDB.open("probe-db", 1);
            open.onupgradeneeded = () => open.result.createObjectStore("rows");
            open.onsuccess = () => (open.result.close(), resolve());
         });
      });
      const before = await remembered(page);
      expect(before.databases.join()).toContain("probe-db");
      for (const change of [
         () => localStorage.setItem("probe-key", "two"),
         () => sessionStorage.setItem("probe-key", "two"),
         () =>
            new Promise<void>((resolve) => {
               const open = indexedDB.open("probe-db");
               open.onsuccess = () => {
                  const tx = open.result.transaction("rows", "readwrite");
                  tx.objectStore("rows").put("v", "k");
                  tx.oncomplete = () => (open.result.close(), resolve());
               };
            }),
      ]) {
         const was = await remembered(page);
         await page.evaluate(change);
         expect(await remembered(page)).not.toEqual(was);
      }
      expect(await remembered(page)).not.toEqual(before);
   });

   for (const identity of ["signed-out", "entitled"] as const) {
      test.describe(identity, () => {
         test.use({ identity });

         for (const id of ["problem.p4-ml-complete", "problem.p4-premium-stages", "problem.p4-premium-followups"]) {
            test(`${id}: opening every native Study disclosure writes nothing and fetches nothing`, async ({ page, traffic, context }) => {
               await page.goto(canonical(id));
               await page.waitForLoadState("networkidle");
               const before = await remembered(page);
               const cookies = await context.cookies();
               const requested = traffic.requests.length;

               await expect(page.getByRole("navigation", { name: "Problem stages" })).toHaveCount(0);
               await expect(page.getByRole("button", { name: /^(Show|Hide) everything$/ })).toHaveCount(0);
               const closed = page.locator("main details:not([open]) > summary").filter({ visible: true });
               for (let pass = 0; pass < 40 && (await closed.count()) > 0; pass++) await closed.first().click();
               await expect(closed).toHaveCount(0);

               expect(await remembered(page), "cookie, storage, database, query or fragment changed").toEqual(before);
               expect(await context.cookies(), "a cookie was set").toEqual(cookies);
               expect(traffic.requests.slice(requested), "a disclosure made a request").toEqual([]);
            });
         }
      });
   }
});

test.describe("positive control: an entitled reader of the production deployment", () => {
   test.use({ identity: "entitled" });

   test("receives each Study-rendered canary exactly where the fixture places it, in HTML, inlined RSC and fetched RSC", async ({ page }) => {
      const reached = new Set<string>();
      for (const { route, expected } of ROUTES) {
         const html = await (await page.request.get(route)).text();
         const found = scanResponse("html", route, html);
         const via = (channel: string) => sorted(found.filter((f) => f.channel === channel).map((f) => f.canary));
         expect(via("raw"), `${route}: HTML`).toEqual(sorted(expected));
         expect(via("inlined-rsc"), `${route}: inlined RSC`).toEqual(sorted(expected));

         const flight = await (await page.request.get(route, { headers: { RSC: "1" } })).text();
         expect(sorted(scanResponse("rsc", route, flight).map((f) => f.canary)), `${route}: fetched RSC`).toEqual(sorted(expected));
         if (expected.length > 0) expect(format(found), `${route}: the unauthorized check must fail on this`).not.toEqual([]);
         expected.forEach((canary) => reached.add(canary));
      }
      expect(sorted([...reached]), "every Study-visible canary is reachable by someone").toEqual(sorted([...new Set(ROUTES.flatMap(({ expected }) => expected))]));
   });

   test("lists and links the premium Lesson in its Track, as every other reader does", async ({ page }) => {
      await page.goto(GATED_TRACK);
      const row = page.getByRole("navigation", { name: `${GATED.track.title} outline` }).getByRole("link", { name: GATED.lockedItem.title });
      await expect(row).toHaveAttribute("href", GATED.locked);
      await expect(row).toContainText("Premium");
   });

   test("every P4 Problem gives the entitled reader each Study-visible premium section's id and title, including closed transitional material", async ({ page }) => {
      expect(P4_ROUTES.flatMap(({ withheld }) => withheld).length, "the fixture withholds something from others").toBeGreaterThan(0);
      for (const { id, route, withheld } of P4_ROUTES) {
         const html = await (await page.request.get(route)).text();
         const rsc = await (await page.request.get(route, { headers: { RSC: "1" } })).text();
         for (const [channel, text] of [
            ["HTML", html],
            ["inlined RSC", inlinedRsc(html)],
            ["fetched RSC", rsc],
         ] as const) {
            for (const section of withheld) {
               expect(text, `${route} ${channel}: premium Study id ${section.id}`).toMatch(idPattern(section.id));
               if (section.title) expect(text, `${route} ${channel}: title ${section.title}`).toMatch(titlePattern(channel, section.title));
            }
         }
         const placed = holds(studyVisible(item(id)));
         for (const canary of placed) {
            for (const [channel, text] of [["HTML", html], ["inlined RSC", inlinedRsc(html)], ["fetched RSC", rsc]] as const) expect(text, `${route} ${channel}: ${canary}`).toContain(canary);
         }
      }
   });

   test("the entitled reader of a Problem whose design sections are premium reads them with no access indication", async ({ page }) => {
      await page.goto(canonical("problem.p4-premium-stages"));
      await expect(page.getByRole("main").locator("section#study-high-level-design")).toBeVisible();
      await expect(page.getByRole("main").locator("[role=note]:not([data-callout])")).toHaveCount(0);
      await expect(page.getByRole("main").getByText(/included with full access/)).toHaveCount(0);
   });

   test("renders the T24 canaries only inside the premium content the fixture places them in", async ({ page }) => {
      for (const { route, expected } of ROUTES.filter((r) => r.route.includes("t24-"))) {
         await page.goto(route);
         for (const canary of expected) await expect(page.getByRole("main").getByText(canary)).toHaveCount(1);
      }
   });
});

// P7-T45, annotation A-6 (S-PST-1): a learner's item state is fetched in the browser and never written into a page.
test.describe("learner item state on the reader build", () => {
   test.use({ baseURL: READER_ORIGIN, identity: "unentitled" });

   test("a note written through the API reaches the browser only in the item-state response", async ({ page, request, traffic }) => {
      const NOTE = "e2e-learner-note-canary-7c1d9a40";
      const id = "problem.p4-ml-complete";
      const url = `${ITEM_API_ORIGIN}/me/prep/item-state/${id}`;
      const headers = { Authorization: `Bearer ${fixture.identities.unentitled.token}` };
      const { version } = await (await request.get(url, { headers })).json();
      expect((await request.patch(url, { headers, data: { version, note: NOTE } })).status()).toBe(200);

      await page.goto(canonical(id));
      await expect(page.getByRole("button", { name: "Mark complete" })).toBeEnabled();
      const found = await exposures(page, await traffic.responses(), NOTE);
      // The visit answers with the whole item state (§15.4) and the reader takes it as the state, so no separate
      // read follows it. Since P7-T47 the note box shows it, so the DOM holds it too, but only inside that box:
      // no HTML, no RSC, and no other element.
      const served = found.filter(({ channel }) => channel !== "DOM");
      expect(served.map(({ channel }) => channel), "the canary reached HTML or RSC").toEqual(served.map(() => "network"));
      expect(served.map((exposure) => exposure.url).sort(), "the canary must be seen where it is allowed, or the check proves nothing").toEqual([`${url}/visit`]);
      const outsideTheBox = await page.evaluate(() => {
         const root = document.documentElement.cloneNode(true) as HTMLElement;
         root.querySelectorAll("script, textarea").forEach((node) => node.remove());
         return root.outerHTML;
      });
      expect(outsideTheBox, "the canary reached the DOM outside the note box").not.toContain(NOTE);
      await expect(page.locator("textarea")).toHaveValue(NOTE);
   });
});
