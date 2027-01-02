"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { Flashcard, FlashcardOutcome } from "@/lib/preparation/flashcards";
import { flashcardFromDeck, flashcardFromDue, nextFlashcardStep, nextReviewLabel, preparationFlashcardsEnabled } from "@/lib/preparation/flashcards";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { useSignin } from "@/components/preparation/reads";
import { todayInTimezone } from "@/lib/preparation/dates";
import { loadSearchIndex } from "@/lib/search/indexClient";
import { cn } from "@/lib/utils";
import "./margin.css";

/*
 * The catalogue flashcard review in the owner-chosen margin design (30 Dec, design record 04b): one quiet
 * page with a ruled margin. The sitting opens on an overview — the cards grouped under the Lesson each
 * came from, one tick a card — then one card at a time with the sitting's log filed into the margin beside
 * it: a tick a card, filled and labelled with its return step once reviewed, longer for the card in hand.
 * Done, the margin lists what comes back under the day it comes back. Colour names the Lesson a card came
 * from; it never gives a grade. The card itself is the approved one (JR-1 §3.2), unchanged.
 *
 * Memory practice only: no streaks, no mastery, no scores anywhere. A failed save keeps the card on screen,
 * changes no date and files nothing in the log, and the rating can be tried again (the design record's
 * preview-fault correction) — so the pill and the advance wait on the write, never the other way round.
 */

const OUTCOME_LABELS: Record<FlashcardOutcome, string> = { again: "Again", almost: "Almost", knew_it: "Knew it" };
const OUTCOME_KEYS: Record<string, FlashcardOutcome> = { "1": "again", "2": "almost", "3": "knew_it" };
const LADDER_DAYS = [1, 3, 7, 14, 30];
const HUES = ["coral", "slate", "teal", "rose", "blue", "violet"] as const;

/** The source colour: stable per item, never a grade — a small hash of the item id into the six hues. */
function flashcardHue(itemId: string): (typeof HUES)[number] {
   let hash = 0;
   for (let position = 0; position < itemId.length; position += 1) hash = (hash * 31 + itemId.charCodeAt(position)) >>> 0;
   return HUES[hash % HUES.length];
}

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
   // The sitting's phases: the overview first, then the cards, then the done page.
   const [phase, setPhase] = useState<"overview" | "sitting" | "done">("overview");
   const [index, setIndex] = useState(0);
   const [flipped, setFlipped] = useState(false);
   // The step each reviewed card filed at, by sitting position — a scheduling fact, never the outcome,
   // kept in memory for the sitting and gone with it (the contract keeps the outcome itself nowhere).
   const [filedSteps, setFiledSteps] = useState<(number | null)[]>([]);
   // The pill after a choice: the label and the sitting's own counter, so a stale pill never survives a card change.
   const [pill, setPill] = useState<{ label: string; seat: number } | null>(null);
   // A write in flight: the choices wait on it, because a failed save must leave the card exactly where it was.
   const [writing, setWriting] = useState(false);
   // The write failure notice: said once, in plain words, and it stays until the sitting ends.
   const [writeFailed, setWriteFailed] = useState(false);
   // The closing line's date comes from the server, never the browser's arithmetic: when the sitting ends
   // the due read is asked once more (due on or before today + 30), and the earliest due_on after today is it.
   const [nextDue, setNextDue] = useState<string | null>(null);
   const [attempt, setAttempt] = useState(0);
   // The cards' titles: the item's own title from the public catalog index, never a backend field.
   const [titles, setTitles] = useState<Map<string, { title: string; href: string }> | null>(null);
   const pillTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
   // The write whose answer never arrived may have landed all the same — a lost response is not a refused
   // one. Its item, card and expected version are remembered, so a later conflict's fresh read can tell
   // "already written" apart from "written by another tab": the version only moves when a review is written.
   const failedWriteRef = useRef<{ item_id: string; card_id: string; expectedVersion: number } | null>(null);
   const backFaceRef = useRef<HTMLDivElement>(null);
   const showButtonRef = useRef<HTMLButtonElement>(null);
   const pillRef = useRef<HTMLSpanElement>(null);
   const headingRef = useRef<HTMLHeadingElement>(null);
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
            if (!cancelled) {
               setRead({ status: "ready", cards, lockedCount });
               setPhase("overview");
               setIndex(0);
               setFlipped(false);
               setFiledSteps([]);
               setPill(null);
               setWriteFailed(false);
            }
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

   /** Advance past the pill: the pill fades, the next card shows its front — or the sitting is done. */
   const cardsRef = useRef(cards);
   useEffect(() => {
      cardsRef.current = cards;
   }, [cards]);
   const advance = useCallback(() => {
      if (pillTimer.current) clearTimeout(pillTimer.current);
      pillTimer.current = null;
      setPill(null);
      setFlipped(false);
      // The length is read where the decision executes, not where the closure was born: a conflict's fresh
      // read can trim the later cards between the write and the pill's moment, and a stale length would
      // index past the trimmed list.
      if (index + 1 >= cardsRef.current.length) {
         setPhase("done");
      } else {
         setIndex((position) => position + 1);
      }
   }, [index]);

   const choose = useCallback(
      (outcome: FlashcardOutcome) => {
         if (!card || !repository || writing) return;
         const seat = index;
         const expectedVersion = card.state?.version ?? 0;
         const step = nextFlashcardStep(card.state?.step ?? 0, outcome);
         // The write leads and the pill follows it (the design record's correction): a failed save keeps the
         // card on screen, changes no date and files nothing, and the rating can be tried again — so nothing
         // moves until the backend has the review. The outcome itself is never kept — the step is a
         // scheduling fact; what was pressed is gone the moment the write leaves.
         const file = (stepFiled = step) => {
            setWriteFailed(false);
            setFiledSteps((steps) => {
               const next = [...steps];
               next[seat] = stepFiled;
               return next;
            });
            setPill({ label: nextReviewLabel(stepFiled), seat });
            pillTimer.current = setTimeout(advance, 1300);
         };
         setWriting(true);
         repository.reviewFlashcard(card.item_id, card.card_id, outcome, expectedVersion).then(
            () => {
               failedWriteRef.current = null;
               setWriting(false);
               file();
            },
            async (error) => {
               // A conflict is a stale version, so the state is re-read and the write retried once against the
               // fresh one (design check). Anything else — or a retry that fails too — is said in the design's
               // words: the card stays exactly where it was and the rating can be tried again.
               const reload = itemId
                  ? repository.readFlashcardDeck(itemId).then((deck) => deck.items.map((fresh) => flashcardFromDeck(itemId, fresh)))
                  : repository.readFlashcardsDue().then((due) => due.items.map(flashcardFromDue));
               const freshCards = await reload.catch(() => null);
               const conflict = (error as { conflict?: boolean })?.conflict === true;
               let retried = false;
               let gone = false;
               let landedStep: number | null = null;
               if (conflict && freshCards) {
                  const fresh = freshCards.find((candidate) => candidate.item_id === card.item_id && candidate.card_id === card.card_id);
                  if (fresh) {
                     const failed = failedWriteRef.current;
                     if (failed && failed.item_id === card.item_id && failed.card_id === card.card_id && (fresh.state?.version ?? 0) > failed.expectedVersion) {
                        // The write whose answer was lost did land — the version moved past the attempt, and
                        // the version only moves when a review is written. This press is that same intent
                        // retried, never a second review: nothing is written again, and the sitting files
                        // what the fresh read says the card truly became, then moves on.
                        landedStep = fresh.state?.step ?? null;
                     } else {
                        retried = await repository.reviewFlashcard(card.item_id, card.card_id, outcome, fresh.state?.version ?? 0).then(
                           () => true,
                           () => false
                        );
                     }
                  } else {
                     // The card is no longer in the read at all — reviewed in another tab or on another
                     // device, or gone from the deck. Nothing can be filed for it and nothing should be:
                     // the sitting moves on, or this press would fail the same way forever.
                     gone = true;
                  }
               }
               // The trim is applied to the ref before any navigation: a state updater runs at apply time,
               // far too late for the advance in this very handler, and the pill's timer after a retried
               // write must read the list as it truly stands as well.
               if (freshCards) {
                  const byId = new Map(freshCards.map((fresh) => [`${fresh.item_id}/${fresh.card_id}`, fresh]));
                  const trim = (list: typeof cards) =>
                     list.flatMap((held, position) => {
                        if (position <= index) return [held];
                        const fresh = byId.get(`${held.item_id}/${held.card_id}`);
                        return fresh ? [fresh] : [];
                     });
                  cardsRef.current = trim(cardsRef.current.length > 0 ? cardsRef.current : cards);
                  setRead((current) => {
                     if (current.status !== "ready") return current;
                     return { ...current, cards: trim(current.cards) };
                  });
               }
               if (!conflict) {
                  // Anything but a conflict can be a write that landed with its answer lost. Remember the
                  // attempt: if the next press conflicts and the fresh read shows the version moved past it,
                  // the review is already written and no second one may go out.
                  failedWriteRef.current = { item_id: card.item_id, card_id: card.card_id, expectedVersion };
               }
               setWriting(false);
               if (retried) {
                  failedWriteRef.current = null;
                  file();
               } else if (landedStep !== null) {
                  failedWriteRef.current = null;
                  file(landedStep);
               } else if (gone) {
                  setWriteFailed(false);
                  advance();
               } else setWriteFailed(true);
            }
         );
      },
      [card, repository, index, itemId, advance, writing]
   );

   // Keyboard: Space turns the card, 1/2/3 choose — never while the learner types in a field.
   useEffect(() => {
      const onKey = (event: KeyboardEvent) => {
         if (signedOut || phase !== "sitting") return;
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
         if (outcome && flipped && !pill && !writing) {
            event.preventDefault();
            choose(outcome);
         }
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
   }, [card, flipped, pill, choose, signedOut, phase, writing]);

   // Focus follows the sitting (design check): turning the card moves it to the answer — which keeps its
   // visible ring, a keyboard user is owed to see where they are — the pill holds it while the write settles,
   // advancing moves it to the next card's Show answer, and each phase change lands on the view's heading —
   // never lost to the body in between.
   useEffect(() => {
      if (flipped) backFaceRef.current?.focus();
   }, [flipped]);
   useEffect(() => {
      if (pill) pillRef.current?.focus();
   }, [pill]);
   useEffect(() => {
      // The first card as well as every later one: Start is removed when the sitting begins, and nothing
      // else catches the focus it held — Show answer is where a keyboard user's hands already are.
      if (phase === "sitting" && !pill) showButtonRef.current?.focus();
   }, [index, phase, pill]);
   useEffect(() => {
      if (phase !== "sitting") headingRef.current?.focus();
   }, [phase]);

   // The closing line's date: one more due read when the sitting ends, the earliest due_on after today.
   // The comparison is the server's own day-frame — the profile's timezone, where the server writes and
   // compares the due_on days — never the browser's local date: a browser ahead of that frame would read
   // tomorrow's cards as today's and drop the line. The profile read is supplementary: its failure falls
   // back to UTC rather than taking the line down. The thirty-day window is plain day arithmetic on the
   // same day, so the read and the filter share one calendar.
   useEffect(() => {
      if (phase !== "done" || !repository) return;
      let cancelled = false;
      repository.readProfile().then(
         (profile) => profile.timezone,
         () => null
      ).then((timezone) => {
         if (cancelled) return;
         const todayText = todayInTimezone(timezone);
         const [year, month, day] = todayText.split("-").map(Number);
         const windowEnd = new Date(Date.UTC(year, month - 1, day + 30)).toISOString().slice(0, 10);
         repository.readFlashcardsDue(windowEnd).then(
            (due) => {
               if (cancelled) return;
               const earliest = due.items.map((item) => item.due_on).filter((dueDay) => dueDay > todayText).sort()[0] ?? null;
               setNextDue(earliest);
            },
            () => {
               // A failed read omits the date — the line never guesses.
            }
         );
      });
      return () => {
         cancelled = true;
      };
   }, [phase, repository]);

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
         <div className="mx-auto max-w-reading py-10" data-flashcards-empty="">
            <h2 ref={headingRef} tabIndex={-1} className="m-0 font-[family-name:var(--font-reader-serif)] text-[23px] font-semibold outline-none">
               Nothing is due
            </h2>
            {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount === 1 ? "1 more card" : `${lockedCount} more cards`} with Premium.</p> : null}
         </div>
      );
   }

   if (phase === "done") {
      return <DoneView cards={cards} filedSteps={filedSteps} titles={titles} nextDue={nextDue} writeFailed={writeFailed} lockedCount={lockedCount} headingRef={headingRef} />;
   }

   if (phase === "overview") {
      return <Overview cards={cards} titles={titles} lockedCount={lockedCount} itemId={itemId} headingRef={headingRef} onStart={() => setPhase("sitting")} />;
   }

   return (
      <div className="mx-auto w-full max-w-reading py-6" data-flashcard-review="" data-flipped={flipped ? "" : undefined}>
         {/* One polite region for the sitting: the pill's label is announced once, then the region empties. */}
         <span role="status" aria-live="polite" className="sr-only">
            {pill?.label ?? ""}
         </span>
         <h2 ref={headingRef} tabIndex={-1} className="sr-only">
            Review
         </h2>
         <div className="fc-row fc-cardrow fc-hue" data-hue={flashcardHue(card.item_id)}>
            <div className="fc-margin">
               <SittingLog cards={cards} filedSteps={filedSteps} index={index} lastFiled={pill ? pill.seat : -1} />
            </div>
            <div className="fc-body">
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
                        className="col-start-1 row-start-1 flex flex-col rounded-xl border border-border bg-surface p-6 shadow-sm [backface-visibility:hidden] [transform:rotateY(180deg)] md:p-8"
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
                     <span ref={pillRef} tabIndex={-1} data-flashcard-pill="" className="inline-flex items-center rounded-full border border-border bg-muted px-4 py-2 text-supporting font-medium text-foreground outline-none">
                        {pill.label}
                     </span>
                  ) : (
                     <div data-flashcard-choices="" className="motion-safe:animate-[flashcard-choice-in_200ms_var(--ease-standard)] flex w-full items-stretch justify-center gap-3">
                        {(Object.keys(OUTCOME_LABELS) as FlashcardOutcome[]).map((outcome) => (
                           <button
                              key={outcome}
                              type="button"
                              disabled={writing}
                              onClick={() => choose(outcome)}
                              className="inline-flex min-h-14 flex-1 cursor-pointer items-center justify-center rounded-md border border-border bg-surface px-4 text-body font-medium transition-[transform,filter,background-color,color] hover:bg-muted active:scale-[0.97] disabled:cursor-default disabled:opacity-60 sm:max-w-40"
                           >
                              {OUTCOME_LABELS[outcome]}
                           </button>
                        ))}
                     </div>
                  )}
               </div>
               <p className="m-0 mt-4 text-center text-supporting text-muted-foreground">Space shows the answer. 1, 2 and 3 choose.</p>
            </div>
         </div>
      </div>
   );
}

/** The sitting's log in the margin: one tick a card — filled and labelled with its return step once filed,
    longer for the card in hand, hollow for what is still to come. Never a grade: the label is a day count. */
function SittingLog({ cards, filedSteps, index, lastFiled }: { cards: Flashcard[]; filedSteps: (number | null)[]; index: number; lastFiled: number }) {
   return (
      <ol className="fc-log" aria-label="Cards in this review" data-flashcard-log="">
         {cards.map((held, position) => {
            const step = filedSteps[position] ?? null;
            const now = position === index && step === null;
            const state = step !== null ? "fc-was" : now ? "fc-now" : "fc-next";
            const days = step !== null ? LADDER_DAYS[step - 1] : 0;
            return (
               <li key={`${held.item_id}/${held.card_id}`} className={cn(state, position === lastFiled && "fc-fresh")} data-hue={flashcardHue(held.item_id)} data-log-position={position}>
                  <span className={step === null && !now ? "sr-only" : undefined}>{step !== null ? `${days} day${days > 1 ? "s" : ""}` : now ? "Now" : "Not yet"}</span>
                  <i className="fc-tick" aria-hidden="true" />
               </li>
            );
         })}
      </ol>
   );
}

/** The overview: the cards grouped under the Lesson each came from, one tick a card, the count in the
    margin — and the start written beside the whole. This is where the review is entered, never a surprise. */
function Overview({
   cards,
   titles,
   lockedCount,
   itemId,
   headingRef,
   onStart,
}: {
   cards: Flashcard[];
   titles: Map<string, { title: string; href: string }> | null;
   lockedCount: number;
   itemId?: string;
   headingRef: React.RefObject<HTMLHeadingElement | null>;
   onStart: () => void;
}) {
   const groups: [string, Flashcard[]][] = [];
   for (const held of cards) {
      const found = groups.find(([id]) => id === held.item_id);
      if (found) found[1].push(held);
      else groups.push([held.item_id, [held]]);
   }
   const single = itemId ? titles?.get(itemId)?.title : null;
   return (
      <div className="mx-auto w-full max-w-reading py-6" data-flashcards-overview="">
         <h2 ref={headingRef} tabIndex={-1} className="m-0 font-[family-name:var(--font-reader-serif)] text-[27px] font-semibold outline-none md:text-[32px]">
            {single ? `Cards from ${single}` : "Cards due today"}
         </h2>
         <ul className="m-0 mt-5 grid list-none gap-0 p-0">
            {groups.map(([id, group]) => (
               <li key={id} className="fc-row fc-hue" data-hue={flashcardHue(id)} data-flashcards-group="">
                  <div className="fc-margin">
                     {group.length} card{group.length > 1 ? "s" : ""}
                  </div>
                  <div className="fc-body">
                     <p className="m-0 font-[family-name:var(--font-reader-serif)] text-[20px] font-semibold">{titles?.get(id)?.title ?? id.split(".").pop()}</p>
                     <div className="fc-group-ticks mt-2 flex gap-1.5" aria-hidden="true">
                        {group.map((held, position) => (
                           <i key={held.card_id} className="inline-block h-[5px] w-[26px] rounded-[3px]" style={{ background: "var(--hue-mark)", ["--k" as never]: position } as never} />
                        ))}
                     </div>
                  </div>
               </li>
            ))}
            <li className="fc-row fc-hue" data-hue={flashcardHue(cards[0].item_id)}>
               <div className="fc-margin">
                  <span className="font-[family-name:var(--font-reader-serif)] text-[21px] font-semibold text-foreground">
                     {cards.length} card{cards.length > 1 ? "s" : ""}
                  </span>
               </div>
               <div className="fc-body">
                  <button
                     type="button"
                     onClick={onStart}
                     data-flashcards-start=""
                     className="inline-flex min-h-11 cursor-pointer items-center rounded-md bg-primary px-6 text-body font-medium text-primary-foreground transition-[transform,filter,background-color,color] hover:brightness-[1.06] active:scale-[0.97]"
                  >
                     Start
                  </button>
                  {lockedCount > 0 ? <p className="m-0 mt-3 text-supporting text-muted-foreground">{lockedCount === 1 ? "1 more card" : `${lockedCount} more cards`} with Premium.</p> : null}
               </div>
            </li>
         </ul>
      </div>
   );
}

/** The done page: what comes back, written under the day it comes back — the margin carries the days,
    the rows their fronts, and colour still only names the Lesson. Never a score. */
function DoneView({
   cards,
   filedSteps,
   titles,
   nextDue,
   writeFailed,
   lockedCount,
   headingRef,
}: {
   cards: Flashcard[];
   filedSteps: (number | null)[];
   titles: Map<string, { title: string; href: string }> | null;
   nextDue: string | null;
   writeFailed: boolean;
   lockedCount: number;
   headingRef: React.RefObject<HTMLHeadingElement | null>;
}) {
   const filed = cards
      .map((held, position) => ({ held, step: filedSteps[position] ?? null }))
      .filter((entry): entry is { held: Flashcard; step: number } => entry.step !== null)
      .sort((a, b) => a.step - b.step);
   return (
      <div className="mx-auto w-full max-w-reading py-6" data-flashcards-done="">
         <h2 ref={headingRef} tabIndex={-1} className="m-0 font-[family-name:var(--font-reader-serif)] text-[27px] font-semibold outline-none md:text-[32px]">
            Done for today
         </h2>
         {nextDue ? <p className="m-0 mt-1 text-supporting text-muted-foreground">Next cards are due {flashcardDateLabel(nextDue)}.</p> : null}
         {writeFailed ? (
            <p role="status" className="m-0 mt-3 text-supporting text-muted-foreground">
               Couldn&rsquo;t save that one. It will come back.
            </p>
         ) : null}
         <ul className="m-0 mt-5 grid list-none gap-0 p-0">
            {filed.map(({ held, step }, position) => {
               const days = LADDER_DAYS[step - 1];
               const first = position === 0 || filed[position - 1].step !== step;
               return (
                  <li key={`${held.item_id}/${held.card_id}`} className="fc-row fc-hue" data-hue={flashcardHue(held.item_id)} data-flashcards-done-row="">
                     <div className="fc-margin">{first ? <span className="font-semibold text-foreground">{days === 1 ? "Tomorrow" : `In ${days} days`}</span> : null}</div>
                     <div className="fc-body">
                        <p className="m-0 text-[17px]">{held.front}</p>
                        <p className="m-0 mt-0.5 text-supporting font-semibold" style={{ color: "var(--hue-ink)" }}>
                           {titles?.get(held.item_id)?.title ?? held.item_id.split(".").pop()}
                        </p>
                     </div>
                  </li>
               );
            })}
         </ul>
         {lockedCount > 0 ? <p className="m-0 mt-4 text-supporting text-muted-foreground">{lockedCount === 1 ? "1 more card" : `${lockedCount} more cards`} with Premium.</p> : null}
         <div className="mt-6">
            <Link
               href="/progress"
               className="inline-flex min-h-11 items-center rounded-md border border-border px-5 text-body font-medium text-foreground transition-micro hover:bg-muted"
            >
               Back to Progress
            </Link>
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
    by item_id, never invented: an item the index does not carry renders no line at all. The line's height is
    reserved whether or not the title has arrived, so nothing below it ever moves (the margin design's own
    44px line), and the link is a full-size target like every other control. */
function FromLine({ card, titles }: { card: Flashcard; titles: Map<string, { title: string; href: string }> | null }) {
   const item = titles?.get(card.item_id);
   return (
      <p data-flashcard-from="" className="m-0 mt-4 flex min-h-11 items-center gap-1 text-supporting text-muted-foreground">
         {item ? (
            <>
               From:{" "}
               <Link href={`${item.href}${card.source.section_id ? `#${card.source.section_id}` : ""}`} prefetch={false} className="inline-flex min-h-11 min-w-11 items-center text-foreground underline underline-offset-4">
                  {item.title}
               </Link>
            </>
         ) : null}
      </p>
   );
}
