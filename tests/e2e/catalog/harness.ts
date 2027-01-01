import { test as base, expect, type APIRequestContext, type BrowserContext, type Page, type Request, type Response, type Route } from "@playwright/test";
import { CATALOG_CANARY } from "../../leak/canaries";
import { inlinedRsc } from "../../leak/scanner";
import { isPrefetchHeaders, scanTraffic, type ConsoleErrorAcknowledgement, type IncompleteAcknowledgement, type TrafficKind, type TrafficResponse, type UnfinishedResponse } from "../../leak/trafficScan";
import fixture from "./fixture.json";

export const FAKE_API_PORT = 3101;
export const FAKE_AUTH_PORT = 3102;
/** Server-only (`API_URL`): the browser must never call or see it. */
export const FAKE_API_ORIGIN = `http://127.0.0.1:${FAKE_API_PORT}`;
/** Public (`NEXT_PUBLIC_SUPABASE_URL`): the fake Supabase Auth user endpoint. */
export const FAKE_AUTH_ORIGIN = `http://127.0.0.1:${FAKE_AUTH_PORT}`;

/** The preview deployment: a second build of the app, served beside production and wired to a preview API double. */
export const PREVIEW_PORT = 3103;
export const PREVIEW_API_PORT = 3104;
export const REJECTED_PORT = 3105;
export const EMPTY_PORT = 3108;
export const PREVIEW_ORIGIN = `http://localhost:${PREVIEW_PORT}`;
export const PREVIEW_API_ORIGIN = `http://127.0.0.1:${PREVIEW_API_PORT}`;
/** Same build as the preview, but holding a credential the preview API does not recognise. */
export const REJECTED_ORIGIN = `http://localhost:${REJECTED_PORT}`;
/** Same build again, holding a credential the preview API accepts for a catalog with nothing published. */
export const EMPTY_ORIGIN = `http://localhost:${EMPTY_PORT}`;
/** The default `baseURL`: the production deployment, which holds no preview credential. */
export const PRODUCTION_ORIGIN = "http://localhost:3100";
export const PREVIEW_DIST = ".next-preview";

/** The production build served a second time against its own API double, which no other test sends a request to. */
export const ISOLATED_API_PORT = 3106;
export const ISOLATED_PORT = 3107;
/** Browser-facing account/billing API double. Unlike the server-only catalog API, the browser is expected to call it. */
export const BILLING_API_PORT = 3123;
export const BILLING_API_ORIGIN = `http://127.0.0.1:${BILLING_API_PORT}`;
export const ISOLATED_API_ORIGIN = `http://127.0.0.1:${ISOLATED_API_PORT}`;
export const ISOLATED_ORIGIN = `http://localhost:${ISOLATED_PORT}`;

/** The preview build served again against a private preview API double whose reads a test may slow or fail (`PUT /__fault`). */
export const FAULT_API_PORT = 3109;
export const FAULT_PORT = 3110;
export const FAULT_API_ORIGIN = `http://127.0.0.1:${FAULT_API_PORT}`;
export const FAULT_ORIGIN = `http://localhost:${FAULT_PORT}`;

/**
 * The production build served again against a private API double that no other test touches, so its Data Cache starts cold and the
 * request that fills it can be counted. Only the "stopped waiting" test in home.spec.ts uses it, and only once.
 */
export const COLD_API_PORT = 3116;
export const COLD_PORT = 3117;
export const COLD_API_ORIGIN = `http://127.0.0.1:${COLD_API_PORT}`;
export const COLD_ORIGIN = `http://localhost:${COLD_PORT}`;

/**
 * The production build served again against a private API double that item-cold-start.spec.ts slows down to simulate a starting
 * free-tier API. Private so its faults and its Data Cache never reach another test.
 */
export const STARTING_API_PORT = 3121;
export const STARTING_PORT = 3122;
export const STARTING_API_ORIGIN = `http://127.0.0.1:${STARTING_API_PORT}`;
export const STARTING_ORIGIN = `http://localhost:${STARTING_PORT}`;

/** The preview build again with a credential only lesson.spec.ts uses, so its read-count tests own their slice of the shared preview API log. */
export const LESSON_PREVIEW_PORT = 3124;
export const LESSON_PREVIEW_ORIGIN = `http://localhost:${LESSON_PREVIEW_PORT}`;

/** The production build again against an API double only lesson.spec.ts uses, so its server-read counts are never shared. */
export const LESSON_PORT = 3125;
export const LESSON_API_PORT = 3126;
export const LESSON_ORIGIN = `http://localhost:${LESSON_PORT}`;
export const LESSON_API_ORIGIN = `http://127.0.0.1:${LESSON_API_PORT}`;

/** The purchase-enabled build and its private browser-facing billing/server-only catalog doubles. Only billing checkout regression tests use them. */
export const PURCHASE_BILLING_API_PORT = 3127;
export const PURCHASE_PORT = 3128;
export const PURCHASE_CATALOG_PORT = 3129;
export const PURCHASE_DIST = ".next-purchase";
export const PURCHASE_ORIGIN = `http://localhost:${PURCHASE_PORT}`;
export const PURCHASE_BILLING_API_ORIGIN = `http://127.0.0.1:${PURCHASE_BILLING_API_PORT}`;
export const PURCHASE_CATALOG_ORIGIN = `http://127.0.0.1:${PURCHASE_CATALOG_PORT}`;

/** The production build served again against a private API double that knows the homepage's free chapter; only journeys.spec.ts uses it. */
export const JOURNEY_API_PORT = 3111;
export const JOURNEY_PORT = 3112;
export const JOURNEY_API_ORIGIN = `http://127.0.0.1:${JOURNEY_API_PORT}`;
export const JOURNEY_ORIGIN = `http://localhost:${JOURNEY_PORT}`;

/**
 * The production build once more, built with `NEXT_PUBLIC_PREP_ENABLED` on and `NEXT_PUBLIC_API_URL` at the item-state double, so
 * the signed-in reader controls (P7-T45) can be seen. Its catalog double is private (server-only); the item-state double is the
 * origin the browser calls, and keeps its own log.
 */
export const READER_PORT = 3113;
export const READER_CATALOG_PORT = 3114;
export const ITEM_API_PORT = 3115;
export const READER_DIST = ".next-reader";
export const READER_ORIGIN = `http://localhost:${READER_PORT}`;
export const READER_CATALOG_ORIGIN = `http://127.0.0.1:${READER_CATALOG_PORT}`;
export const ITEM_API_ORIGIN = `http://127.0.0.1:${ITEM_API_PORT}`;

/**
 * A second preparation-capable build with the practice workspace compile-time flag on. It is separate because
 * the signed-in reader build deliberately remains practice-off: practice controls would change ordinary reader
 * traffic and prefetch behavior. Only B1 practice-comparison browser tests use this origin.
 */
export const B1_PORT = 3132;
export const B1_DIST = ".next-b1";
export const B1_ORIGIN = `http://localhost:${B1_PORT}`;

/** The production build once more against a private fault-injectable double, so the cache-invalidation pins own their reads, their cache and their copies. */
export const INVALIDATION_API_PORT = 3130;
export const INVALIDATION_PORT = 3131;
export const INVALIDATION_API_ORIGIN = `http://127.0.0.1:${INVALIDATION_API_PORT}`;
export const INVALIDATION_ORIGIN = `http://localhost:${INVALIDATION_PORT}`;

/** Synthetic operator secret for the invalidation purge endpoint; never the real one, never a browser value. */
export const PURGE_SECRET = "e2e-synthetic-purge-secret-a1b2c3d4e5f60718";

/** Empty the deployment's snapshot store through the operator endpoint, so a test owns the copies it reads. */
export const purgeSnapshots = async (request: APIRequestContext, origin: string): Promise<void> => {
   const response = await request.post(`${origin}/api/snapshots/purge`, { headers: { authorization: `Bearer ${PURGE_SECRET}` } });
   if (response.status() !== 204) throw new Error(`snapshot purge answered ${response.status()}`);
};

/** Synthetic credentials only. Neither is the beta secret; each must never reach a browser. */
export const PREVIEW_TOKEN = "e2e-synthetic-preview-token-0123456789abcdef";
export const REJECTED_TOKEN = "e2e-synthetic-rejected-token-fedcba9876543210";
export const EMPTY_TOKEN = "e2e-synthetic-empty-token-0f1e2d3c4b5a69788796";
export const LESSON_PREVIEW_TOKEN = "e2e-synthetic-lesson-preview-token-9d8c7b6a5f4e3d2c";
const PREVIEW_TOKENS = [PREVIEW_TOKEN, REJECTED_TOKEN, EMPTY_TOKEN, LESSON_PREVIEW_TOKEN];
const SERVER_ONLY_ORIGINS = [FAKE_API_ORIGIN, PREVIEW_API_ORIGIN, ISOLATED_API_ORIGIN, FAULT_API_ORIGIN, COLD_API_ORIGIN, JOURNEY_API_ORIGIN, READER_CATALOG_ORIGIN, LESSON_API_ORIGIN, PURCHASE_CATALOG_ORIGIN];

/** Present only in premium bodies/sections of fixture.json; every canary is registered in tests/leak. */
export const CANARY = CATALOG_CANARY;

export interface FixtureSection {
   id: string;
   type: string;
   /** Null for a hint (`SectionOut.title` is nullable, spec §15.1). */
   title: string | null;
   access: string;
   text: string;
}

export interface FixtureItem {
   id: string;
   type: string;
   slug: string;
   title: string;
   summary: string;
   access: string;
   home: string;
   sections?: FixtureSection[];
   relations?: Partial<Record<string, string[]>>;
}

export interface FixtureTrack {
   id: string;
   slug: string;
   title: string;
   summary: string;
   modules: { key: string; title: string; items: string[] }[];
}

const items: FixtureItem[] = fixture.items;
const tracks: FixtureTrack[] = fixture.tracks;
export const legacyCourse = fixture.legacy.courses[0];

export function item(id: string): FixtureItem {
   const found = items.find((candidate) => candidate.id === id);
   if (!found) throw new Error(`fixture has no item ${id}`);
   return found;
}

export function track(slug: string): FixtureTrack {
   const found = tracks.find((candidate) => candidate.slug === slug);
   if (!found) throw new Error(`fixture has no track ${slug}`);
   return found;
}

/** The Tracks that place an item, in fixture order. */
export function tracksOf(id: string): FixtureTrack[] {
   return tracks.filter((candidate) => candidate.modules.some((module) => module.items.includes(id)));
}

const ROUTE_ROOT: Record<string, string> = {
   lesson: "/lessons",
   problem: "/problems",
   knowledge: "/knowledge",
   track: "/tracks",
};

/** D7's canonical URL for a typed id such as `lesson.foo`. */
export function canonical(id: string): string {
   const [type, slug] = id.split(".");
   return `${ROUTE_ROOT[type]}/${slug}`;
}

export type Identity = "signed-out" | keyof typeof fixture.identities;

/** A Supabase SSR session cookie the fake Auth server accepts; it never expires during a run. */
export function sessionCookie(identity: Exclude<Identity, "signed-out">, url: string) {
   const { token, user } = fixture.identities[identity];
   const session = {
      access_token: token,
      refresh_token: "e2e-unused-refresh-token",
      token_type: "bearer",
      expires_in: 3600,
      expires_at: 4102444800,
      user,
   };
   const name = `sb-${new URL(FAKE_AUTH_ORIGIN).hostname.split(".")[0]}-auth-token`;
   return { name, value: `base64-${Buffer.from(JSON.stringify(session)).toString("base64url")}`, url };
}

export type Received = TrafficResponse;

function kindOf(resourceType: string, contentType: string): TrafficKind {
   if (resourceType === "document") return "document";
   return contentType.includes("text/x-component") ? "rsc" : "other";
}

function isPrefetch(request: Request): boolean {
   return isPrefetchHeaders(request.headers());
}

/** A document or static resource, read back from the browser once loaded. */
async function read(response: Response): Promise<Received> {
   const url = response.url();
   const kind = kindOf(response.request().resourceType(), response.headers()["content-type"] ?? "");
   const prefetch = isPrefetch(response.request());
   if (response.status() >= 300 && response.status() < 400) return { url, kind, text: "", prefetch };
   try {
      return { url, kind, text: (await response.body()).toString("utf8"), prefetch };
   } catch {
      return { url, kind, text: kind === "other" ? "" : null, prefetch };
   }
}

/** Fetches an app request on the browser's behalf, recording the full body; a failed fetch delivers nothing. */
async function passThrough(route: Route): Promise<Received> {
   const url = route.request().url();
   const prefetch = isPrefetch(route.request());
   try {
      const response = await route.fetch({ maxRedirects: 0 });
      const body = await response.body();
      await route.fulfill({ response, body }).catch(() => undefined); // the page may have cancelled it
      return { url, kind: kindOf("fetch", response.headers()["content-type"] ?? ""), text: body.toString("utf8"), prefetch };
   } catch {
      await route.abort().catch(() => undefined);
      return { url, kind: "rsc", text: null, prefetch };
   }
}

export interface Traffic {
   requests: string[];
   /** Every response the page has received so far, with its body. */
   responses(): Promise<Received[]>;
   /** Narrowly document an HTML/RSC response a test intentionally abandons before completion. */
   acknowledgeIncomplete(acknowledgement: IncompleteAcknowledgement): void;
   /** Narrowly document a browser console error a test intentionally causes, such as the scripted failure of a browser-side read. */
   acknowledgeConsoleError(acknowledgement: ConsoleErrorAcknowledgement): void;
}

export interface InstrumentedTraffic {
   traffic: Traffic;
   /** Bounded automatic security scan. Call before closing the page's context. */
   finish(): Promise<void>;
}

/** Applies the catalog traffic/security invariant to any page, including a manually created browser context. */
export async function instrumentTraffic(page: Page, baseURL: string): Promise<InstrumentedTraffic> {
   const origin = new URL(baseURL).origin;
   const isAppFetch = (request: Request) => request.resourceType() === "fetch" && request.url().startsWith(origin);
   const requests: string[] = [];
   const requestHeaders: [string, string][] = [];
   interface TrackedRead extends UnfinishedResponse {
      promise: Promise<Received>;
      settled: boolean;
      value?: Received;
   }
   const reads: TrackedRead[] = [];
   const trackRead = (readPromise: Promise<Received>, meta: UnfinishedResponse) => {
      const tracked: TrackedRead = {
         ...meta,
         promise: readPromise.then(
            (value) => {
               tracked.settled = true;
               // The route/response metadata is conservative: a same-origin app fetch is treated as RSC even when a missing content type or failed fetch would otherwise look like an incidental resource.
               tracked.value = { ...value, kind: meta.kind, prefetch: meta.prefetch };
               return tracked.value;
            },
            () => {
               const value: Received = { url: meta.url, kind: meta.kind, text: meta.kind === "other" ? "" : null, prefetch: meta.prefetch };
               tracked.settled = true;
               tracked.value = value;
               return value;
            },
         ),
         settled: false,
      };
      reads.push(tracked);
      return tracked.promise;
   };
   const consoleErrors: string[] = [];
   const incompleteAcknowledgements: IncompleteAcknowledgement[] = [];
   const consoleErrorAcknowledgements: ConsoleErrorAcknowledgement[] = [];

   // Next cancels RSC prefetch streams once it has what it needs, and the browser then drops the body.
   // App fetches (RSC) therefore pass through here, recording the full body the server sent.
   await page.route("**/*", async (route) => {
      if (!isAppFetch(route.request())) return route.fallback();
      const request = route.request();
      const passed = trackRead(passThrough(route), { url: request.url(), kind: "rsc", prefetch: isPrefetch(request) });
      await passed;
   });
   page.on("request", (request) => {
      requests.push(request.url());
      requestHeaders.push(...Object.entries(request.headers()));
   });
   page.on("response", (response) => {
      if (isAppFetch(response.request())) return;
      const kind = kindOf(response.request().resourceType(), response.headers()["content-type"] ?? "");
      trackRead(read(response), { url: response.url(), kind, prefetch: isPrefetch(response.request()) });
   });
   page.on("console", (message) => void (message.type() === "error" && consoleErrors.push(message.text())));
   page.on("pageerror", (error) => void consoleErrors.push(error.message));

   const traffic = {
      requests,
      responses: () => Promise.all(reads.map((tracked) => tracked.promise)),
      acknowledgeIncomplete: (acknowledgement: IncompleteAcknowledgement) => void incompleteAcknowledgements.push(acknowledgement),
      acknowledgeConsoleError: (acknowledgement: ConsoleErrorAcknowledgement) => void consoleErrorAcknowledgements.push(acknowledgement),
   };
   const finish = async () => {
      // A test can finish while Next is still draining a prefetch it no longer needs. Explicit traffic readers
      // still await every body; this automatic scan bounds teardown and inspects every body that did complete.
      if (reads.some((tracked) => !tracked.settled)) {
         let timeout: ReturnType<typeof setTimeout> | undefined;
         await Promise.race([
            Promise.allSettled(reads.map((tracked) => tracked.promise)),
            new Promise<void>((resolve) => {
               timeout = setTimeout(resolve, 250);
            }),
         ]);
         if (timeout) clearTimeout(timeout);
      }
      const received = reads.filter((tracked) => tracked.settled).map((tracked) => tracked.value!);
      const unfinished = reads.filter((tracked) => !tracked.settled).map(({ url, kind, prefetch }) => ({ url, kind, prefetch }));
      const scan = scanTraffic({ serverOnlyOrigins: SERVER_ONLY_ORIGINS, previewTokens: PREVIEW_TOKENS, requests, requestHeaders, received, unfinished, incompleteAcknowledgements, consoleErrorAcknowledgements, consoleErrors });
      expect(scan.apiCalls, "the browser called the server-only content API").toEqual([]);
      expect(scan.apiMentions, "a response revealed the server-only API_URL").toEqual([]);
      expect(scan.tokenRequests, "a preview token reached a URL the browser requested").toEqual([]);
      expect(scan.credentialHeaders, "the browser sent a preview credential").toEqual([]);
      expect(scan.tokenResponses, "a response revealed a preview token").toEqual([]);
      expect(
         scan.incompleteSecurityBodies,
         `an HTML/RSC body the page needed was incomplete; explicitly acknowledged: ${scan.acknowledgedSecurityBodies.length}; incidental incomplete responses accounted separately: ${scan.incompleteIncidental.length}`,
      ).toEqual([]);
      expect(scan.consoleErrors, "browser console errors").toEqual([]);
   };
   return { traffic, finish };
}

/** Header the item-state double files each request under, so a test reads back only what its own browser sent. */
export const CALLER_HEADER = "x-e2e-caller";

/** Files every call this context's browser makes to the item-state double under `caller`. Server-side catalog calls go to another origin. */
export const tagCaller = (context: BrowserContext, caller: string) =>
   context.route(`${ITEM_API_ORIGIN}/**`, (route) => route.continue({ headers: { ...route.request().headers(), [CALLER_HEADER]: caller } }));

/** The requests that `caller` sent to the item-state double, as `METHOD path`, oldest first. */
export const itemStateLog = async (request: APIRequestContext, caller: string) =>
   (await (await request.get(`${ITEM_API_ORIGIN}/__item-state-log?caller=${encodeURIComponent(caller)}`)).json()) as string[];

/** What "makes no item-state request" means: any request about one item's state, whichever item. */
export const itemStateCalls = (lines: string[]) => lines.filter((line) => line.includes("/item-state/"));

export const test = base.extend<{ identity: Identity; traffic: Traffic; caller: string }>({
   identity: ["signed-out", { option: true }],
   /** This test run's own name for the item-state double: unique per test, retry, repeat and worker, whoever is signed in. */
   caller: async ({}, provide, { testId, retry, repeatEachIndex, workerIndex }) => provide(`${testId}.r${retry}.p${repeatEachIndex}.w${workerIndex}`),
   context: async ({ context, identity, baseURL, caller }, provide) => {
      if (identity !== "signed-out") await context.addCookies([sessionCookie(identity, baseURL!)]);
      await tagCaller(context, caller);
      await provide(context);
   },
   traffic: [
      async ({ page, baseURL }, provide) => {
         const instrumented = await instrumentTraffic(page, baseURL!);
         await provide(instrumented.traffic);
         await instrumented.finish();
      },
      { auto: true },
   ],
});

export { expect };

export { inlinedRsc };

export type Channel = "HTML" | "RSC" | "DOM" | "network";

export interface Exposure {
   channel: Channel;
   url: string;
}

/** Every channel through which `needle` reached the browser. DOM excludes scripts, so it is what is rendered. */
export async function exposures(page: Page, received: Received[], needle: string): Promise<Exposure[]> {
   return (await exposuresMany(page, received, [needle]))[needle];
}

/** `exposures` for several needles, reading the DOM and decoding each inlined RSC document only once. */
export async function exposuresMany(page: Page, received: Received[], needles: string[]): Promise<Record<string, Exposure[]>> {
   const found = Object.fromEntries(needles.map((needle) => [needle, [] as Exposure[]]));
   for (const { url, kind, text } of received) {
      const channel: Channel = kind === "document" ? "HTML" : kind === "rsc" ? "RSC" : "network";
      const inlined = kind === "document" && text !== null ? inlinedRsc(text) : "";
      for (const needle of needles) {
         if (text === null) found[needle].push({ channel, url: `${url} (body unreadable)` });
         else if (text.includes(needle)) found[needle].push({ channel, url });
         if (inlined.includes(needle)) found[needle].push({ channel: "RSC", url: `${url} (inlined in HTML)` });
      }
   }
   const dom = await page.evaluate(() => {
      const root = document.documentElement.cloneNode(true) as HTMLElement;
      root.querySelectorAll("script").forEach((script) => script.remove());
      return root.outerHTML;
   });
   for (const needle of needles) if (dom.includes(needle)) found[needle].push({ channel: "DOM", url: page.url() });
   return found;
}

/**
 * The premium canary is absent from every HTML document, RSC response (fetched or inlined), rendered DOM and
 * other response this page received, and `route` itself was inspected so the check cannot pass vacuously.
 */
export async function expectNoCanary(page: Page, traffic: Traffic, route: string, identity: Identity) {
   const received = await traffic.responses();
   const inspected = received.filter((r) => r.kind !== "other" && new URL(r.url).pathname === route);
   expect(inspected.length, `${route} as ${identity}: no HTML or RSC response was captured`).toBeGreaterThan(0);
   for (const document of inspected.filter((r) => r.kind === "document")) {
      expect(inlinedRsc(document.text ?? ""), `${route} as ${identity}: no inlined RSC payload decoded`).not.toBe("");
   }
   const leaks = await exposures(page, received, CANARY);
   expect(leaks, `${route} as ${identity}: premium canary reached the browser`).toEqual([]);
}
