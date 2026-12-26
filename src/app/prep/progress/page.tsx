import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PreparationProgress } from "@/components/preparation/PreparationProgress";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Progress | InterviewNotes",
   // Signed-in preparation state is never indexed: the path is in the UNINDEXED rule, and the page repeats it.
   robots: { index: false, follow: false },
};

/** The preparation progress. The expanded experience is behind its flag (default off); off is indistinguishable from absent. */
export default function PrepProgressPage() {
   if (!preparationExperienceEnabled()) notFound();
   return <PreparationProgress />;
}
