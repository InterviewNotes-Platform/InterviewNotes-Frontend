import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { BackLink } from "@/components/layout/BackLink";
import { FlashcardReview } from "@/components/prepare/flashcards/FlashcardReview";
import { preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import { catalogHref } from "@/lib/catalog/routes";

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
   // An item-scoped deck belongs to its item: the way back is the item's own page, not Progress.
   const itemHref = item ? catalogHref(item) : null;
   return (
      <>
         <div className="mx-auto max-w-reading px-4 pt-8 md:px-6">
            <BackLink href={itemHref ?? "/progress"} label={itemHref ? "the item" : "Progress"} />
         </div>
         <main className="px-4 md:px-6">
            <Suspense>
               <FlashcardReview itemId={item} />
            </Suspense>
         </main>
      </>
   );
}
