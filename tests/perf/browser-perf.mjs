#!/usr/bin/env node
// Browser-visible performance harness (WS3). A dev tool, not a Playwright Test spec: it drives a running site and writes one
// JSON document. Every load records the network waterfall (CDP), Web Vitals, hydration, bytes by kind, RSC payload, API
// request waves, Supabase Auth calls and long tasks; soft navigations and scripted interactions record click-to-content.
//
//   node tests/perf/browser-perf.mjs --target tests/perf/targets/production.json [--runs 5] [--profiles desktop,mobile]
//     [--conditions cold,warm] [--only home,lesson,nav:tracks-to-track] [--out perf-out/production.json]
//
// A target file names the base URL, the API origins, pages, soft navigations and (optionally) signed-in journeys. Cookies or
// headers for a signed-in run come from the environment (PERF_COOKIES as a JSON array of Playwright cookies), never a file.
// Analyse with tests/perf/summarize.mjs.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import os from "node:os";
import { chromium, devices } from "@playwright/test";

const PROFILES = {
   desktop: { context: { viewport: { width: 1280, height: 900 } } },
   // Same as tests/e2e/catalog/probe.mjs: Pixel 5, 4x CPU, Slow 4G (150 ms, 1.6 Mbps down, 750 kbps up).
   mobile: {
      context: devices["Pixel 5"],
      cpuRate: 4,
      network: { offline: false, latency: 150, downloadThroughput: (1.6 * 1024 * 1024) / 8, uploadThroughput: (750 * 1024) / 8 },
   },
};

function parseArgs(argv) {
   const o = { runs: "5", profiles: "desktop,mobile", conditions: "cold,warm", only: "", out: "", settle: "1500" };
   for (let i = 0; i < argv.length; i++) {
      const m = /^--([\w-]+)$/.exec(argv[i]);
      if (m) o[m[1]] = argv[++i];
   }
   if (!o.target) throw new Error("--target <file> is required");
   return o;
}

// Runs before any page script: vitals, long tasks and the first frame where React has hydrated the site header.
const INIT = () => {
   const w = window;
   const p = (w.__perf = { lcp: null, cls: 0, longTasks: [], hydratedAt: null, diagramAt: null, events: [] });
   try {
      new PerformanceObserver((l) => { for (const e of l.getEntries()) p.lcp = { t: e.startTime, size: e.size, el: e.element?.tagName ?? null }; }).observe({ type: "largest-contentful-paint", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) p.cls += e.value; }).observe({ type: "layout-shift", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) p.longTasks.push({ s: e.startTime, d: e.duration }); }).observe({ type: "longtask", buffered: true });
      new PerformanceObserver((l) => { for (const e of l.getEntries()) p.events.push({ n: e.name, s: e.startTime, d: e.duration, pd: e.processingEnd - e.processingStart }); }).observe({ type: "event", durationThreshold: 16, buffered: true });
   } catch {}
   const hydrated = () => {
      const el = document.querySelector("[data-site-header] a, [data-site-header] button");
      return el && Object.keys(el).some((k) => k.startsWith("__reactProps") || k.startsWith("__reactFiber"));
   };
   const tick = () => {
      if (p.hydratedAt === null && hydrated()) p.hydratedAt = performance.now();
      // A drawn Mermaid diagram: Mermaid marks its SVG with aria-roledescription (flowchart-v2, sequence, ...).
      if (p.diagramAt === null && document.querySelector("figure svg[aria-roledescription]")) p.diagramAt = performance.now();
      if ((p.hydratedAt === null || p.diagramAt === null) && performance.now() < 60000) requestAnimationFrame(tick);
   };
   requestAnimationFrame(tick);
};

function kindOf(r, base, apiOrigins) {
   const u = new URL(r.url);
   if (r.rsc) return "rsc";
   if (apiOrigins.some((a) => r.url.startsWith(a))) return "api";
   if (/\/auth\/v1\//.test(u.pathname)) return "auth";
   if (r.type === "Document") return "document";
   if (r.type === "Script") return "js";
   if (r.type === "Stylesheet") return "css";
   if (r.type === "Font") return "font";
   if (r.type === "Image") return "image";
   if (u.origin !== new URL(base).origin) return "third-party";
   return (r.type || "other").toLowerCase();
}

// Redacts query values and anything after an item slug's segment so no token or learner id is written.
function safeUrl(url) {
   try {
      const u = new URL(url);
      const q = [...u.searchParams.keys()].map((k) => `${k}=…`).join("&");
      const path = u.pathname.replace(/\/me\/prep\/(answers|stories)\/[^/]+/, "/me/prep/$1/:id");
      return `${u.origin}${path}${q ? `?${q}` : ""}`;
   } catch {
      return "invalid";
   }
}

class Recorder {
   constructor(cdp) {
      this.reqs = new Map();
      this.t0 = 0;
      cdp.on("Network.requestWillBeSent", (e) => {
         if (e.request.url.startsWith("data:")) return;
         const h = e.request.headers;
         this.reqs.set(e.requestId, { url: e.request.url, method: e.request.method, type: e.type, start: e.timestamp, rsc: h.RSC === "1" || h.rsc === "1" || /[?&]_rsc=/.test(e.request.url), prefetch: Boolean(h["Next-Router-Prefetch"] || h["next-router-prefetch"]) });
      });
      cdp.on("Network.responseReceived", (e) => {
         const r = this.reqs.get(e.requestId);
         if (!r) return;
         const h = Object.fromEntries(Object.entries(e.response.headers).map(([k, v]) => [k.toLowerCase(), v]));
         Object.assign(r, { status: e.response.status, ttfb: e.response.timing ? e.response.timing.receiveHeadersEnd : null, reqTime: e.response.timing?.requestTime ?? null, fromCache: e.response.fromDiskCache || e.response.fromServiceWorker || e.response.fromPrefetchCache || false, cf: h["cf-cache-status"] ?? null, cacheStatus: h["cache-status"] ?? null, serverTiming: h["server-timing"] ?? null, cacheControl: h["cache-control"] ?? null });
      });
      cdp.on("Network.loadingFinished", (e) => { const r = this.reqs.get(e.requestId); if (r) Object.assign(r, { end: e.timestamp, bytes: e.encodedDataLength }); });
      cdp.on("Network.loadingFailed", (e) => { const r = this.reqs.get(e.requestId); if (r) Object.assign(r, { end: e.timestamp, failed: e.errorText, bytes: 0 }); });
   }
   reset(t0) { this.reqs.clear(); this.t0 = t0; }
   inflight() { return [...this.reqs.values()].filter((r) => r.end === undefined).length; }
   rows(base, apiOrigins) {
      return [...this.reqs.values()].map((r) => ({ kind: kindOf(r, base, apiOrigins), url: safeUrl(r.url), method: r.method, status: r.status ?? 0, s: ms(r.start - this.t0), e: r.end === undefined ? null : ms(r.end - this.t0), ttfb: r.ttfb === null || r.ttfb === undefined ? null : Math.round(r.ttfb), bytes: r.bytes ?? 0, fromCache: r.fromCache ?? false, prefetch: r.prefetch, cf: r.cf, cacheStatus: r.cacheStatus, serverTiming: r.serverTiming, cacheControl: r.cacheControl, failed: r.failed }));
   }
}
const ms = (sec) => Math.round(sec * 1000);

async function idle(rec, quietMs, capMs) {
   const end = Date.now() + capMs;
   let quietSince = Date.now();
   while (Date.now() < end) {
      if (rec.inflight() > 0) quietSince = Date.now();
      else if (Date.now() - quietSince >= quietMs) return true;
      await new Promise((r) => setTimeout(r, 50));
   }
   return false;
}

/** Sequential waves: overlapping requests are one wave; a request that starts after all earlier ones ended starts the next. */
export function waves(rows) {
   const sorted = rows.filter((r) => r.e !== null).sort((a, b) => a.s - b.s);
   let n = 0;
   let end = -Infinity;
   for (const r of sorted) {
      if (r.s >= end - 1) n += 1;
      end = Math.max(end, r.e);
   }
   return n;
}

function bytesBy(rows) {
   const out = {};
   for (const r of rows) out[r.kind] = (out[r.kind] ?? 0) + r.bytes;
   return out;
}

async function pageMetrics(page) {
   return page.evaluate(() => {
      const nav = performance.getEntriesByType("navigation")[0];
      const fcp = performance.getEntriesByName("first-contentful-paint")[0];
      const p = window.__perf ?? {};
      // Inline RSC payload: the self.__next_f.push(...) scripts streamed into the HTML (the array itself is consumed on hydration).
      const flight = [...document.scripts].reduce((n, sc) => n + (sc.textContent.includes("self.__next_f") ? sc.textContent.length : 0), 0);
      const tbt = (p.longTasks ?? []).reduce((n, t) => n + Math.max(0, t.d - 50), 0);
      return {
         ttfb: nav ? nav.responseStart : null,
         htmlDone: nav ? nav.responseEnd : null,
         dcl: nav ? nav.domContentLoadedEventEnd : null,
         load: nav ? nav.loadEventEnd : null,
         fcp: fcp ? fcp.startTime : null,
         lcp: p.lcp?.t ?? null,
         lcpEl: p.lcp?.el ?? null,
         cls: p.cls ?? null,
         hydrated: p.hydratedAt ?? null,
         diagram: p.diagramAt ?? null,
         diagrams: document.querySelectorAll("figure svg[aria-roledescription]").length,
         longTasks: (p.longTasks ?? []).length,
         longTaskMs: (p.longTasks ?? []).reduce((n, t) => n + t.d, 0),
         tbt,
         flightChars: flight,
         htmlChars: document.documentElement.outerHTML.length,
         domNodes: document.getElementsByTagName("*").length,
         heapMB: performance.memory ? performance.memory.usedJSHeapSize / 1048576 : null,
         status: nav?.responseStatus ?? null,
      };
   });
}

async function newContext(browser, profile, target) {
   const prof = PROFILES[profile];
   const context = await browser.newContext({ ...prof.context, ...(target.httpCredentials ? { httpCredentials: target.httpCredentials } : {}) });
   const cookies = process.env.PERF_COOKIES ? JSON.parse(process.env.PERF_COOKIES) : target.cookies ?? [];
   if (cookies.length) await context.addCookies(cookies);
   await context.addInitScript(INIT);
   const page = await context.newPage();
   const cdp = await context.newCDPSession(page);
   await cdp.send("Network.enable");
   if (prof.cpuRate) await cdp.send("Emulation.setCPUThrottlingRate", { rate: prof.cpuRate });
   if (prof.network) await cdp.send("Network.emulateNetworkConditions", prof.network);
   const rec = new Recorder(cdp);
   return { context, page, cdp, rec };
}

function summarizeRows(rows) {
   const api = rows.filter((r) => r.kind === "api");
   const doc = rows.find((r) => r.kind === "document");
   return {
      requests: rows.length,
      bytes: bytesBy(rows),
      totalBytes: rows.reduce((n, r) => n + r.bytes, 0),
      apiRequests: api.length,
      apiWaves: waves(api),
      apiSpan: api.length ? Math.max(...api.map((r) => r.e ?? r.s)) - Math.min(...api.map((r) => r.s)) : 0,
      authRequests: rows.filter((r) => r.kind === "auth").length,
      rscRequests: rows.filter((r) => r.kind === "rsc").length,
      prefetches: rows.filter((r) => r.prefetch).length,
      docCache: doc ? { cf: doc.cf, cacheStatus: doc.cacheStatus, cacheControl: doc.cacheControl } : null,
   };
}

async function measureLoad(browser, target, profile, condition, path) {
   const { context, page, rec } = await newContext(browser, profile, target);
   try {
      const url = new URL(path, target.base).href;
      if (condition === "warm") {
         await page.goto(url, { waitUntil: "load", timeout: 90000 });
         await idle(rec, 500, 15000);
      }
      rec.reset(0);
      const t0 = Date.now();
      const resp = await page.goto(url, { waitUntil: "load", timeout: 90000 });
      // Rebase the waterfall on the document request.
      const docReq = [...rec.reqs.values()].find((r) => r.type === "Document");
      rec.t0 = docReq?.start ?? 0;
      await idle(rec, Number(target.settleMs ?? 1500), 30000);
      const m = await pageMetrics(page);
      const rows = rec.rows(target.base, target.apiOrigins ?? []);
      return { ok: true, status: resp?.status() ?? 0, wallMs: Date.now() - t0, ...m, ...summarizeRows(rows), waterfall: rows };
   } catch (error) {
      return { ok: false, error: String(error?.message ?? error).slice(0, 300) };
   } finally {
      await context.close();
   }
}

/** From a loaded page, click a link and time URL change and the target content (a CSS selector whose text must change). */
async function measureSoftNav(browser, target, profile, nav) {
   const { context, page, rec } = await newContext(browser, profile, target);
   try {
      await page.goto(new URL(nav.from, target.base).href, { waitUntil: "load", timeout: 90000 });
      await idle(rec, 800, 20000);
      await page.waitForFunction(() => window.__perf?.hydratedAt !== null, null, { timeout: 30000 });
      const before = await page.locator(nav.content ?? "h1").first().textContent().catch(() => null);
      const fromUrl = page.url();
      rec.reset(0);
      const startedAt = await page.evaluate(() => performance.now());
      const startReq = Date.now();
      await page.locator(nav.click).first().click();
      const urlAt = await page.waitForFunction((u) => location.href !== u ? performance.now() : false, fromUrl, { timeout: 60000, polling: "raf" }).then((h) => h.jsonValue());
      const contentAt = await page.waitForFunction(({ sel, prev }) => {
         const el = document.querySelector(sel);
         return el && el.textContent && el.textContent !== prev ? performance.now() : false;
      }, { sel: nav.content ?? "h1", prev: before }, { timeout: 60000, polling: "raf" }).then((h) => h.jsonValue());
      const firstReq = Math.min(...[...rec.reqs.values()].map((r) => r.start));
      rec.t0 = Number.isFinite(firstReq) ? firstReq : 0;
      await idle(rec, 800, 30000);
      const rows = rec.rows(target.base, target.apiOrigins ?? []);
      const events = await page.evaluate(() => window.__perf.events.filter((e) => e.n === "click" || e.n === "pointerup"));
      return { ok: true, urlMs: urlAt - startedAt, contentMs: contentAt - startedAt, wallMs: Date.now() - startReq, clickEvent: events.at(-1) ?? null, ...summarizeRows(rows), waterfall: rows };
   } catch (error) {
      return { ok: false, error: String(error?.message ?? error).slice(0, 300) };
   } finally {
      await context.close();
   }
}

/** A scripted signed-in journey from tests/perf/journeys.mjs: each step returns named timings. */
async function measureJourney(browser, target, profile, name) {
   const { journeys } = await import("./journeys.mjs");
   const fn = journeys[name];
   if (!fn) return { ok: false, error: `unknown journey ${name}` };
   const { context, page, rec } = await newContext(browser, profile, target);
   try {
      rec.reset(0);
      const timings = await fn({ page, rec, target, idle: (q = 800, c = 30000) => idle(rec, q, c) });
      const first = Math.min(...[...rec.reqs.values()].map((r) => r.start));
      rec.t0 = Number.isFinite(first) ? first : 0;
      const rows = rec.rows(target.base, target.apiOrigins ?? []);
      return { ok: true, ...timings, ...summarizeRows(rows), waterfall: rows };
   } catch (error) {
      return { ok: false, error: String(error?.message ?? error).slice(0, 300) };
   } finally {
      await context.close();
   }
}

async function main() {
   const o = parseArgs(process.argv.slice(2));
   const target = JSON.parse(readFileSync(o.target, "utf8"));
   if (process.env.PERF_BASE) target.base = process.env.PERF_BASE;
   const only = o.only ? new Set(o.only.split(",")) : null;
   const runs = Number(o.runs);
   const browser = await chromium.launch();
   const results = [];
   const meta = { target: target.name, base: target.base, startedAt: new Date().toISOString(), host: os.hostname(), node: process.version, chromium: browser.version(), runs, profiles: o.profiles, conditions: o.conditions, shas: target.shas ?? null };
   try {
      for (const profile of o.profiles.split(",")) {
         for (const [name, path] of Object.entries(target.pages ?? {})) {
            if (only && !only.has(name)) continue;
            for (const condition of o.conditions.split(",")) {
               for (let i = 0; i < runs; i++) {
                  const r = await measureLoad(browser, target, profile, condition, path);
                  results.push({ kind: "load", name, path, profile, condition, run: i, ...r });
                  console.error(`${profile} ${condition} ${name} #${i}: ttfb=${r.ttfb?.toFixed?.(0)} lcp=${r.lcp?.toFixed?.(0)} hyd=${r.hydrated?.toFixed?.(0)} api=${r.apiRequests}/${r.apiWaves}w ${r.ok ? "" : r.error}`);
               }
            }
         }
         for (const nav of target.navigations ?? []) {
            if (only && !only.has(`nav:${nav.name}`)) continue;
            if (nav.profiles && !nav.profiles.includes(profile)) continue;
            for (let i = 0; i < runs; i++) {
               const r = await measureSoftNav(browser, target, profile, nav);
               results.push({ kind: "nav", name: nav.name, profile, run: i, ...r });
               console.error(`${profile} nav ${nav.name} #${i}: url=${r.urlMs?.toFixed?.(0)} content=${r.contentMs?.toFixed?.(0)} rsc=${r.rscRequests} ${r.ok ? "" : r.error}`);
            }
         }
         for (const name of target.journeys ?? []) {
            if (only && !only.has(`j:${name}`)) continue;
            for (let i = 0; i < runs; i++) {
               const r = await measureJourney(browser, target, profile, name);
               results.push({ kind: "journey", name, profile, run: i, ...r });
               console.error(`${profile} journey ${name} #${i}: ${JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k, v]) => typeof v === "number" && k.endsWith("Ms"))))} ${r.ok ? "" : r.error}`);
            }
         }
      }
   } finally {
      await browser.close();
   }
   meta.finishedAt = new Date().toISOString();
   const doc = JSON.stringify({ meta, results }, null, 1);
   if (o.out) {
      mkdirSync(dirname(o.out), { recursive: true });
      writeFileSync(o.out, doc);
   } else process.stdout.write(doc);
}

if (import.meta.url === `file://${process.argv[1]}`) main().catch((e) => { console.error(e); process.exit(1); });
