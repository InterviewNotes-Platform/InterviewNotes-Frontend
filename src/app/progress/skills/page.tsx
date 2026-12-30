import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { SkillsOverTime } from "@/components/review-progress/SkillsOverTime";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Skills over time | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

export default function SkillsPage() {
   if (!preparationExperienceEnabled()) notFound();
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-4xl">
               <BackLink href="/progress" label="Progress" />
               <h1 className="mt-4 text-2xl font-bold tracking-tight text-foreground md:text-3xl">Skills over time</h1>
               <SkillsOverTime />
            </div>
         </PageContainer>
         <Footer />
      </div>
   );
}
