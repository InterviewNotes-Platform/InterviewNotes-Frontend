import { describe, expect, it } from "vitest";
import { dateInTimezone, todayInTimezone } from "./dates";

describe("dateInTimezone (integrator review 8106291295): one calendar for comparison and display", () => {
   // East of UTC: 2026-12-27T20:00:00Z is December 28 at 01:30 in Asia/Kolkata.
   it("reads an instant in a timezone east of UTC, on both sides of midnight", () => {
      expect(dateInTimezone("2026-12-27T20:00:00Z", "Asia/Kolkata")).toBe("2026-12-28");
      expect(dateInTimezone("2026-12-27T10:00:00Z", "Asia/Kolkata")).toBe("2026-12-27");
   });

   // West of UTC: 2026-12-28T04:00:00Z is December 27 at 23:00 in America/New_York.
   it("reads an instant in a timezone west of UTC, on both sides of midnight", () => {
      expect(dateInTimezone("2026-12-28T04:00:00Z", "America/New_York")).toBe("2026-12-27");
      expect(dateInTimezone("2026-12-28T10:00:00Z", "America/New_York")).toBe("2026-12-28");
   });

   it("falls back to the UTC date without a timezone, never failing the screen", () => {
      expect(dateInTimezone("2026-12-27T20:00:00Z", null)).toBe("2026-12-27");
      expect(dateInTimezone("2026-12-27T20:00:00Z", "Not/AZone")).toBe("2026-12-27");
   });

   it("todayInTimezone reads 'now' in the same calendar", () => {
      expect(todayInTimezone("Asia/Kolkata", new Date("2026-12-27T20:00:00Z"))).toBe("2026-12-28");
      expect(todayInTimezone(null, new Date("2026-12-27T20:00:00Z"))).toBe("2026-12-27");
   });
});
