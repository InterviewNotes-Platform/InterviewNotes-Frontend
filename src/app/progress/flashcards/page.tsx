import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/layout/BackLink";
import { FlashcardReview } from "@/components/prepare/flashcards/FlashcardReview";
import { preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";

// Every read on this page is the owner's own scheduling state, so nothing here is built or cached statically.
export const dynamic = "force-dynamic";

export const metadata: Metadata = {
   title: "Flashcards | InterviewNotes",
   robots: { index: false, follow: false },
};

/** The flashcard review sitting, under Progress: one card at a time, the owner's own memory practice. Behind
    the flashcards flag; off is indistinguishable from absent. */
export default async function ProgressFlashcardsPage({ searchParams }: { searchParams: Promise<{ item?: string }> }) {
   if (!preparationFlashcardsEnabled()) notFound();
   const { item } = await searchParams;
   return (
      <>
         <div className="mx-auto max-w-reading px-4 pt-8 md:px-6">
            <BackLink href="/progress" label="Progress" />
         </div>
         <div className="px-4 md:px-6">
            <Suspense>
               <FlashcardReview itemId={item} />
            </Suspense>
         </div>
      </>
   );
}
