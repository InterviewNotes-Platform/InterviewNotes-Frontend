import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ExternalTracker } from "@/components/preparation/ExternalTracker";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { preparationRepository } from "@/lib/preparation/client";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "External practice | InterviewNotes",
   // Signed-in preparation state is never indexed: the path is in the UNINDEXED rule, and the page repeats it.
   robots: { index: false, follow: false },
};

/** The external-practice tracker. The expanded experience is behind its flag (default off); off is indistinguishable from absent. */
export default function PrepExternalPage() {
   if (!preparationExperienceEnabled()) notFound();
   const repository = preparationRepository();
   if (!repository) return <PreparationUnavailable />;
   return <ExternalTracker repository={repository} />;
}
