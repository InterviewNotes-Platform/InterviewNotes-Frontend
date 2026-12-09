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

   it("keeps ordinary field failures generic", () => {
      expect(failureText({ status: "invalid", fields: [{ field: "title", reason: "required" }] })).toBe("Not saved: title is required.");
   });
});
