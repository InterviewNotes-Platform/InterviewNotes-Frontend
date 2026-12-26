import { afterEach, describe, expect, it, vi } from "vitest";
import { activeArea, PREPARE_HREF, primaryNav, PRIMARY_NAV } from "./primary-navigation";

describe("primary navigation", () => {
   it("lists Home, Learn, Practice and Progress in that order with their exact destinations (owner decision 2026-12-26, spec §5.6)", () => {
      expect(PRIMARY_NAV.map(({ label, href }) => [label, href])).toEqual([
         ["Home", "/"],
         ["Learn", "/tracks"],
         ["Practice", "/practice"],
         ["Progress", "/progress"],
      ]);
   });

   it("keeps Pricing and FAQ out of the main menu — they stay in the footer", () => {
      expect(PRIMARY_NAV.map(({ label }) => label)).not.toContain("Pricing");
      expect(PRIMARY_NAV.map(({ label }) => label)).not.toContain("FAQ");
   });

   it("gives all four entries an area, since every one is a route now", () => {
      expect(PRIMARY_NAV.filter(({ area }) => area).map(({ label }) => label)).toEqual(["Home", "Learn", "Practice", "Progress"]);
   });
});

describe("primaryNav", () => {
   afterEach(() => vi.unstubAllEnvs());

   it("is the unchanged primary list while the flag is off, by default and for any value but true", () => {
      expect(primaryNav()).toBe(PRIMARY_NAV);
      for (const value of ["", "false", "1", "TRUE", "yes", " true"]) {
         vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", value);
         expect(primaryNav(), value).toBe(PRIMARY_NAV);
      }
   });

   it("adds Prepare after Practice, and nowhere else, when the flag is on", () => {
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
      expect(primaryNav().map(({ label, href }) => [label, href])).toEqual([
         ["Home", "/"],
         ["Learn", "/tracks"],
         ["Practice", "/practice"],
         ["Prepare", PREPARE_HREF],
         ["Progress", "/progress"],
      ]);
      expect(PREPARE_HREF).toBe("/prepare");
   });

   it("takes an explicit switch over the environment", () => {
      expect(primaryNav(true).map(({ label }) => label)).toContain("Prepare");
      vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
      expect(primaryNav(false)).toBe(PRIMARY_NAV);
   });
});

describe("activeArea", () => {
   it.each([
      ["/tracks", "learn"],
      ["/tracks/example", "learn"],
      ["/lessons/example", "learn"],
      ["/practice", "practice"],
      ["/practice/example", "practice"],
      ["/problems/example", "learn"],
      ["/knowledge", "learn"],
      ["/knowledge/example", "learn"],
      ["/learn", "learn"],
      ["/progress", "progress"],
      ["/prepare", "prepare"],
   ])("%s belongs to %s", (pathname, area) => {
      expect(activeArea(pathname)).toBe(area);
   });

   it("marks the homepage Home, exactly", () => {
      expect(activeArea("/")).toBe("home");
   });

   it.each(["/login", "/signup", "/demo", "/auth/callback", "/unknown/tracks", "/not-a-route", "/pricing"])(
      "%s belongs to no area",
      (pathname) => {
         expect(activeArea(pathname)).toBeNull();
      }
   );

   it("matches whole segments, never lookalike prefixes or inherited object keys", () => {
      for (const pathname of ["/tracksfoo", "/learner", "/learn-more", "/lessons.json", "/Tracks", "/constructor", "/__proto__"]) {
         expect(activeArea(pathname), pathname).toBeNull();
      }
   });

   it("ignores a trailing slash and a query or hash on a normalized pathname", () => {
      expect(activeArea("/tracks/")).toBe("learn");
      expect(activeArea("/problems/example?track=x")).toBe("learn");
      expect(activeArea("/knowledge#section")).toBe("learn");
   });

   it("never infers an area from a query value or a nested segment", () => {
      expect(activeArea("/login?redirect=/tracks")).toBeNull();
      expect(activeArea("/login?next=/learn/ml-system-design")).toBeNull();
      expect(activeArea("/auth/knowledge")).toBeNull();
      expect(activeArea("/progressfoo")).toBeNull();
   });

   it("has no area without a pathname or a leading slash", () => {
      expect(activeArea(null)).toBeNull();
      expect(activeArea(undefined)).toBeNull();
      expect(activeArea("")).toBeNull();
      expect(activeArea("tracks")).toBeNull();
   });
});
