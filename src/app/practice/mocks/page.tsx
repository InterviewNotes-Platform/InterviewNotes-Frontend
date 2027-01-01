import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { MockInterviews } from "@/components/preparation/MockInterviews";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Mock interviews | InterviewNotes",
   // Signed-in preparation state is never indexed: the path is in the UNINDEXED rule, and the page repeats it.
   robots: { index: false, follow: false },
};

/** The Earlier-mocks screen, under Practice (design ruling 8104874391). Behind the preparation flag; off is indistinguishable from absent. */
export default function PracticeMocksPage() {
   if (!preparationExperienceEnabled()) notFound();
   return (
      <>
         <div className="mx-auto max-w-reading px-4 pt-8 md:px-6">
            <BackLink href="/practice" label="Practice" />
         </div>
         <MockInterviews />
      </>
   );
}
