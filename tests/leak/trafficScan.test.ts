import { describe, expect, it } from "vitest";
import { isPrefetchHeaders, scanTraffic, type TrafficScanInput } from "./trafficScan";

const input = (overrides: Partial<TrafficScanInput>): TrafficScanInput => ({
   serverOnlyOrigins: ["http://127.0.0.1:3101"],
   previewTokens: ["preview-secret"],
   requests: [],
   requestHeaders: [],
   received: [],
   unfinished: [],
   consoleErrors: [],
   ...overrides,
});

describe("scanTraffic", () => {
   it("classifies a slow router prefetch left unfinished at teardown as incidental", () => {
      const result = scanTraffic(input({ unfinished: [{ url: "http://app.test/lessons/free?_rsc=slow", kind: "rsc", prefetch: true }] }));
      expect(result.incompleteSecurityBodies).toEqual([]);
      expect(result.incompleteIncidental).toEqual(["http://app.test/lessons/free?_rsc=slow (unfinished)"]);
   });

   it("classifies a cancelled router prefetch with an unreadable body as incidental", () => {
      const result = scanTraffic(input({ received: [{ url: "http://app.test/lessons/free?_rsc=cancelled", kind: "rsc", text: null, prefetch: true }] }));
      expect(result.incompleteSecurityBodies).toEqual([]);
      expect(result.incompleteIncidental).toEqual(["http://app.test/lessons/free?_rsc=cancelled (unreadable)"]);
   });

   it("flags a completed response containing a prohibited preview token", () => {
      const result = scanTraffic(input({ received: [{ url: "http://app.test/lessons/free", kind: "document", text: `<html>${"preview-secret"}</html>` }] }));
      expect(result.tokenResponses).toEqual(["http://app.test/lessons/free"]);
   });

   it("flags a completed response revealing the server-only API origin", () => {
      const result = scanTraffic(input({ received: [{ url: "http://app.test/lessons/free", kind: "rsc", text: "http://127.0.0.1:3101/catalog/items" }] }));
      expect(result.apiMentions).toEqual(["http://app.test/lessons/free"]);
   });

   it("flags an unreadable HTML body the page actually needed", () => {
      const result = scanTraffic(input({ received: [{ url: "http://app.test/lessons/free", kind: "document", text: null }] }));
      expect(result.incompleteSecurityBodies).toEqual(["http://app.test/lessons/free (unreadable)"]);
      expect(result.incompleteIncidental).toEqual([]);
   });

   it("flags an unfinished non-prefetch RSC body the page actually needed", () => {
      const result = scanTraffic(input({ unfinished: [{ url: "http://app.test/lessons/free?_rsc=needed", kind: "rsc", prefetch: false }] }));
      expect(result.incompleteSecurityBodies).toEqual(["http://app.test/lessons/free?_rsc=needed (unfinished)"]);
      expect(result.incompleteIncidental).toEqual([]);
   });

   it("requires an explicit acknowledgement for an intentionally abandoned security-sensitive response", () => {
      const unfinished = [{ url: "http://app.test/tracks?_rsc=slow", kind: "rsc" as const }];
      const unacknowledged = scanTraffic(input({ unfinished }));
      expect(unacknowledged.incompleteSecurityBodies).toEqual(["http://app.test/tracks?_rsc=slow (unfinished)"]);

      const acknowledged = scanTraffic(
         input({
            unfinished,
            incompleteAcknowledgements: [
               {
                  reason: "the slow-navigation test intentionally ends before this response completes",
                  matches: (entry) => entry.url.startsWith("http://app.test/tracks?"),
               },
            ],
         }),
      );
      expect(acknowledged.incompleteSecurityBodies).toEqual([]);
      expect(acknowledged.acknowledgedSecurityBodies).toEqual(["http://app.test/tracks?_rsc=slow (unfinished): the slow-navigation test intentionally ends before this response completes"]);
   });

   it("narrowly acknowledges a slow-fault homepage RSC body a test intentionally abandons", () => {
      const acknowledgement = {
         reason: "the slow-fault test intentionally finishes while this page-data response is pending",
         matches: ({ url }: { url: string }) => {
            const parsed = new URL(url);
            return parsed.origin === "http://localhost:3110" && (parsed.pathname === "/" || parsed.pathname === "/tracks") && parsed.searchParams.has("_rsc");
         },
      };
      const unfinished = [{ url: "http://localhost:3110/?_rsc=slow", kind: "rsc" as const }];
      const acknowledged = scanTraffic(input({ unfinished, incompleteAcknowledgements: [acknowledgement] }));
      expect(acknowledged.incompleteSecurityBodies).toEqual([]);
      expect(acknowledged.acknowledgedSecurityBodies).toEqual(["http://localhost:3110/?_rsc=slow (unfinished): the slow-fault test intentionally finishes while this page-data response is pending"]);

      const outsideMatcher = scanTraffic(input({ unfinished: [{ url: "http://localhost:3110/other?_rsc=slow", kind: "rsc" as const }], incompleteAcknowledgements: [acknowledgement] }));
      expect(outsideMatcher.incompleteSecurityBodies).toEqual(["http://localhost:3110/other?_rsc=slow (unfinished)"]);
   });

   it("keeps unfinished static resources incidental without hiding a security-sensitive unfinished body", () => {
      const result = scanTraffic(
         input({
            unfinished: [
               { url: "http://app.test/_next/static/chunk.js", kind: "other" },
               { url: "http://app.test/lessons/free", kind: "document" },
            ],
         }),
      );
      expect(result.incompleteIncidental).toEqual(["http://app.test/_next/static/chunk.js (unfinished)"]);
      expect(result.incompleteSecurityBodies).toEqual(["http://app.test/lessons/free (unfinished)"]);
   });
});

   it("removes exactly the acknowledged console errors and keeps the rest", () => {
      const result = scanTraffic(
         input({
            consoleErrors: ["Failed to load resource: the server responded with a status of 503 (Service Unavailable)", "a real application error"],
            consoleErrorAcknowledgements: [
               {
                  reason: "the intentionally failed read the test scripted",
                  matches: (error: string) => error.includes("status of 503"),
               },
            ],
         }),
      );
      expect(result.consoleErrors).toEqual(["a real application error"]);
      expect(result.acknowledgedConsoleErrors).toHaveLength(1);
   });

   it("passes every console error through when nothing is acknowledged", () => {
      const result = scanTraffic(input({ consoleErrors: ["a real application error"] }));
      expect(result.consoleErrors).toEqual(["a real application error"]);
      expect(result.acknowledgedConsoleErrors).toEqual([]);
   });

describe("isPrefetchHeaders", () => {
   it("recognizes Next router prefetch headers case-insensitively", () => {
      expect(isPrefetchHeaders({ "Next-Router-Prefetch": "1" })).toBe(true);
      expect(isPrefetchHeaders({ purpose: "prefetch;prerender" })).toBe(true);
      expect(isPrefetchHeaders({ "sec-purpose": "prefetch" })).toBe(true);
   });

   it("does not classify an ordinary navigation or data fetch as a prefetch", () => {
      expect(isPrefetchHeaders({ rsc: "1" })).toBe(false);
      expect(isPrefetchHeaders({})).toBe(false);
   });
});
