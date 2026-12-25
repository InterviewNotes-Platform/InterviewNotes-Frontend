import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MockSessions } from "@/components/preparation/MockSessions";
import { PreparationUnavailable } from "@/components/preparation/PreparationUnavailable";
import { preparationRepository } from "@/lib/preparation/client";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Mock interviews | InterviewNotes",
   // Signed-in preparation state is never indexed: the path is in the UNINDEXED rule, and the page repeats it.
   robots: { index: false, follow: false },
};

/** The mock-interview list. The expanded experience is behind its flag (default off); off is indistinguishable from absent. */
export default function PrepMocksPage() {
   if (!preparationExperienceEnabled()) notFound();
   const repository = preparationRepository();
   if (!repository) return <PreparationUnavailable />;
   return <MockSessions repository={repository} />;
}
