import { describe, expect, it } from "vitest";
import { isConsentStatus } from "./guards";

describe("isConsentStatus", () => {
   const base = {
      document_id: "behavioral-ai",
      required_version: "v1",
      accepted: true,
      accepted_at: "2026-12-01T00:00:00Z",
      withdrawn_at: null,
      ai_available: true,
   };

   it("accepts the answer when the optional display hints are omitted, as the server may", () => {
      expect(isConsentStatus(base)).toBe(true);
   });

   it("accepts the hints when present and rejects them when mistyped", () => {
      expect(isConsentStatus({ ...base, refine_available: true, engine_choices: [] })).toBe(true);
      expect(isConsentStatus({ ...base, refine_available: "yes" })).toBe(false);
      expect(isConsentStatus({ ...base, engine_choices: "fast" })).toBe(false);
   });

   it("still rejects a missing required field", () => {
      const { ai_available: _drop, ...without } = base;
      expect(isConsentStatus(without)).toBe(false);
   });
});
