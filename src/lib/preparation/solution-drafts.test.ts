import { describe, expect, it } from "vitest";
import type { PreparationDraft } from "./types";
import { newSolutionDraftPayload, solutionDraftFingerprint, solutionDraftKey, solutionDraftPayload } from "./solution-drafts";

function draft(payload: Record<string, unknown>, schemaVersion = "in.prep-draft/1"): PreparationDraft {
   return {
      draft_key: "external-solution:8a1b2c3d-0000-4000-8000-000000000001",
      schema_version: schemaVersion,
      payload,
      display_metadata: null,
      recovery_metadata: null,
      client_created_at: null,
      client_updated_at: null,
      created_at: "2027-01-02T10:00:00Z",
      updated_at: "2027-01-02T10:00:00Z",
      expires_at: "2027-02-01T10:00:00Z",
      version: 3,
   };
}

describe("solution draft payloads", () => {
   it("keys against the tracker row", () => {
      expect(solutionDraftKey("8a1b2c3d-0000-4000-8000-000000000001")).toBe("external-solution:8a1b2c3d-0000-4000-8000-000000000001");
   });

   it("reads a well-formed payload", () => {
      expect(solutionDraftPayload(draft({ language: "python", solution_text: "print(1)" }))).toEqual({ language: "python", solution_text: "print(1)" });
   });

   it("reads a payload missing either field as the fields it has", () => {
      expect(solutionDraftPayload(draft({ solution_text: "print(1)" }))).toEqual({ solution_text: "print(1)" });
      expect(solutionDraftPayload(draft({}))).toEqual({});
   });

   it("refuses a payload whose fields are not strings", () => {
      expect(solutionDraftPayload(draft({ language: 3, solution_text: "print(1)" }))).toBeNull();
      expect(solutionDraftPayload(draft({ solution_text: ["print(1)"] }))).toBeNull();
   });

   it("refuses a draft in any other schema", () => {
      expect(solutionDraftPayload(draft({ solution_text: "print(1)" }, "in.prep-mistake-draft/1"))).toBeNull();
   });

   it("builds the payload as the two composer fields", () => {
      expect(newSolutionDraftPayload({ language: "java", solution_text: "class A {}" })).toEqual({ language: "java", solution_text: "class A {}" });
   });

   it("the fingerprint changes with either field", () => {
      const base = solutionDraftFingerprint({ language: "python", solution_text: "a" });
      expect(solutionDraftFingerprint({ language: "java", solution_text: "a" })).not.toBe(base);
      expect(solutionDraftFingerprint({ language: "python", solution_text: "ab" })).not.toBe(base);
      expect(solutionDraftFingerprint({ language: "python", solution_text: "a" })).toBe(base);
   });
});
