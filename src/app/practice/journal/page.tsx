import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { JournalScreen } from "@/components/journal/JournalScreen";
import { journalCommunicationEnabled } from "@/lib/preparation/flag";

// Every row on this page is the owner's private preparation state; nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Interview journal | InterviewNotes",
   // Private learner-authored state is never indexed.
   robots: { index: false, follow: false },
};

/** The interview journal and conversation plans, under Practice (approved layout B). Behind the journal-communication flag; off is indistinguishable from absent. */
export default function PracticeJournalPage() {
   if (!journalCommunicationEnabled()) notFound();
   return (
      <div className="mx-auto max-w-6xl px-4 pb-16 pt-8 md:px-6">
         <BackLink href="/practice" label="Practice" />
         <h1 className="m-0 mb-5 mt-3 text-title text-balance" tabIndex={-1}>
            Interview journal
         </h1>
         <JournalScreen />
      </div>
   );
}
