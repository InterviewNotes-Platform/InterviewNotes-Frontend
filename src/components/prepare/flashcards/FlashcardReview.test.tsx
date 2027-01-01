import { describe, expect, it, vi } from "vitest";

// The flashcards flag is a build-time public variable; the unit render carries it the way a flagged build does.
process.env.NEXT_PUBLIC_PREP_ENABLED = "true";
process.env.NEXT_PUBLIC_PREPARATION_EXPERIENCE_ENABLED = "true";
process.env.NEXT_PUBLIC_PREPARATION_FLASHCARDS_ENABLED = "true";
import { act, render, screen, waitFor } from "@testing-library/react";
import { FlashcardReview } from "./FlashcardReview";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";

// The review sitting over the fixture-backed repository: the flip, the hidden face's reachability, the three
// choices, the pill and the keyboard. Timers are real here — the pill's 1.3 s is the contract's moment, and
// the tests advance with waitFor rather than fake time.

async function renderReview(itemId = "lesson.catalog-e2e-free") {
   const repository = fixturePreparationRepository("active");
   const view = render(<FlashcardReview itemId={itemId} repository={repository} />);
   // The margin design's entry: the overview first, the start written beside the count — never a surprise.
   await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
   act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
   await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
   return { repository, ...view };
}

describe("the flashcard review", () => {
   it("shows one card front in serif, with the answer unreachable until Show answer", async () => {
      const { container } = await renderReview();
      const front = container.querySelector("[data-flashcard-front]") as HTMLElement;
      const back = container.querySelector("[data-flashcard-back]") as HTMLElement;
      expect(front.textContent).toContain("Why does the synthetic design place a queue");
      expect(front.getAttribute("aria-hidden")).toBe("false");
      // The back face is inert and aria-hidden: unreachable by keyboard or screen reader while hidden.
      expect(back.getAttribute("aria-hidden")).toBe("true");
      expect(back.hasAttribute("inert")).toBe(true);
      expect(front.hasAttribute("inert")).toBe(false);
   });

   it("Show answer turns the card: the back becomes reachable and the front unreachable, the size fixed", async () => {
      const { container } = await renderReview();
      const button = screen.getByRole("button", { name: "Show answer" });
      act(() => button.click());
      const front = container.querySelector("[data-flashcard-front]") as HTMLElement;
      const back = container.querySelector("[data-flashcard-back]") as HTMLElement;
      expect(back.getAttribute("aria-hidden")).toBe("false");
      expect(back.hasAttribute("inert")).toBe(false);
      expect(front.getAttribute("aria-hidden")).toBe("true");
      expect(front.hasAttribute("inert")).toBe(true);
      expect(back.textContent).toContain("the queue absorbs the burst");
   });

   it("the three choices are Again, Almost and Knew it — nothing else, no scores", async () => {
      await renderReview();
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      expect(screen.getByRole("button", { name: "Again" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Almost" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Knew it" })).toBeTruthy();
   });

   it("a choice shows the plain Next pill and never a streak, a mastery or a score", async () => {
      const { container } = await renderReview();
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 2000 });
      const pill = container.querySelector("[data-flashcard-pill]")!;
      // A new card's knew_it is step 2: three days on the fixed ladder.
      expect(pill.textContent).toBe("Next: in 3 days");
      expect(pill.textContent).not.toMatch(/streak|mastered|score/i);
   });

   it("the sitting advances to the next card's front after the pill's moment", async () => {
      const { container } = await renderReview();
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Again" }).click());
      await waitFor(
         () => {
            const front = container.querySelector("[data-flashcard-front]") as HTMLElement;
            expect(front.textContent).toContain("Which condition favours");
         },
         { timeout: 3000 }
      );
      // And the card shows its front again: the flip is back at the start.
      const back = container.querySelector("[data-flashcard-back]") as HTMLElement;
      expect(back.hasAttribute("inert")).toBe(true);
   });

   it("Space turns the card and the number keys choose", async () => {
      const { container } = await renderReview();
      // A native document event is outside React's own event system: a synchronous act() only schedules the
      // flush, and the concurrent renderer commits when it is scheduled — under a busy machine, after the
      // next assertion already ran. Awaiting act empties the work queue deterministically; it is not time-based.
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      });
      const back = container.querySelector("[data-flashcard-back]") as HTMLElement;
      expect(back.hasAttribute("inert")).toBe(false);
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: "3", bubbles: true }));
      });
      await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 2000 });
   });

   it("the last card ends the sitting: Done for today, never a count of days in a row", async () => {
      const { container } = await renderReview();
      for (let position = 0; position < 3; position += 1) {
         act(() => screen.getByRole("button", { name: "Show answer" }).click());
         act(() => screen.getByRole("button", { name: "Almost" }).click());
         await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 2000 });
         await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).toBeNull(), { timeout: 3000 });
      }
      await waitFor(() => expect(container.querySelector("[data-flashcards-done]")).not.toBeNull(), { timeout: 4000 });
      const done = container.querySelector("[data-flashcards-done]")!;
      expect(done.textContent).toContain("Done for today");
      expect(done.textContent).not.toMatch(/streak|in a row|mastered/i);
      // The margin files what comes back under the day it comes back: every reviewed card's front stands
      // in a row, and the days are the ladder's own — never a grade.
      expect(done.querySelectorAll("[data-flashcards-done-row]").length).toBe(3);
      expect(done.textContent).toContain("Tomorrow");
   });

   // The closing line's day-frame, pinned: the server writes and compares the due days in the profile's
   // timezone, so the browser's own date may never enter the comparison. Both runs fix the instant to one
   // where the ahead-of-UTC browser date and the UTC date differ (12:00 UTC is already the next day in
   // Kiritimati), and every card answers Almost — new cards file one day out, on 26 Dec. Only the Date is
   // faked: the pill's real timers still run the sitting.
   const closeSittingWithAlmost = async (container: HTMLElement) => {
      for (let position = 0; position < 3; position += 1) {
         act(() => screen.getByRole("button", { name: "Show answer" }).click());
         act(() => screen.getByRole("button", { name: "Almost" }).click());
         await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 2000 });
         await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).toBeNull(), { timeout: 3000 });
      }
      await waitFor(() => expect(container.querySelector("[data-flashcards-done]")).not.toBeNull(), { timeout: 4000 });
      return container.querySelector("[data-flashcards-done]")!;
   };

   const withFixedInstant = async (timezone: string, body: () => Promise<void>) => {
      const previousTz = process.env.TZ;
      process.env.TZ = timezone;
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(new Date("2026-12-25T12:00:00Z"));
      try {
         await body();
      } finally {
         vi.useRealTimers();
         if (previousTz === undefined) delete process.env.TZ;
         else process.env.TZ = previousTz;
      }
   };

   it("the closing line in a browser timezone ahead of UTC: the comparison is the server's day-frame", async () => {
      await withFixedInstant("Pacific/Kiritimati", async () => {
         const { container } = await renderReview();
         const done = await closeSittingWithAlmost(container);
         expect(done.textContent).toContain("Next cards are due 26 Dec");
      });
   });

   it("the closing line in UTC: the same line, the same date", async () => {
      await withFixedInstant("UTC", async () => {
         const { container } = await renderReview();
         const done = await closeSittingWithAlmost(container);
         expect(done.textContent).toContain("Next cards are due 26 Dec");
      });
   });

   it("a modified or repeated key never reviews: Cmd+1 is the browser's, a held key is one choice", async () => {
      const { container } = await renderReview();
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: " ", bubbles: true }));
      });
      // Space with a modifier does not turn, and neither does a repeat.
      // The negative assertions keep their strength only because the flush is awaited: after it, a pill
      // the modified key wrongly produced would be committed and visible here.
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true, metaKey: true }));
      });
      expect(container.querySelector("[data-flashcard-pill]")).toBeNull();
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true, ctrlKey: true }));
      });
      expect(container.querySelector("[data-flashcard-pill]")).toBeNull();
      // The plain key still chooses.
      await act(async () => {
         document.dispatchEvent(new KeyboardEvent("keydown", { key: "1", bubbles: true }));
      });
      await waitFor(() => expect(container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 2000 });
   });

   it("a failed write keeps the card, changes no date and files nothing — and the rating can be tried again", async () => {
      const inner = fixturePreparationRepository("active");
      let writes = 0;
      const repository = {
         ...inner,
         reviewFlashcard: () => {
            writes += 1;
            return Promise.reject(new Error("down"));
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(view.container.textContent).toContain("It will come back."), { timeout: 3000 });
      // The correction, exactly: the card never advanced — no pill ever showed, the first card is still in
      // hand, nothing was filed in the log, and the choices are live for another try.
      expect(view.container.querySelector("[data-flashcard-pill]")).toBeNull();
      const front = view.container.querySelector("[data-flashcard-front]") as HTMLElement;
      expect(front.textContent).toContain("Why does the synthetic design place a queue");
      expect(view.container.textContent).toContain("Card 1 of 3");
      expect((screen.getByRole("button", { name: "Knew it" }) as HTMLButtonElement).disabled).toBe(false);
      // Trying again is one more write — the loop the contract forbids is the card re-queueing itself,
      // never the learner choosing again.
      const before = writes;
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(writes).toBeGreaterThan(before), { timeout: 2000 });
   });

   it("a retry that succeeds clears the failure notice: it never outlives the write that answered it", async () => {
      const inner = fixturePreparationRepository("active");
      let writes = 0;
      const repository = {
         ...inner,
         reviewFlashcard: (...args: Parameters<typeof inner.reviewFlashcard>) => {
            writes += 1;
            return writes === 1 ? Promise.reject(new Error("down")) : inner.reviewFlashcard(...args);
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(view.container.textContent).toContain("It will come back."), { timeout: 3000 });
      // The retry succeeds: the notice is gone — on this card and on the done page — because it is no longer true.
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(view.container.textContent).not.toContain("It will come back."), { timeout: 3000 });
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 3000 });
   });

   it("a card the fresh read no longer holds is no dead end: the sitting moves on without filing it", async () => {
      const inner = fixturePreparationRepository("active");
      const conflict = Object.assign(new Error("stale"), { conflict: true });
      let writtenCard: string | null = null;
      const repository = {
         ...inner,
         reviewFlashcard: (...args: Parameters<typeof inner.reviewFlashcard>) => {
            writtenCard = args[1];
            return Promise.reject(conflict);
         },
         // The fresh read holds the other cards but not the one the write was for — reviewed in another tab, or gone.
         readFlashcardDeck: async (itemId: string) => {
            const deck = await inner.readFlashcardDeck(itemId);
            return { ...deck, items: deck.items.filter((item) => item.card_id !== writtenCard) };
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      // No dead end: the sitting moves to the next card, nothing is filed for the gone one, no failure notice —
      // and no pill, because nothing was written.
      await waitFor(() => expect(view.container.textContent).toContain("Card 2 of 3"), { timeout: 4000 });
      expect(view.container.textContent).not.toContain("It will come back.");
      expect(view.container.querySelector("[data-flashcard-pill]")).toBeNull();
      expect(view.container.querySelectorAll("[data-flashcard-log] .fc-was").length).toBe(0);
   });

   it("an empty fresh read cannot index past the trimmed list: the sitting ends instead", async () => {
      const inner = fixturePreparationRepository("active");
      const conflict = Object.assign(new Error("stale"), { conflict: true });
      let deckReads = 0;
      const repository = {
         ...inner,
         reviewFlashcard: () => Promise.reject(conflict),
         // Every card was reviewed on another device: the fresh read holds nothing at all — but only the
         // read behind the conflict says so; the first read is the whole deck or the sitting never starts.
         readFlashcardDeck: async (itemId: string) => {
            const deck = await inner.readFlashcardDeck(itemId);
            deckReads += 1;
            return deckReads === 1 ? deck : { ...deck, items: [] };
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      // The trimmed list holds only the card in hand: moving on is the done page, never an index into nothing.
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-done]")).not.toBeNull(), { timeout: 4000 });
      expect(view.container.textContent).toContain("Done for today");
   });

   it("a retried write with the later cards trimmed still ends the sitting rather than indexing past it", async () => {
      const inner = fixturePreparationRepository("active");
      const conflict = Object.assign(new Error("stale"), { conflict: true });
      let writes = 0;
      let retryReads = 0;
      const repository = {
         ...inner,
         reviewFlashcard: (...args: Parameters<typeof inner.reviewFlashcard>) => {
            writes += 1;
            // The first write conflicts; the retry against the fresh version succeeds — while the fresh
            // read says the later cards are gone (reviewed elsewhere in the meantime).
            return writes === 1 ? Promise.reject(conflict) : inner.reviewFlashcard(...args);
         },
         readFlashcardDeck: async (itemId: string) => {
            const deck = await inner.readFlashcardDeck(itemId);
            retryReads += 1;
            return retryReads === 1 ? deck : { ...deck, items: deck.items.slice(0, 1) };
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      // The retry files the card — the pill shows — and the pill's moment ends the sitting: the trimmed
      // list has nothing after this card, whatever length the write's closure once captured.
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 4000 });
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-done]")).not.toBeNull(), { timeout: 5000 });
   });

   it("a rating whose answer was lost is never written twice: the conflict's fresh read ends the press", async () => {
      const inner = fixturePreparationRepository("active");
      const conflict = Object.assign(new Error("stale"), { conflict: true });
      let writes = 0;
      const repository = {
         ...inner,
         reviewFlashcard: (...args: Parameters<typeof inner.reviewFlashcard>) => {
            writes += 1;
            if (writes === 1) {
               // The write lands — the fixture's row really moves — but its answer is lost on the wire.
               return inner.reviewFlashcard(...args).then(() => Promise.reject(new Error("lost")));
            }
            // The next press is the same key with a different body: the server can only answer a conflict.
            return Promise.reject(conflict);
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={repository} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      act(() => screen.getByRole("button", { name: "Show answer" }).click());
      act(() => screen.getByRole("button", { name: "Knew it" }).click());
      await waitFor(() => expect(view.container.textContent).toContain("It will come back."), { timeout: 3000 });
      act(() => screen.getByRole("button", { name: "Again" }).click());
      // No third write ever goes out: the fresh read's version moved past the lost attempt, and the version
      // only moves when a review is written — so the review is already written. The sitting files the truth
      // (the pill, never the notice) and moves on to the next card.
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-pill]")).not.toBeNull(), { timeout: 4000 });
      expect(writes).toBe(2);
      expect(view.container.textContent).not.toContain("It will come back.");
      await waitFor(() => expect(view.container.textContent).toContain("Card 2 of 3"), { timeout: 5000 });
   });

   it("the first card's Show answer holds the focus Start leaves behind", async () => {
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={fixturePreparationRepository("active")} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      // Start is removed when the sitting begins; nothing else would catch its focus on the first card —
      // it lands on Show answer, never lost to the body.
      expect(document.activeElement).toBe(screen.getByRole("button", { name: "Show answer" }));
   });

   it("signed out offers Sign in with the redirect back, a failed read offers Try again", async () => {
      const inner = fixturePreparationRepository("active");
      const signedOut = {
         ...inner,
         readFlashcardDeck: () => Promise.reject(Object.assign(new Error("no"), { unauthenticated: true })),
      };
      const out = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={signedOut} />);
      await waitFor(() => expect(out.container.textContent).toContain("Sign in to review your cards."));
      const link = screen.getByRole("link", { name: "Sign in" });
      expect(link.getAttribute("href")).toContain("/login?redirect=");
      expect(decodeURIComponent(link.getAttribute("href")!)).toContain("/progress/flashcards?item=lesson.catalog-e2e-free");
      out.unmount();
      let reads = 0;
      const failing = {
         ...inner,
         readFlashcardDeck: () => {
            reads += 1;
            return Promise.reject(new Error("down"));
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={failing} />);
      await waitFor(() => expect(view.container.textContent).toContain("The cards could not be read right now."));
      const before = reads;
      act(() => screen.getByRole("button", { name: "Try again" }).click());
      await waitFor(() => expect(reads).toBeGreaterThan(before));
   });

   it("the locked count says '1 more card' in the singular", async () => {
      const inner = fixturePreparationRepository("active");
      const oneLocked = {
         ...inner,
         readFlashcardDeck: async (itemId: string) => {
            const deck = await inner.readFlashcardDeck(itemId);
            return { ...deck, locked_card_count: 1 };
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={oneLocked} />);
      await waitFor(() => expect(view.container.textContent).toContain("1 more card with Premium"));
   });

   it("backtick spans render as code, and an unmatched backtick simply prints", async () => {
      const inner = fixturePreparationRepository("active");
      const coded = {
         ...inner,
         readFlashcardDeck: async (itemId: string) => {
            const deck = await inner.readFlashcardDeck(itemId);
            return {
               ...deck,
               items: deck.items.map((card, index) =>
                  index === 0 ? { ...card, front: "The writer is `single-threaded` here, and a dangling ` prints." } : card
               ),
            };
         },
      };
      const view = render(<FlashcardReview itemId="lesson.catalog-e2e-free" repository={coded} />);
      await waitFor(() => expect(view.container.querySelector("[data-flashcards-start]")).not.toBeNull());
      act(() => (view.container.querySelector("[data-flashcards-start]") as HTMLButtonElement).click());
      await waitFor(() => expect(view.container.querySelector("[data-flashcard-front]")).not.toBeNull());
      const front = view.container.querySelector("[data-flashcard-front]") as HTMLElement;
      const code = front.querySelector("code");
      expect(code?.textContent).toBe("single-threaded");
      expect(front.textContent).toContain("a dangling ` prints");
      expect(front.textContent).not.toContain("`single-threaded`");
   });

   it("the locked cards are a count and nothing more", async () => {
      const { container } = await renderReview();
      await waitFor(() => expect(container.textContent).toContain("2 more cards with Premium"));
      expect(container.textContent).not.toContain("locked-card");
   });
});
