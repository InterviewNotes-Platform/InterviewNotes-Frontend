import { describe, expect, it } from "vitest";
import { TRACK_FAMILIES, trackIdentity, trackIdentityOfHref } from "./trackFamily";

describe("Track colour families", () => {
   it("gives each of the seven Tracks its own family and short label, by slug", () => {
      const identities = Object.values(TRACK_FAMILIES);
      expect(identities).toHaveLength(7);
      expect(new Set(identities.map((i) => i.family)).size).toBe(7);
      expect(new Set(identities.map((i) => i.icon)).size).toBe(7);
      expect(trackIdentity("genai-system-design")).toMatchObject({ family: "violet", shortLabel: "GenAI" });
      expect(trackIdentityOfHref("/tracks/ml-and-ai-coding")).toMatchObject({ family: "olive", shortLabel: "Coding" });
   });

   it("is neutral, with no short label, for any other slug, including an object's own member names", () => {
      for (const slug of ["a-new-track", "GenAI System Design", "constructor", "toString", ""]) {
         expect(trackIdentity(slug)).toMatchObject({ family: "neutral", shortLabel: null });
      }
   });
});
