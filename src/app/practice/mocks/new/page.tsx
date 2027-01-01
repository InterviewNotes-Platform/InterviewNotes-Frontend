import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MockSetup } from "@/components/preparation/MockSetup";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Set up a mock | InterviewNotes",
   robots: { index: false, follow: false },
};

/** The mock set-up screen. Behind the preparation flag; off is indistinguishable from absent. */
export default function PracticeMockNewPage() {
   if (!preparationExperienceEnabled()) notFound();
   return <MockSetup />;
}
