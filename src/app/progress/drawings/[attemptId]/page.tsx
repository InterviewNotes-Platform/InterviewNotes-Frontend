import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { MemoryAttemptPage } from "@/components/memory-diagrams/MemoryAttemptPage";
import { memoryDiagramEnabled } from "@/lib/memory-diagrams/flag";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Drawing | InterviewNotes",
   robots: { index: false, follow: false },
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** One private draw-from-memory attempt. A malformed id is 404 before any owner-scoped backend request. */
export default async function ProgressDrawingAttemptPage({ params }: { params: Promise<{ attemptId: string }> }) {
   if (!memoryDiagramEnabled()) notFound();
   const { attemptId } = await params;
   if (!UUID.test(attemptId)) notFound();
   return (
      <>
         <div className="mx-auto max-w-[92rem] px-4 pt-8 md:px-6">
            <BackLink href="/progress/drawings" label="Your drawings" />
         </div>
         <main className="mx-auto max-w-[92rem] px-4 pb-16 pt-4 md:px-6">
            <MemoryAttemptPage attemptId={attemptId} />
         </main>
      </>
   );
}
