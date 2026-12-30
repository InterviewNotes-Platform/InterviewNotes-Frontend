import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { TodayPreparation } from "@/components/preparation/trail/TodayPreparation";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";

// Every read on this page is the owner's own preparation state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Today | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

/** The approved goals-and-revision Today screen. Behind the preparation flag; off is indistinguishable from absent. */
export default function ProgressTodayPage() {
   if (!preparationExperienceEnabled()) notFound();
   return (
      <>
         <div className="mx-auto max-w-reading px-4 pt-8 md:px-6">
            <BackLink href="/progress" label="Progress" />
         </div>
         <TodayPreparation />
      </>
   );
}
