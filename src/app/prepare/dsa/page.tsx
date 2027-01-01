import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { prepEnabled } from "@/lib/prep-flag";
import { dsaCurriculumEnabled } from "@/lib/preparation/dsa";
import { DsaHome } from "./DsaHome";

// The shell is static and universal; nothing learner-specific is ever rendered into it — the
// client island asks with the reader's own token after the page loads, the Progress precedent.
export const metadata: Metadata = {
   title: "DSA practice | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

// Private curriculum surface (contract section 13): noindex, never in the sitemap, and flag off
// answers not-found before anything renders.
export default function DsaPracticePage() {
   if (!prepEnabled() || !dsaCurriculumEnabled()) notFound();
   return (
      <>
         <PageContainer as="main" className="py-8 md:py-10">
            <DsaHome />
         </PageContainer>
         <Footer />
      </>
   );
}
