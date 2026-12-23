import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DISCLOSURE_SLOTS, LEGAL_DOCUMENTS, legalDocument, legalDocumentComplete } from "@/lib/legal/legalDocuments";
import { LegalDocumentPage } from "./LegalDocumentPage";
import { LegalDisclosureSlot } from "./LegalDisclosureSlot";

// The commercial legal structure (owner addendum, specs#283 7994947441): slots and headings are
// structural only — no policy wording, company names, registration details, tax identifiers or
// support addresses may exist in this structure, and nothing renders beyond empty headings.

describe("legal document registry", () => {
   it("covers the owner-enumerated documents exactly once each", () => {
      const ids = LEGAL_DOCUMENTS.map((document) => document.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const required of ["terms", "refunds", "subscription", "ai-data-use", "cookies", "account-data", "support", "intellectual-property", "lifetime"]) {
         expect(ids).toContain(required);
      }
   });

   it("carries no policy wording anywhere: every slot is empty", () => {
      for (const document of LEGAL_DOCUMENTS) {
         for (const section of document.sections) {
            expect(section.paragraphs).toEqual([]);
         }
      }
      for (const slot of Object.values(DISCLOSURE_SLOTS)) {
         expect(slot.paragraphs).toEqual([]);
      }
   });

   it("keeps section keys unique within a document", () => {
      for (const document of LEGAL_DOCUMENTS) {
         const keys = document.sections.map((section) => section.key);
         expect(new Set(keys).size).toBe(keys.length);
      }
   });

   it("contains no company names, registration details, tax identifiers or support addresses", () => {
      const serialized = JSON.stringify(LEGAL_DOCUMENTS) + JSON.stringify(DISCLOSURE_SLOTS);
      expect(serialized).not.toMatch(/@/);
      expect(serialized).not.toMatch(/healthlogue/i);
      expect(serialized).not.toMatch(/\bGST\b|\bVAT\b|\bCIN\b|registration number/i);
   });
});

describe("legal document rendering", () => {
   it("no document is complete while slots are empty, so every route 404s until fully approved", () => {
      for (const document of LEGAL_DOCUMENTS) {
         expect(legalDocumentComplete(document), document.id).toBe(false);
         expect(document.version).toBeNull();
         expect(document.effectiveDate).toBeNull();
      }
   });

   it("a fully approved document renders headings, version and effective date with sections labelled by them", () => {
      const document = legalDocument("terms");
      if (!document) throw new Error("missing");
      const approved = {
         ...document,
         version: "0.test",
         effectiveDate: "2099-01-01",
         sections: document.sections.map((section) => ({ ...section, paragraphs: ["Structural test paragraph, not policy wording."] })),
      };
      render(<LegalDocumentPage document={approved} />);
      expect(screen.getByRole("heading", { level: 1, name: "Terms of Service" })).toBeTruthy();
      expect(screen.getByText(/Version 0.test · Effective 2099-01-01/)).toBeTruthy();
      for (const section of approved.sections) {
         const heading = screen.getByRole("heading", { level: 2, name: section.heading });
         expect(heading.id).toBe(`legal-terms-${section.key}`);
      }
      expect(screen.queryByText(/shall|hereby|liability for|refund of/i)).toBeNull();
   });
});

describe("disclosure slots", () => {
   it("render nothing at all while their content is empty", () => {
      const { container } = render(<LegalDisclosureSlot slot="checkout_annual_renewal" />);
      expect(container.innerHTML).toBe("");
   });
});
