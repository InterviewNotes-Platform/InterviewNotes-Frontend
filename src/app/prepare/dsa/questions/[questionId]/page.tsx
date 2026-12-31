import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { prepEnabled } from "@/lib/prep-flag";
import { dsaCurriculumEnabled } from "@/lib/preparation/dsa";
import { DsaQuestionPage } from "./DsaQuestionPage";

export const metadata: Metadata = {
   title: "DSA practice | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

// Private curriculum surface: flag off answers not-found before anything renders.
export default async function DsaQuestionRoute({ params }: { params: Promise<{ questionId: string }> }) {
   if (!prepEnabled() || !dsaCurriculumEnabled()) notFound();
   const { questionId } = await params;
   return (
      <>
         <PageContainer as="main" className="py-8 md:py-10">
            <DsaQuestionPage questionId={decodeURIComponent(questionId)} />
         </PageContainer>
         <Footer />
      </>
   );
}
