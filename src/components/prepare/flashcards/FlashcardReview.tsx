"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { Flashcard, FlashcardOutcome } from "@/lib/preparation/flashcards";
import { flashcardFromDeck, flashcardFromDue, flashcardIntervalDays, nextFlashcardStep, nextReviewLabel, preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { cn } from "@/lib/utils";

/*
 * The catalogue flashcard review (the expanded-preparation flashcards contract, JR-1 §3.2): one card at a
 * time, front in serif; "Show answer" turns the card over — rotateY 0 to 180 degrees over 420 ms with
 * --ease-arrive, both faces backface-hidden, the card size fixed. The hidden face is inert and aria-hidden,
 * so it is never reachable by keyboard or screen reader. The three choices rise into view in their reserved
 * space, so nothing moves. After a choice the plain "Next: in {n} days" pill shows for a moment and is
 * announced politely; then the next card shows its front. With reduced motion the answer simply appears.
 * Memory practice only: no streaks, no mastery, no scores anywhere.
 */

const OUTCOME_LABELS: Record<FlashcardOutcome, string> = { again: "Again", almost: "Almost", knew_it: "Knew it" };
const OUTCOME_KEYS: Record<string, FlashcardOutcome> = { "1": "again", "2": "almost", "3": "knew_it" };

type ReadState =
   | { status: "loading" }
   | { status: "failed"; unauthenticated: boolean }
   | { status: "ready"; cards: Flashcard[]; lockedCount: number };

/**
 * The review itself. `itemId` scopes the sitting to one item's deck; without it the sitting is the due read.
 * `repository` injects the fixture in tests — production reads the one seam, never a passed object.
 */
export function FlashcardReview({ itemId, repository: injected }: { itemId?: string; repository?: PreparationRepository }) {
   const [read, setRead] = useState<ReadState>({ status: "loading" });
   const [index, setIndex] = useState(0);
   const [flipped, setFlipped] = useState(false);
   // The pill after a choice: the label and the sitting's own counter, so a stale pill never survives a card change.
   const [pill, setPill] = useState<{ label: string; seat: number } | null>(null);
   // The due dates the sitting has produced, for the closing line's "next cards are due" — keyed so a
   // failed write takes its own date back out: the line never claims a card was scheduled when it was not.
   const [producedDue, setProducedDue] = useState<Array<{ key: number; date: string }>>([]);
   const producedKey = useRef(0);
   // The write failure notice: said once, in plain words, and it stays until the sitting ends.
   const [writeFailed, setWriteFailed] = useState(false);
   const pillTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const repository = injected ?? preparationRepository();

   // The unavailable case is derived, never state: no client, or the flag off, is the same answer at every render.
   const unavailable = !repository || !preparationFlashcardsEnabled();

   useEffect(() => {
      if (!repository || !preparationFlashcardsEnabled()) return;
      let cancelled = false;
      const load = itemId
         ? repository.readFlashcardDeck(itemId).then((deck) => ({ cards: deck.items.map((card) => flashcardFromDeck(itemId, card)), lockedCount: deck.locked_card_count }))
         : repository.readFlashcardsDue().then((due) => ({ cards: due.items.map(flashcardFromDue), lockedCount: 0 }));
      load.then(
         ({ cards, lockedCount }) => {
            if (!cancelled) setRead({ status: "ready", cards, lockedCount });
         },
         (error: { unauthenticated?: boolean }) => {
            if (!cancelled) setRead({ status: "failed", unauthenticated: error?.unauthenticated === true });
         }
      );
      return () => {
         cancelled = true;
      };
   }, [repository, itemId]);

   const cards = read.status === "ready" ? read.cards : [];
   const lockedCount = read.status === "ready" ? read.lockedCount : 0;
   const card = cards[index] ?? null;
   const done = read.status === "ready" && cards.length > 0 && index >= cards.length;

   /** Advance past the pill: the pill fades, the next card shows its front. */
   const advance = useCallback(() => {
      if (pillTimer.current) clearTimeout(pillTimer.current);
      pillTimer.current = null;
      setPill(null);
      setFlipped(false);
      setIndex((position) => position + 1);
   }, []);

   const choose = useCallback(
      (outcome: FlashcardOutcome) => {
         if (!card || !repository) return;
         const seat = index;
         const expectedVersion = card.state?.version ?? 0;
         // The ladder answer is deterministic: the pill shows at once, the write confirms behind it. The
         // outcome itself is never kept — not in state, not in storage, nowhere (the contract).
         const step = nextFlashcardStep(card.state?.step ?? 0, outcome);
         const key = (producedKey.current += 1);
         setPill({ label: nextReviewLabel(step), seat });
         setProducedDue((dates) => [...dates, { key, date: flashcardDueFor(step) }]);
         pillTimer.current = setTimeout(advance, 1300);
         repository.reviewFlashcard(card.item_id, card.card_id, outcome, expectedVersion).catch(() => {
            // A failed write is said, never looped: the card does not come back (a lasting failure would
            // re-queue forever, and a different outcome under the same key is an idempotency conflict),
            // the closing line forgets the due date the write never confirmed, and the sitting re-reads
            // the state once so a version skew never repeats the failure on the next choice.
            setWriteFailed(true);
            setProducedDue((dates) => dates.filter((entry) => entry.key !== key));
            const reload = itemId
               ? repository.readFlashcardDeck(itemId).then((deck) => deck.items.map((fresh) => flashcardFromDeck(itemId, fresh)))
               : repository.readFlashcardsDue().then((due) => due.items.map(flashcardFromDue));
            reload.then(
               (freshCards) => {
                  setRead((current) => {
                     if (current.status !== "ready") return current;
                     const byId = new Map(freshCards.map((fresh) => [`${fresh.item_id}/${fresh.card_id}`, fresh]));
                     const cards = current.cards.flatMap((held, position) => {
                        if (position <= index) return [held];
                        const updated = byId.get(`${held.item_id}/${held.card_id}`);
                        return updated ? [updated] : [];
                     });
                     return { ...current, cards };
                  });
               },
               () => {
                  // The re-read failing too changes nothing — the notice already says what matters.
               }
            );
         });
      },
      [card, repository, index, itemId, advance]
   );

   // Keyboard: Space turns the card, 1/2/3 choose — never while the learner types in a field.
   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
         const target = event.target as HTMLElement | null;
         if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) return;
         if (event.key === " " && card && !flipped && !pill) {
            event.preventDefault();
            setFlipped(true);
            return;
         }
         const outcome = OUTCOME_KEYS[event.key];
         if (outcome && flipped && !pill) {
            event.preventDefault();
            choose(outcome);
         }
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
   }, [card, flipped, pill, choose]);

   useEffect(() => () => {
      if (pillTimer.current) clearTimeout(pillTimer.current);
   }, []);

   if (!unavailable && read.status === "loading") {
      return (
         <div role="status" aria-label="Loading" className="mx-auto flex max-w-reading flex-col gap-4 py-10">
            <div className="h-4 w-1/4 animate-pulse rounded bg-border" />
            <div className="h-64 w-full animate-pulse rounded-xl bg-border" />
            <span className="sr-only">Loading the cards.</span>
         </div>
      );
   }


   if (unavailable || read.status === "failed") {
      return (
         <div className="mx-auto max-w-reading py-10">
            <p className="m-0 text-body text-muted-foreground">
               {read.status === "failed" && read.unauthenticated ? "Sign in to review your cards." : "The cards could not be read right now."}
            </p>
         </div>
      );
   }

   if (cards.length === 0) {
      return (
         <div className="mx-auto max-w-reading py-10">
            <p className="m-0 text-body text-muted-foreground">No cards are due right now.</p>
            {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount} more cards with Premium.</p> : null}
         </div>
      );
   }

   if (done) {
      const upcoming = producedDue.map((entry) => entry.date).filter(Boolean).sort()[0];
      return (
         <div className="mx-auto max-w-reading py-10" data-flashcards-done="">
            <p className="m-0 text-body">Done for today.{upcoming ? ` Next cards are due ${upcoming}.` : ""}</p>
         </div>
      );
   }

   return (
      <div className="mx-auto flex max-w-reading flex-col py-6" data-flashcard-review="" data-flipped={flipped ? "" : undefined}>
         {/* One polite region for the sitting: the pill's label is announced once, then the region empties. */}
         <span role="status" aria-live="polite" className="sr-only">
            {pill?.label ?? ""}
         </span>
         <p className="m-0 mb-4 text-supporting text-muted-foreground">
            Card {index + 1} of {cards.length}
         </p>

         {/* The flip: the inner ring turns, both faces are backface-hidden and the size never changes. */}
         <div className="[perspective:1200px]">
            <div
               data-flashcard-flip=""
               className={cn(
                  "relative h-72 w-full transition-transform duration-[420ms] ease-[var(--ease-arrive)] [transform-style:preserve-3d] motion-reduce:transition-none",
                  flipped && "[transform:rotateY(180deg)]"
               )}
            >
               <div
                  aria-hidden={flipped}
                  inert={flipped}
                  data-flashcard-front=""
                  className="absolute inset-0 flex flex-col rounded-xl border border-border bg-surface p-6 shadow-sm [backface-visibility:hidden] md:p-8"
               >
                  <p className="m-0 flex-1 font-[family-name:var(--font-reader-serif)] text-[22px] leading-relaxed text-balance">{card.front}</p>
               </div>
               <div
                  aria-hidden={!flipped}
                  inert={!flipped}
                  data-flashcard-back=""
                  className="absolute inset-0 flex flex-col rounded-xl border border-border bg-surface p-6 shadow-sm [backface-visibility:hidden] [transform:rotateY(180deg)] md:p-8"
               >
                  <p className="m-0 flex-1 font-[family-name:var(--font-reader-serif)] text-[22px] leading-relaxed text-balance">{card.back}</p>
               </div>
            </div>
         </div>

         {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount} more cards with Premium.</p> : null}

         {writeFailed ? (
            <p role="status" className="m-0 mt-4 text-center text-supporting text-muted-foreground">
               The review was not saved.
            </p>
         ) : null}

         {/* The controls: their space is reserved from the start, so the choices rising in move nothing. */}
         <div className="mt-6 flex min-h-14 items-center justify-center gap-3 max-sm:sticky max-sm:bottom-4 max-sm:z-10 max-sm:-mx-2 max-sm:rounded-xl max-sm:bg-background max-sm:p-2">
            {!flipped ? (
               <button
                  type="button"
                  onClick={() => setFlipped(true)}
                  className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-6 text-body font-medium text-primary-foreground transition-[transform,filter,background-color,color] hover:brightness-[1.06] active:scale-[0.97]"
               >
                  Show answer
               </button>
            ) : pill ? (
               <span data-flashcard-pill="" className="inline-flex items-center rounded-full border border-border bg-muted px-4 py-2 text-supporting font-medium text-foreground">
                  {pill.label}
               </span>
            ) : (
               <div data-flashcard-choices="" className="motion-safe:animate-[flashcard-choice-in_200ms_var(--ease-standard)] flex w-full items-stretch justify-center gap-3">
                  {(Object.keys(OUTCOME_LABELS) as FlashcardOutcome[]).map((outcome) => (
                     <button
                        key={outcome}
                        type="button"
                        onClick={() => choose(outcome)}
                        className="inline-flex min-h-14 flex-1 cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-4 text-body font-medium transition-[transform,filter,background-color,color] hover:bg-muted active:scale-[0.97] sm:max-w-40"
                     >
                        {OUTCOME_LABELS[outcome]}
                     </button>
                  ))}
               </div>
            )}
         </div>
      </div>
   );
}

/** The earliest due date a step implies from today, for the closing line — a plain date, never a streak. */
function flashcardDueFor(step: number): string {
   const today = new Date();
   const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() + flashcardIntervalDays(step)));
   return date.toISOString().slice(0, 10);
}
