"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import { preparationRepository } from "@/lib/preparation/client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { useSignin } from "@/components/preparation/reads";

/*
 * The two entry points of the catalogue flashcards (JR-1 §3.2): 'Review n cards' at the end of a Lesson or
 * Knowledge item, and 'Due today: n cards' on Progress. Each is one quiet line, rendered only when the read
 * answers real cards — a failed read, an empty deck or the flag being off renders nothing at all, so the
 * page never rearranges for a feature that is not there.
 */

/** 'Review n cards' for one item's deck. Nothing renders until the count is known, and nothing for an empty deck. */
export function FlashcardEntry({ itemId, repository: injected }: { itemId: string; repository?: PreparationRepository }) {
   const [count, setCount] = useState<number | null>(null);
   const signin = useSignin();
   useEffect(() => {
      const repository = injected ?? preparationRepository();
      if (!repository || !preparationFlashcardsEnabled() || signin !== "signed-in") return;
      let cancelled = false;
      repository.readFlashcardDeck(itemId).then(
         (deck) => {
            if (!cancelled && deck.cards.length > 0) setCount(deck.cards.length);
         },
         () => {
            // A failed read is no entry point, never an error on the reading page.
         }
      );
      return () => {
         cancelled = true;
      };
   }, [injected, itemId, signin]);

   if (count === null) return null;
   return (
      <p data-flashcard-entry="" className="m-0 mt-8 text-supporting text-muted-foreground">
         <Link href={`/progress/flashcards?item=${encodeURIComponent(itemId)}`} prefetch={false} className="inline-flex min-h-11 items-center font-medium text-foreground underline-offset-4 hover:underline">
            Review {count} {count === 1 ? "card" : "cards"}
         </Link>
      </p>
   );
}

/** 'Due today: n cards' for the Progress screen: the due read's own count, quiet like the other rows. */
export function FlashcardsDueEntry({ repository: injected }: { repository?: PreparationRepository }) {
   const [count, setCount] = useState<number | null>(null);
   const signin = useSignin();
   useEffect(() => {
      const repository = injected ?? preparationRepository();
      if (!repository || !preparationFlashcardsEnabled() || signin !== "signed-in") return;
      let cancelled = false;
      repository.readFlashcardsDue().then(
         (due) => {
            if (!cancelled && due.cards.length > 0) setCount(due.cards.length);
         },
         () => {
            // No entry on a failed read.
         }
      );
      return () => {
         cancelled = true;
      };
   }, [injected, signin]);

   if (count === null) return null;
   return (
      <li data-quiet-row="" data-flashcards-due-entry="" className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
         <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-body text-foreground">Flashcards</p>
            <p className="m-0 text-supporting text-muted-foreground">Due today: {count} {count === 1 ? "card" : "cards"}.</p>
         </div>
         <Link href="/progress/flashcards" prefetch={false} className="inline-flex min-h-11 shrink-0 items-center rounded-md px-3 text-sm font-medium text-foreground underline-offset-4 hover:underline md:min-h-9">
            Review
         </Link>
      </li>
   );
}
