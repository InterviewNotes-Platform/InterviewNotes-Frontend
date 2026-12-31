import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { BackLink } from "@/components/layout/BackLink";
import { MemoryDrawingsList } from "@/components/memory-diagrams/MemoryDrawingsList";
import { memoryDiagramEnabled } from "@/lib/memory-diagrams/flag";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Your drawings | InterviewNotes",
   robots: { index: false, follow: false },
};

/** The private draw-from-memory list. While the frontend gate is off it is indistinguishable from absent. */
export default function ProgressDrawingsPage() {
   if (!memoryDiagramEnabled()) notFound();
   return (
      <>
         <div className="mx-auto max-w-reading px-4 pt-8 md:px-6">
            <BackLink href="/progress" label="Progress" />
         </div>
         <main className="mx-auto max-w-reading px-4 pb-16 pt-4 md:px-6">
            <h1 className="m-0 mb-5 text-title">Your drawings</h1>
            <MemoryDrawingsList />
         </main>
      </>
   );
}
