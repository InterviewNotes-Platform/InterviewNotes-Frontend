import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { MockInterviewDetail } from "@/components/preparation/MockInterviewDetail";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Your mock | InterviewNotes",
   robots: { index: false, follow: false },
};

interface PageProps {
   params: Promise<{ id: string }>;
}

/** One mock's own page. Behind the preparation flag; off is indistinguishable from absent. */
export default async function PracticeMockDetailPage({ params }: PageProps) {
   if (!preparationExperienceEnabled()) notFound();
   const { id } = await params;
   return <MockInterviewDetail id={id} />;
}
