"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Flashcard, FlashcardOutcome } from "@/lib/preparation/flashcards";
import { flashcardFromDeck, flashcardFromDue, nextFlashcardStep, nextReviewLabel, preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { useSignin } from "@/components/preparation/reads";
import { loadSearchIndex } from "@/lib/search/indexClient";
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
   // The write failure notice: said once, in plain words, and it stays until the sitting ends.
   const [writeFailed, setWriteFailed] = useState(false);
   // The closing line's date comes from the server, never the browser's arithmetic: when the sitting ends
   // the due read is asked once more (due on or before today + 30), and the earliest due_on after today is it.
   const [nextDue, setNextDue] = useState<string | null>(null);
   const [attempt, setAttempt] = useState(0);
   // The card's "From" line: the item's own title from the public catalog index, never a backend field.
   const [titles, setTitles] = useState<Map<string, { title: string; href: string }> | null>(null);
   const pillTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   const backFaceRef = useRef<HTMLDivElement>(null);
   const showButtonRef = useRef<HTMLButtonElement>(null);
   const repository = injected ?? preparationRepository();
   const signin = useSignin();

   // The unavailable case is derived, never state: no client, or the flag off, is the same answer at every render.
   const unavailable = !repository || !preparationFlashcardsEnabled();
   // Signing out anywhere — this tab or another — ends the sitting at once: the cards are the owner's own
   // rows and nothing of them stays on screen without the session.
   const signedOut = signin === "signed-out";

   useEffect(() => {
      let cancelled = false;
      loadSearchIndex().then(
         (index) => {
            if (cancelled) return;
            setTitles(new Map(index.items.map((row) => [row.content_id, { title: row.title, href: row.href }])));
         },
         () => {
            // An unreadable index omits the line — a card never invents where it came from.
         }
      );
      return () => {
         cancelled = true;
      };
   }, []);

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
   }, [repository, itemId, attempt]);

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
         setPill({ label: nextReviewLabel(step), seat });
         pillTimer.current = setTimeout(advance, 1300);
         repository.reviewFlashcard(card.item_id, card.card_id, outcome, expectedVersion).catch(async (error) => {
            // A conflict is a stale version, so the state is re-read and the write retried once against the
            // fresh one (design check). Anything else — or a retry that fails too — is said in the design's
            // words and the card is never re-queued: unsaved, it comes back in a later sitting on its own.
            const reload = itemId
               ? repository.readFlashcardDeck(itemId).then((deck) => deck.items.map((fresh) => flashcardFromDeck(itemId, fresh)))
               : repository.readFlashcardsDue().then((due) => due.items.map(flashcardFromDue));
            const freshCards = await reload.catch(() => null);
            let retried = false;
            if ((error as { conflict?: boolean })?.conflict === true && freshCards) {
               const fresh = freshCards.find((candidate) => candidate.item_id === card.item_id && candidate.card_id === card.card_id);
               if (fresh) {
                  retried = await repository.reviewFlashcard(card.item_id, card.card_id, outcome, fresh.state?.version ?? 0).then(
                     () => true,
                     () => false
                  );
               }
            }
            if (!retried) setWriteFailed(true);
            if (freshCards) {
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
            }
         });
      },
      [card, repository, index, itemId, advance]
   );

   // Keyboard: Space turns the card, 1/2/3 choose — never while the learner types in a field.
   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         if (signedOut) return;
         if (event.metaKey || event.ctrlKey || event.altKey || event.repeat) return;
         const target = event.target as HTMLElement | null;
         if (target && (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable)) return;
         // A dialog over the page owns every key inside it — a digit in the Account sheet is never a review.
         if (target instanceof HTMLElement && target.closest('[role="dialog"]')) return;
         // Space on a button or a link presses that control — the card never steals it.
         if (event.key === " " && target instanceof HTMLElement && target.closest("button, a")) return;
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
   }, [card, flipped, pill, choose, signedOut]);

   // Focus follows the sitting (design check): turning the card moves it to the answer, and advancing
   // moves it to the next card's Show answer — never lost to the body in between.
   useEffect(() => {
      if (flipped) backFaceRef.current?.focus();
   }, [flipped]);
   useEffect(() => {
      if (index > 0) showButtonRef.current?.focus();
   }, [index]);

   // The closing line's date: one more due read when the sitting ends, the earliest due_on after today.
   useEffect(() => {
      if (!done || !repository) return;
      const today = new Date();
      const local = (offset: number) => {
         const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset);
         return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      };
      const todayText = local(0);
      let cancelled = false;
      repository.readFlashcardsDue(local(30)).then(
         (due) => {
            if (cancelled) return;
            const earliest = due.items.map((item) => item.due_on).filter((day) => day > todayText).sort()[0] ?? null;
            setNextDue(earliest);
         },
         () => {
            // A failed read omits the date — the line never guesses.
         }
      );
      return () => {
         cancelled = true;
      };
   }, [done, repository]);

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


   if (unavailable || signedOut || read.status === "failed") {
      const showSignin = signedOut || (read.status === "failed" && read.unauthenticated);
      return (
         <div className="mx-auto max-w-reading py-10">
            <p className="m-0 text-body text-muted-foreground">{showSignin ? "Sign in to review your cards." : "The cards could not be read right now."}</p>
            {showSignin ? (
               <Link
                  href={`/login?redirect=${encodeURIComponent(itemId ? `/progress/flashcards?item=${encodeURIComponent(itemId)}` : "/progress/flashcards")}`}
                  className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-[var(--gold)] px-5 py-2 text-sm font-semibold text-[var(--gold-foreground)] transition-opacity hover:opacity-90"
               >
                  Sign in
               </Link>
            ) : read.status === "failed" ? (
               <button
                  type="button"
                  onClick={() => setAttempt((value) => value + 1)}
                  className="mt-3 inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted"
               >
                  Try again
               </button>
            ) : null}
         </div>
      );
   }

   if (cards.length === 0) {
      return (
         <div className="mx-auto max-w-reading py-10">
            <p className="m-0 text-body text-muted-foreground">No cards are due right now.</p>
            {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount === 1 ? "1 more card" : `${lockedCount} more cards`} with Premium.</p> : null}
         </div>
      );
   }

   if (done) {
      return (
         <div className="mx-auto max-w-reading py-10" data-flashcards-done="">
            <p className="m-0 text-body">Done for today.{nextDue ? ` Next cards are due ${flashcardDateLabel(nextDue)}.` : ""}</p>
            {writeFailed ? (
               <p role="status" className="m-0 mt-4 text-supporting text-muted-foreground">
                  Couldn&rsquo;t save that one. It will come back.
               </p>
            ) : null}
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

         {/* The flip: the inner ring turns, both faces share the one grid cell so the taller answer sizes
             the card — never a spill, however long the back runs — and the height starts at 288 px. */}
         <div className="[perspective:1200px]">
            <div
               key={index}
               data-flashcard-flip=""
               className={cn(
                  "grid min-h-72 w-full transition-transform duration-[420ms] ease-[var(--ease-arrive)] [transform-style:preserve-3d] motion-reduce:transition-none",
                  flipped && "[transform:rotateY(180deg)]"
               )}
            >
               <div
                  aria-hidden={flipped}
                  inert={flipped}
                  data-flashcard-front=""
                  className="col-start-1 row-start-1 flex flex-col rounded-xl border border-border bg-surface p-6 shadow-sm [backface-visibility:hidden] md:p-8"
               >
                  <p className="m-0 flex-1 font-[family-name:var(--font-reader-serif)] text-[22px] leading-relaxed text-balance">
                     <CardText text={card.front} />
                  </p>
                  <FromLine card={card} titles={titles} />
               </div>
               <div
                  ref={backFaceRef}
                  tabIndex={-1}
                  aria-hidden={!flipped}
                  inert={!flipped}
                  data-flashcard-back=""
                  className="col-start-1 row-start-1 flex flex-col rounded-xl border border-border bg-surface p-6 shadow-sm outline-none [backface-visibility:hidden] [transform:rotateY(180deg)] md:p-8"
               >
                  <p className="m-0 flex-1 font-[family-name:var(--font-reader-serif)] text-[22px] leading-relaxed text-balance">
                     <CardText text={card.back} />
                  </p>
                  <FromLine card={card} titles={titles} />
               </div>
            </div>
         </div>

         {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount === 1 ? "1 more card" : `${lockedCount} more cards`} with Premium.</p> : null}

         {writeFailed ? (
            <p role="status" className="m-0 mt-4 text-center text-supporting text-muted-foreground">
               Couldn&rsquo;t save that one. It will come back.
            </p>
         ) : null}

         {/* The controls: their space is reserved from the start, so the choices rising in move nothing. */}
         <div className="mt-6 flex min-h-14 items-center justify-center gap-3 max-sm:sticky max-sm:bottom-[calc(4rem+env(safe-area-inset-bottom)+0.5rem)] max-sm:z-10 max-sm:-mx-2 max-sm:rounded-xl max-sm:bg-background max-sm:p-2">
            {!flipped ? (
               <button
                  ref={showButtonRef}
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

/** A due date written like the other dates — "15 Jan"; the server's `YYYY-MM-DD` read as the plain day it is. */
function flashcardDateLabel(dueOn: string): string {
   const [year, month, day] = dueOn.split("-").map(Number);
   if (!year || !month || !day) return dueOn;
   return new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

/** Card text: inline code in backticks renders as code spans, the rest as plain text — nothing else is ever
    interpreted, and an unmatched backtick simply prints. */
function CardText({ text }: { text: string }) {
   const parts = text.split(/`([^`]+)`/g);
   return (
      <>
         {parts.map((part, index) =>
            index % 2 === 1 ? (
               <code key={index} className="font-[family-name:var(--font-geist-mono)] text-[0.82em]">
                  {part}
               </code>
            ) : (
               part
            )
         )}
      </>
   );
}

/** 'From: {item title}', linked to the item at the source section — the title from the public catalog index
    by item_id, never invented: an item the index does not carry renders no line at all. */
function FromLine({ card, titles }: { card: Flashcard; titles: Map<string, { title: string; href: string }> | null }) {
   const item = titles?.get(card.item_id);
   if (!item) return null;
   const href = `${item.href}${card.source.section_id ? `#${card.source.section_id}` : ""}`;
   return (
      <p data-flashcard-from="" className="m-0 mt-4 text-supporting text-muted-foreground">
         From:{" "}
         <Link href={href} prefetch={false} className="text-foreground underline underline-offset-4">
            {item.title}
         </Link>
      </p>
   );
}
