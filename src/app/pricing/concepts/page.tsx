import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PreviewMarker } from "@/app/_catalog/PreviewMarker";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { PremiumConceptsShowcase } from "@/components/pricing/PremiumConceptsShowcase";
import { premiumConceptsEnabled } from "@/lib/billing/concepts-gate";
import { isPremiumConceptId } from "@/lib/billing/presentation";
import { purchaseEnabled } from "@/lib/purchase-flag";

export const dynamic = "force-dynamic";

export function generateMetadata(): Metadata {
   return {
      title: "Premium Concepts (Review Only) | InterviewNotes",
      description: "Server-gated interactive review of four InterviewNotes Premium concepts. Production commercial pricing lives at /pricing.",
      robots: { index: false, follow: false },
   };
}

export default async function PricingConceptsPage({ searchParams }: { searchParams: Promise<{ concept?: string | string[] }> }) {
   if (!premiumConceptsEnabled()) notFound();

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
