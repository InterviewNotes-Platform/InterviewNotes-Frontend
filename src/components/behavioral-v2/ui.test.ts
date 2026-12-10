import { describe, expect, it } from "vitest";
import { failureText } from "./ui";

describe("failureText", () => {
   it("explains a missing AI suggestion verification without exposing key material", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "attestation", reason: "required" }] })).toBe(
         "Not saved: this AI suggestion is missing its verification. Generate the suggestion again, then save it without editing.",
      );
   });

   it("explains key rotation as an invalid AI suggestion verification", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "attestation", reason: "invalid" }] })).toBe(
         "Not saved: this AI suggestion could not be verified. It may have been edited, or the service may have rotated its verification key. Generate the suggestion again, then save it without editing.",
      );
   });

   it("describes Premium denial without calling it a service failure", () => {
      expect(failureText({ status: "entitlement", code: "ai_not_entitled" })).toBe(
         "This feature needs Premium. Nothing was saved or changed; your existing information remains available. Review plans if you want to upgrade.",
      );
   });

   it("keeps ordinary field failures generic", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "title", reason: "required" }] })).toBe("Not saved: title is required.");
   });

   it("maps coded AI errors to exact user-facing messages instead of generic save failures", () => {
      expect(failureText({ status: "ai_error", code: "ai_consent_required" })).toMatch(/needs your consent first/i);
      expect(failureText({ status: "ai_error", code: "ai_disabled" })).toMatch(/isn't available for your account/i);
      expect(failureText({ status: "ai_error", code: "ai_input_too_large" })).toMatch(/too long for AI help/i);
      expect(failureText({ status: "ai_error", code: "ai_quota_exhausted", info: { window: "month" } })).toMatch(/this month's AI help/i);
      expect(failureText({ status: "ai_error", code: "ai_busy", info: { retryAfterSeconds: 20 } })).toMatch(/about 20 seconds/i);
      expect(failureText({ status: "ai_error", code: "ai_unavailable" })).toMatch(/unavailable right now/i);
   });
});
