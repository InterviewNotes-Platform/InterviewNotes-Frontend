import { Footer } from "@/components/layout/Footer";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import type { LegalDocument } from "@/lib/legal/legalDocuments";

/**
 * The shared legal-document renderer. Structural headings always render — they are the owner's
 * own enumeration of what each policy must cover — while a section without approved content
 * renders no body at all. Nothing here is policy wording; the pages stay empty of claims until
 * the centrally reviewed wording lands in the slots.
 */
export function LegalDocumentPage({ document }: { document: LegalDocument }) {
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <ReadingColumn className="text-body text-muted-foreground">
               <h1 className="text-title text-foreground">{document.title}</h1>
               {document.sections.map((section) => (
                  <section key={section.key} aria-label={section.heading} className="mt-10" data-legal-section={section.key}>
                     <h2 className="text-section text-foreground">{section.heading}</h2>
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
