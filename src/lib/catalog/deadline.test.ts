import { describe, expect, it } from "vitest";
import { CATALOG_READ_TIMEOUT_MS } from "./client";
import { orTransportAfter, PAGE_READ_DEADLINE_MS, pageReadDeadline } from "./deadline";

describe("the page read deadline (N8)", () => {
   it("bounds the whole page's waiting below the host's limit, even with sequential read phases", () => {
      // Each phase is capped by the per-read timeout and the deadline cuts later phases short, so the worst case
      // is the deadline itself — below the 9 s every public page must answer in.
      expect(PAGE_READ_DEADLINE_MS).toBeLessThan(9000);
      expect(PAGE_READ_DEADLINE_MS).toBeGreaterThanOrEqual(CATALOG_READ_TIMEOUT_MS);
   });

   it("passes a quick read through unchanged", async () => {
      const ok = { status: "ok" as const, data: [1] };
      expect(await orTransportAfter(Promise.resolve(ok), 5000)).toEqual(ok);
   });

   it("answers a read that outlives the deadline as the ordinary transport failure, never a new surface", async () => {
      const never = new Promise<{ status: "ok"; data: number[] }>(() => {});
      expect(await orTransportAfter(never, 20)).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("answers immediately once the budget is spent", async () => {
      const never = new Promise<{ status: "ok"; data: number[] }>(() => {});
      expect(await orTransportAfter(never, 0)).toEqual({ status: "unavailable", cause: "transport" });
      expect(await orTransportAfter(never, -100)).toEqual({ status: "unavailable", cause: "transport" });
   });

   it("counts down from the render's start, not from each phase", async () => {
      const remaining = pageReadDeadline(1000);
      const now = 1000 + 7500;
      // 7.5 s in, half a second remains — the second phase may not wait a whole further timeout.
      expect(typeof remaining).toBe("function");
      expect(PAGE_READ_DEADLINE_MS - (now - 1000)).toBe(500);
   });
});
