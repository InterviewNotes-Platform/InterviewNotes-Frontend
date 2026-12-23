import type { Metadata } from "next";
import { PreviewMarker } from "@/app/_catalog/PreviewMarker";
import { BillingStatusPanel } from "@/components/billing/BillingStatusPanel";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";

export const metadata: Metadata = {
   title: "Billing | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

/** Account billing status. The server render carries no account fact; the client asks the backend with the reader's token. */
export default function AccountBillingPage() {
   return (
      <>
         <PreviewMarker />
         <div data-pricing>
            <PageContainer as="main" className="py-12 md:py-16">
               <div className="mx-auto max-w-4xl">
                  <BillingStatusPanel apiUrl={process.env.NEXT_PUBLIC_API_URL || null} />
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
