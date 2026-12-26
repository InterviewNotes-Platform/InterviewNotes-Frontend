import type { Metadata } from "next";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { ProgressState } from "@/components/progress/ProgressState";
import { PreviewMarker } from "@/app/_catalog/PreviewMarker";

/**
 * Progress — a real page for everybody (owner decision 2026-12-26, spec §5.6): never a 404, never
 * invented numbers. Private data on a public address: noindex, out of the sitemap, and no learner
 * figure in the HTML — the state island asks with the reader's own token after the page loads.
 */
export const metadata: Metadata = {
   title: "Progress | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

// The shell is static and universal; nothing learner-specific is ever rendered into it.
export default function ProgressPage() {
   return (
      <>
         <PreviewMarker />
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-reading">
               <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Progress</h1>
               <ProgressState />
            </div>
         </PageContainer>
         <Footer />
      </>
   );
}
