import { afterEach, describe, expect, it, vi } from "vitest";
import { LEGAL_DOCUMENTS, publishedLegalDocuments } from "@/lib/legal/legalDocuments";
import { generateMetadata } from "./[document]/page";

const terms = LEGAL_DOCUMENTS.find((document) => document.id === "terms")!;
const metadataFor = (document: string) => generateMetadata({ params: Promise.resolve({ document }) });

/** Fills the Terms document in place for one test; the real module ships every document empty. */
function publishTerms() {
   const original = { ...terms };
   Object.assign(terms, { version: "1", effectiveDate: "2027-01-01", sections: terms.sections.map((section) => ({ ...section, paragraphs: ["Approved wording."] })) });
   return () => Object.assign(terms, original);
}

describe("legal document discovery", () => {
   let restore = () => {};
   afterEach(() => {
      restore();
      restore = () => {};
      vi.unstubAllEnvs();
   });

   it("names nothing while no document is approved, even with the pages enabled", async () => {
      vi.stubEnv("NEXT_PUBLIC_LEGAL_PAGES_ENABLED", "true");
      expect(publishedLegalDocuments()).toEqual([]);
      expect(await metadataFor("terms")).toEqual({});
   });

   it("names nothing while the pages are disabled", async () => {
      restore = publishTerms();
      expect(publishedLegalDocuments()).toEqual([]);
      expect(await metadataFor("terms")).toEqual({});
   });

   it("gives a published document a canonical URL and a description", async () => {
      vi.stubEnv("NEXT_PUBLIC_LEGAL_PAGES_ENABLED", "true");
      restore = publishTerms();
      expect(publishedLegalDocuments().map((document) => document.id)).toEqual(["terms"]);
      const metadata = await metadataFor("terms");
      expect(metadata.alternates?.canonical).toBe("https://interviewnotes.io/legal/terms");
      expect(metadata.description).toBe("Terms of Service for InterviewNotes, effective 2027-01-01.");
   });
});
