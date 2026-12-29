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
            if (!cancelled && deck.items.length > 0) setCount(deck.items.length);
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

/** 'Due today: n cards' for the Progress screen: one item of the sections nav beside the mistake notebook,
    the same look, arriving with the group rather than a row of its own pushing the page down. */
export function FlashcardsDueEntry({ repository: injected }: { repository?: PreparationRepository }) {
   const [count, setCount] = useState<number | null>(null);
   const signin = useSignin();
   useEffect(() => {
      const repository = injected ?? preparationRepository();
      if (!repository || !preparationFlashcardsEnabled() || signin !== "signed-in") return;
      let cancelled = false;
      repository.readFlashcardsDue().then(
         (due) => {
            if (!cancelled && due.total > 0) setCount(due.total);
         },
         () => {
            // A failed read is no entry point, never an error on the Progress page.
         }
      );
      return () => {
         cancelled = true;
      };
   }, [injected, signin]);

   if (count === null) return null;
   return (
      <li data-flashcards-due-entry="">
         <Link href="/progress/flashcards" prefetch={false} className="inline-flex min-h-11 items-center text-[15px] font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
            Due today: {count} {count === 1 ? "card" : "cards"}
         </Link>
      </li>
   );
}
