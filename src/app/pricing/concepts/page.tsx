import type { Metadata } from "next";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { PremiumConceptsShowcase } from "@/components/pricing/PremiumConceptsShowcase";
import { isPremiumConceptId } from "@/lib/billing/presentation";
import { purchaseEnabled } from "@/lib/purchase-flag";

export function generateMetadata(): Metadata {
   return withPreviewRobots({
      title: "Premium Concepts | InterviewNotes",
      description: "Interactive comparison of four InterviewNotes Premium experiences with approved USD plans, honest availability, and live checkout integration.",
   });
}

export default async function PricingConceptsPage({ searchParams }: { searchParams: Promise<{ concept?: string | string[] }> }) {
   const { concept: raw } = await searchParams;
   const candidate = Array.isArray(raw) ? raw[0] : raw;
   const initialConcept = isPremiumConceptId(candidate) ? candidate : "product-value";

   return (
      <>
         <PreviewMarker />
         <div data-pricing data-pricing-concepts>
            <PageContainer as="main" className="py-12 md:py-16">
               <PremiumConceptsShowcase
                  initialConcept={initialConcept}
                  apiUrl={process.env.NEXT_PUBLIC_API_URL || null}
                  purchaseOn={purchaseEnabled()}
               />
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
