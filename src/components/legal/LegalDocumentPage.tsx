import { Footer } from "@/components/layout/Footer";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import type { LegalDocument } from "@/lib/legal/legalDocuments";

/**
 * The shared legal-document renderer, reached only for a fully approved document (the route 404s
 * otherwise). Every section is labelled by its heading; the version and effective date render
 * under the title. Nothing here is policy wording — the wording lands in the slots centrally.
 */
export function LegalDocumentPage({ document }: { document: LegalDocument }) {
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <ReadingColumn className="text-body text-muted-foreground">
               <h1 className="text-title text-foreground">{document.title}</h1>
               <p className="mt-2 text-supporting text-muted-foreground">
                  Version {document.version} · Effective {document.effectiveDate}
               </p>
               {document.sections.map((section) => (
                  <section key={section.key} aria-labelledby={`legal-${document.id}-${section.key}`} className="mt-10" data-legal-section={section.key}>
                     <h2 id={`legal-${document.id}-${section.key}`} className="text-section text-foreground">{section.heading}</h2>
                     {section.paragraphs.map((paragraph, index) => (
                        <p key={index} className="mt-3">
                           {paragraph}
                        </p>
                     ))}
                  </section>
               ))}
            </ReadingColumn>
         </PageContainer>
         <Footer />
      </>
   );
}
