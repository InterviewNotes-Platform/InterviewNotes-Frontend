import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" }, access_token: "tok" } : null }, error: null }),
         onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
      },
   }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
import type { PreparationRepository } from "@/lib/preparation/repository";
import { JournalScreen } from "./JournalScreen";

function renderScreen(repository?: PreparationRepository) {
   return render(<JournalScreen repository={repository ?? fixturePreparationRepository()} />);
}

describe("the interview journal screen", () => {
   it("shows the strip with the next conversation and what is still unwritten", async () => {
      renderScreen();
      expect(await screen.findByText((content) => content.includes("A conversation that is coming up"), { selector: "p" })).toBeInTheDocument();
      expect(screen.getByText(/Not written yet:/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Write it" })).toBeInTheDocument();
   });

   it("lists interviews and conversations in their sections with learner-entered outcome words", async () => {
      renderScreen();
      expect(await screen.findByRole("heading", { name: "Conversations coming up" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "Interviews" })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /System design, sample company/ })).toBeInTheDocument();
      expect(screen.getByText(/You noted: Waiting/)).toBeInTheDocument();
   });

   it("opens an entry and saves typing as it is typed", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      expect(reflection).toHaveValue("Synthetic reflection text.");
      fireEvent.change(reflection, { target: { value: "Synthetic reflection text. More words." } });
      expect(await screen.findByText("Saved", {}, { timeout: 4000 })).toBeInTheDocument();
   });

   it("searches browser-side across the item's own words", async () => {
      renderScreen();
      const find = await screen.findByLabelText("Find in your journal");
      fireEvent.change(find, { target: { value: "question one" } });
      await waitFor(() => {
         expect(screen.getByRole("button", { name: /System design, sample company/ })).toBeInTheDocument();
      });
      fireEvent.change(find, { target: { value: "nonexistentword" } });
      expect(await screen.findByText("Nothing matches.")).toBeInTheDocument();
   });

   it("creates an entry through the round picker and opens it", async () => {
      renderScreen();
      const buttons = await screen.findAllByRole("button", { name: "+ New entry" });
      fireEvent.click(buttons[0]);
      fireEvent.change(await screen.findByLabelText("What do you call it"), { target: { value: "Behavioral round" } });
      fireEvent.click(screen.getByRole("button", { name: "Start writing" }));
      expect(await screen.findByLabelText("What happened", {}, { timeout: 4000 })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Behavioral round/ })).toBeInTheDocument();
   });

   it("creates a plan requiring a goal", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: "+ New conversation" }));
      fireEvent.change(await screen.findByLabelText("What do you call it"), { target: { value: "Salary talk" } });
      expect(screen.getByRole("button", { name: "Start writing" })).toBeDisabled();
      fireEvent.change(screen.getByLabelText("What you want from it"), { target: { value: "A number in writing." } });
      fireEvent.click(screen.getByRole("button", { name: "Start writing" }));
      expect(await screen.findByLabelText("My main points", {}, { timeout: 4000 })).toBeInTheDocument();
   });

   it("delete asks once and says there is no undo", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      expect(screen.getByText(/There is no undo/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Keep it" }));
      expect(screen.queryByText(/There is no undo/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
      await waitFor(() => {
         expect(screen.queryByRole("button", { name: /System design, sample company/ })).toBeNull();
      });
   });

   it("the questions part carries the plain privacy note", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      expect(await screen.findByText(/Some companies ask you not to share their questions/)).toBeInTheDocument();
      expect(screen.getByText(/This stays private/)).toBeInTheDocument();
   });

   it("Write it opens the plan with focus in the first unwritten core part, and again after going back", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: "Write it" }));
      expect(await screen.findByLabelText("How I start", {}, { timeout: 4000 })).toHaveFocus();
      /* Back to the list, then Write it again: the same opening must happen again. */
      fireEvent.click(screen.getByRole("button", { name: "← All entries" }));
      fireEvent.click(screen.getByRole("button", { name: "Write it" }));
      expect(await screen.findByLabelText("How I start", {}, { timeout: 4000 })).toHaveFocus();
   });

   it("Add to my points copies the lesson words into the main points", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /A conversation that is coming up/ }));
      const add = await screen.findByRole("button", { name: /Add to my main points: Synthetic lesson/ });
      fireEvent.click(add);
      const points = screen.getByLabelText("My main points");
      expect(points).toHaveValue("Synthetic key points.\nSynthetic lesson.");
   });

   it("Copy as text copies the composed words", async () => {
      const written: string[] = [];
      Object.defineProperty(navigator, "clipboard", {
         value: { writeText: (text: string) => (written.push(text), Promise.resolve()) },
         configurable: true,
      });
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Copy as text" }));
      await waitFor(() => expect(written.length).toBe(1));
      expect(written[0]).toContain("System design, sample company");
      expect(written[0]).toContain("What happened");
      expect(written[0]).toContain("Synthetic reflection text.");
   });

   it("the journal-full notice is absent below the real count", async () => {
      renderScreen();
      expect(await screen.findByRole("button", { name: /System design/ })).toBeInTheDocument();
      expect(screen.queryByText(/journal is full/)).toBeNull();
   });

   it("read it through shows the plan in reading order", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /A conversation that is coming up/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Read it through" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Synthetic goal for the conversation.")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Back to writing" }));
      expect(screen.queryByRole("dialog")).toBeNull();
   });

   it("restores a saved draft whose base version matches the entry", async () => {
      const repository = fixturePreparationRepository();
      const entries = await repository.listJournalEntries();
      const entry = entries.items[0];
      await repository.putDraft(`interview-journal:${entry.id}`, {
         schema_version: "in.prep-journal-draft/1",
         payload: { base_version: entry.version, fields: { reflection: "Words rescued from a crash." } },
         version: 0,
      });
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      expect(await screen.findByLabelText("What happened")).toHaveValue("Words rescued from a crash.");
   });

   it("the journal-full notice appears at the real count of 200", async () => {
      const base = fixturePreparationRepository();
      const repository: PreparationRepository = {
         ...base,
         listJournalEntries: async (options) => {
            const page = await base.listJournalEntries(options);
            return { ...page, total: 200 };
         },
      };
      renderScreen(repository);
      expect(await screen.findByText(/Your journal is full — 200 entries/)).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "+ New entry" })).toBeNull();
   });

   it("a failed save says so honestly and the words stay", async () => {
      const base = fixturePreparationRepository();
      let fail = true;
      const repository: PreparationRepository = {
         ...base,
         patchJournalEntry: async (id, patch) => {
            if (fail) throw new Error("offline");
            return base.patchJournalEntry(id, patch);
         },
      };
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      fireEvent.change(reflection, { target: { value: "Typed while offline." } });
      expect(await screen.findByText(/Could not save/, {}, { timeout: 4000 })).toBeInTheDocument();
      expect(reflection).toHaveValue("Typed while offline.");
      fail = false;
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByText("Saved", {}, { timeout: 4000 })).toBeInTheDocument();
   });

   it("the new-entry picker restores words backed up before a cancel", async () => {
      const repository = fixturePreparationRepository("new");
      renderScreen(repository);
      fireEvent.click((await screen.findAllByRole("button", { name: "+ New entry" }))[0]);
      fireEvent.change(await screen.findByLabelText("What do you call it"), { target: { value: "Half-typed title" } });
      await waitFor(async () => {
         const draft = await repository.readDraft("interview-journal:new").catch(() => null);
         expect(draft).not.toBeNull();
      }, { timeout: 4000 });
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      fireEvent.click((await screen.findAllByRole("button", { name: "+ New entry" }))[0]);
      expect(await screen.findByLabelText("What do you call it")).toHaveValue("Half-typed title");
   });

   it("the new-plan picker restores words backed up before a cancel", async () => {
      const repository = fixturePreparationRepository("new");
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: "+ New conversation" }));
      fireEvent.change(await screen.findByLabelText("What do you call it"), { target: { value: "Half-typed plan" } });
      fireEvent.change(screen.getByLabelText("What you want from it"), { target: { value: "Half-typed goal" } });
      await waitFor(async () => {
         const draft = await repository.readDraft("conversation-plan:new").catch(() => null);
         expect(draft).not.toBeNull();
      }, { timeout: 4000 });
      fireEvent.click(screen.getByRole("button", { name: "Not now" }));
      fireEvent.click(await screen.findByRole("button", { name: "+ New conversation" }));
      expect(await screen.findByLabelText("What do you call it")).toHaveValue("Half-typed plan");
      expect(screen.getByLabelText("What you want from it")).toHaveValue("Half-typed goal");
   });

   it("changing the round in details keeps the user's choice while the save is in flight", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Change" }));
      const round = screen.getByLabelText("Round");
      fireEvent.change(round, { target: { value: "behavioral" } });
      /* Before any save can land, the choice is already the user's — never snapped back. */
      expect(round).toHaveValue("behavioral");
      await waitFor(() => expect(screen.getByText("Saved")).toBeInTheDocument(), { timeout: 4000 });
      expect(round).toHaveValue("behavioral");
   });

   it("the reading view shows words typed since the last save", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /A conversation that is coming up/ }));
      const opening = await screen.findByLabelText("How I start", {}, { timeout: 4000 });
      fireEvent.change(opening, { target: { value: "Just typed, not yet saved." } });
      fireEvent.click(screen.getByRole("button", { name: "Read it through" }));
      const dialog = await screen.findByRole("dialog");
      expect(within(dialog).getByText("Just typed, not yet saved.")).toBeInTheDocument();
   });

   it("words typed during a save are saved next without another keystroke", async () => {
      const base = fixturePreparationRepository();
      let release: (() => void) | null = null;
      const repository: PreparationRepository = {
         ...base,
         patchJournalEntry: async (id, patch) => {
            if (release) {
               const wait = release;
               release = null;
               await new Promise<void>((resolve) => {
                  const check = () => (wait === release ? resolve() : setTimeout(check, 20));
                  setTimeout(resolve, 600);
                  check();
               });
            }
            return base.patchJournalEntry(id, patch);
         },
      };
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      fireEvent.change(reflection, { target: { value: "First words." } });
      /* The first save is in flight when the second edit lands. */
      await waitFor(() => expect(screen.queryByText("Saving…")).not.toBeNull(), { timeout: 3000 });
      fireEvent.change(reflection, { target: { value: "First words. Second words." } });
      expect(await screen.findByText("Saved", {}, { timeout: 6000 })).toBeInTheDocument();
      const entries = await base.listJournalEntries();
      expect(entries.items[0].reflection).toBe("First words. Second words.");
   });

   it("a delete with words still pending never writes them afterwards", async () => {
      const base = fixturePreparationRepository();
      const entries = await base.listJournalEntries();
      const deletedId = entries.items[0].id;
      renderScreen(base);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      fireEvent.change(reflection, { target: { value: "Typed just before deleting." } });
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
      await waitFor(() => {
         expect(screen.queryByRole("button", { name: /System design, sample company/ })).toBeNull();
      });
      /* Past the debounce and more: the deleted row's own draft key must stay empty. */
      await new Promise((r) => setTimeout(r, 1500));
      const draft = await base.readDraft(`interview-journal:${deletedId}`).catch(() => null);
      expect(draft).toBeNull();
   });

   it("a failed delete restores the pending words and they save again", async () => {
      const base = fixturePreparationRepository();
      const entries = await base.listJournalEntries();
      const entry = entries.items[0];
      let failOnce = true;
      const repository: PreparationRepository = {
         ...base,
         deleteJournalEntry: async (id, version) => {
            if (failOnce) {
               failOnce = false;
               throw new PreparationReadError("synthetic failure", { status: 500 });
            }
            return base.deleteJournalEntry(id, version);
         },
      };
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      fireEvent.change(reflection, { target: { value: "Words that must survive the failed delete." } });
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      fireEvent.click(screen.getByRole("button", { name: "Delete it" }));
      /* The delete fails, the words come back, and the autosave writes them. */
      expect(await screen.findByText("Saved", {}, { timeout: 5000 })).toBeInTheDocument();
      const after = await base.readJournalEntry(entry.id);
      expect(after.reflection).toBe("Words that must survive the failed delete.");
   });

   it("leaving with unconfirmed words settles them onto the server first", async () => {
      const base = fixturePreparationRepository();
      const entries = await base.listJournalEntries();
      const entry = entries.items[0];
      renderScreen(base);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      const reflection = await screen.findByLabelText("What happened");
      fireEvent.change(reflection, { target: { value: "Settled through the leave guard." } });
      /* The debounce has not fired; the settlement writes before any exit may proceed. */
      const { mayLeave } = await import("@/lib/leave-guard");
      expect(await mayLeave()).toBe(true);
      const after = await base.readJournalEntry(entry.id);
      expect(after.reflection).toBe("Settled through the leave guard.");
   });

   it("a restored draft saves without needing another keystroke", async () => {
      const repository = fixturePreparationRepository();
      const entries = await repository.listJournalEntries();
      const entry = entries.items[0];
      await repository.putDraft(`interview-journal:${entry.id}`, {
         schema_version: "in.prep-journal-draft/1",
         payload: { base_version: entry.version, fields: { reflection: "Recovered words that must save." } },
         version: 0,
      });
      renderScreen(repository);
      fireEvent.click(await screen.findByRole("button", { name: /System design, sample company/ }));
      expect(await screen.findByText("Saved", {}, { timeout: 5000 })).toBeInTheDocument();
      const after = await repository.readJournalEntry(entry.id);
      expect(after.reflection).toBe("Recovered words that must save.");
   });

   it("Add to my points appends to words typed since the last save", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: /A conversation that is coming up/ }));
      const points = await screen.findByLabelText("My main points", {}, { timeout: 4000 });
      fireEvent.change(points, { target: { value: "Just typed line." } });
      fireEvent.click(await screen.findByRole("button", { name: /Add to my main points: Synthetic lesson/ }));
      expect(points).toHaveValue("Just typed line.\nSynthetic lesson.");
   });

   it("Write it refocuses the first unwritten part even after focus moved elsewhere", async () => {
      renderScreen();
      fireEvent.click(await screen.findByRole("button", { name: "Write it" }));
      const opening = await screen.findByLabelText("How I start", {}, { timeout: 4000 });
      expect(opening).toHaveFocus();
      /* Focus moves into the writing, the learner goes back, then Write it again. */
      fireEvent.change(opening, { target: { value: "A sentence now written." } });
      fireEvent.click(screen.getByRole("button", { name: "← All entries" }));
      fireEvent.click(screen.getByRole("button", { name: "Write it" }));
      await waitFor(() => {
         const active = document.activeElement;
         expect(active instanceof HTMLTextAreaElement || active instanceof HTMLInputElement).toBe(true);
      }, { timeout: 4000 });
   });

   it("the new-entry picker restores the round with the title", async () => {
      const repository = fixturePreparationRepository("new");
      await repository.putDraft("interview-journal:new", {
         schema_version: "in.prep-journal-draft/1",
         payload: { base_version: 0, fields: { title: "Recovered title", stage: "behavioral" } },
         version: 0,
      });
      renderScreen(repository);
      fireEvent.click((await screen.findAllByRole("button", { name: "+ New entry" }))[0]);
      expect(await screen.findByLabelText("What do you call it")).toHaveValue("Recovered title");
      await waitFor(() => expect(screen.getByLabelText("Round")).toHaveValue("behavioral"));
   });
});

