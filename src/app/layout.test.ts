import { describe, expect, it } from "vitest";
import { HOME_METADATA } from "./home-copy";
import { metadata } from "./layout";

describe("root metadata", () => {
   it("uses the current product positioning as the fallback title and description", () => {
      expect(metadata).toEqual(HOME_METADATA);
      expect(JSON.stringify(metadata)).not.toMatch(/SDE 3|Staff & Principal|LLD|Ace Your Tech Interviews/);
   });
});
