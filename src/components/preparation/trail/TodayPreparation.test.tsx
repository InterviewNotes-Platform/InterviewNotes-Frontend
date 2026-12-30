import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { fixturePreparationRepository, FIXTURE_GOALS } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { MistakePatchInput, PreparationGoalPatch, RevisionCompletionInput } from "@/lib/preparation/types";
import { topicPresentation } from "./presentation";
import { TodayPreparation } from "./TodayPreparation";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the Today trail", () => {
   it("shows the goal as ordered stones and week icons without streak or score language", async () => {
      render(<TodayPreparation repository={fixturePreparationRepository()} />);
      expect(await screen.findByRole("heading", { name: "1 of 2 today" })).toBeInTheDocument();
      expect(screen.getByRole("img", { name: "1 of 2 today" })).toBeInTheDocument();
      expect(screen.getByText("5 of 9 this week")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Change goal" }));
      expect(screen.getByText("What counts")).toBeInTheDocument();
      expect(screen.queryByText(/overdue/i)).toBeNull();
      expect(screen.queryByText(/your score/i)).toBeNull();
   });

   it("saves a first goal with the browser timezone in the same profile patch", async () => {
      const repository = fixturePreparationRepository("new");
      const real = repository.updateProfile.bind(repository);
      const patches: PreparationGoalPatch[] = [];
      repository.updateProfile = async (patch) => {
         patches.push(patch);
         return real(patch);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Set a goal" }));
      fireEvent.click(screen.getByRole("button", { name: "More, each week" }));
      fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect(patches[0]).toMatchObject({ daily_goal_items: 2, weekly_goal_items: 1, version: 0 });
      expect(typeof patches[0].timezone).toBe("string");
      expect(patches[0].timezone).toBeTruthy();
      await waitFor(() => expect(screen.queryByRole("heading", { name: "Your goal" })).toBeNull(), { timeout: 1500 });
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goal" })).toHaveFocus());
   });

   it("returns focus to the goal trigger when the editor is cancelled", async () => {
      render(<TodayPreparation repository={fixturePreparationRepository()} />);
      const trigger = await screen.findByRole("button", { name: "Change goal" });
      fireEvent.click(trigger);
      expect(await screen.findByRole("heading", { name: "Your goal" })).toHaveFocus();
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goal" })).toHaveFocus());
   });

   it("moves focus to the revision section after an answer refreshes the schedule", async () => {
      render(<TodayPreparation repository={fixturePreparationRepository()} />);
      fireEvent.click(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      fireEvent.click(screen.getByRole("button", { name: /Got it/ }));
      fireEvent.click(screen.getByRole("button", { name: /^Very/ }));
      await waitFor(() => expect(screen.getByRole("heading", { name: "Come back to" })).toHaveFocus());
      expect(screen.queryByRole("button", { name: /Got it/ })).toBeNull();
   });

   it("closes the goal editor and an open revision stop with Escape", async () => {
      render(<TodayPreparation repository={fixturePreparationRepository()} />);
      fireEvent.click(await screen.findByRole("button", { name: "Change goal" }));
      const heading = await screen.findByRole("heading", { name: "Your goal" });
      fireEvent.keyDown(heading, { key: "Escape" });
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goal" })).toHaveFocus());
      const stop = screen.getByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      expect(stop).toHaveAttribute("aria-expanded", "true");
      stop.focus();
      fireEvent.keyDown(stop, { key: "Escape" });
      expect(stop).toHaveAttribute("aria-expanded", "false");
      expect(stop).toHaveFocus();
      fireEvent.click(stop);
      const linked = screen.getByRole("link", { name: "Open the linked page" });
      linked.focus();
      fireEvent.keyDown(linked, { key: "Escape" });
      expect(stop).toHaveAttribute("aria-expanded", "false");
      expect(stop).toHaveFocus();
   });

   it("retries the current goal form values with the reloaded version after a conflict", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.updateProfile.bind(repository);
      const patches: PreparationGoalPatch[] = [];
      let conflict = true;
      repository.updateProfile = async (patch) => {
         patches.push(patch);
         if (conflict) {
            conflict = false;
            throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
         }
         return real(patch);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Change goal" }));
      fireEvent.click(screen.getByRole("button", { name: "More, each day" }));
      fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
      expect(await screen.findByText(/Changed on another device/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Load latest and save mine" }));
      await waitFor(() => expect(patches).toHaveLength(2));
      expect(patches[0].daily_goal_items).toBe(3);
      expect(patches[1]).toMatchObject({ daily_goal_items: 3, weekly_goal_items: 9, version: 4 });
   });

   it("does not replace a stored timezone on a later goal-only save", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.updateProfile.bind(repository);
      const patches: PreparationGoalPatch[] = [];
      repository.updateProfile = async (patch) => {
         patches.push(patch);
         return real(patch);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: "Change goal" }));
      fireEvent.click(screen.getByRole("button", { name: "Save goal" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect("timezone" in patches[0]).toBe(false);
   });

   it("opens a due mistake and sends Got it with the chosen confidence level", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.completeRevision.bind(repository);
      const writes: RevisionCompletionInput[] = [];
      repository.completeRevision = async (mistakeId, input, options) => {
         writes.push(input);
         return real(mistakeId, input, options);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      fireEvent.click(screen.getByRole("button", { name: /Got it/ }));
      fireEvent.click(screen.getByRole("button", { name: /^Very/ }));
      await waitFor(() => expect(writes).toEqual([{ outcome: "successful", confidence: 5 }]));
      await waitFor(() => expect(screen.queryByRole("button", { name: /^Very/ })).toBeNull());
   });

   it("sends Not yet without confidence and reuses one write key on an uncertain retry", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.completeRevision.bind(repository);
      const keys: (string | undefined)[] = [];
      const bodies: RevisionCompletionInput[] = [];
      let fail = true;
      repository.completeRevision = async (mistakeId, input, options) => {
         keys.push(options?.idempotencyKey);
         bodies.push(input);
         if (fail) {
            fail = false;
            throw new Error("synthetic uncertain network failure");
         }
         return real(mistakeId, input, options);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      expect(await screen.findByText(/Nothing is lost/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(keys).toHaveLength(2));
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toMatch(/^rc[A-Za-z0-9_-]{14,62}$/);
      expect(bodies).toEqual([{ outcome: "unsuccessful" }, { outcome: "unsuccessful" }]);
   });


   it("uses the neutral topic presentation for constructor and other inherited object keys", () => {
      expect(topicPresentation("constructor").label).toBe("Note");
      expect(topicPresentation("toString").label).toBe("Note");
      expect(topicPresentation("requirements").label).toBe("Requirements");
   });

   it("keeps an answer conflict visible instead of closing the stop", async () => {
      const repository = fixturePreparationRepository();
      repository.completeRevision = async () => {
         throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
      };
      render(<TodayPreparation repository={repository} />);
      const stop = await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      expect(await screen.findByText(/check it before trying once more/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toHaveAttribute("aria-expanded", "true");
      expect(screen.getByRole("heading", { name: "Come back to" })).not.toHaveFocus();
   });

   it("keeps a conflict notice when the re-read drops the answered item", async () => {
      const repository = fixturePreparationRepository();
      const first = await repository.readRevisionSchedule();
      let conflicted = false;
      repository.completeRevision = async () => {
         conflicted = true;
         throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
      };
      repository.readRevisionSchedule = async () => {
         if (!conflicted) return first;
         const items = first.items.filter((entry) => !entry.title.includes("cache invalidation"));
         return { items, total: items.length };
      };
      render(<TodayPreparation repository={repository} />);
      const stop = await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      expect(await screen.findByText(/Your answer was not saved/)).toBeInTheDocument();
      await waitFor(() => expect(screen.queryByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toBeNull());
      expect(screen.getByText(/Your answer was not saved/)).toBeInTheDocument();
      expect(screen.getByText(/The schedule has been read again/)).toBeInTheDocument();
   });

   it("keeps a put-away conflict visible instead of closing the stop", async () => {
      const repository = fixturePreparationRepository();
      repository.patchMistake = async () => {
         throw new PreparationReadError("version_conflict", { conflict: true, code: "version_conflict" });
      };
      render(<TodayPreparation repository={repository} />);
      const stop = await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      fireEvent.click(screen.getByRole("button", { name: "Put away" }));
      expect(await screen.findByText(/check it before putting it away/)).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toHaveAttribute("aria-expanded", "true");
   });

   it("keeps the successful-save confirmation after the stop closes", async () => {
      render(<TodayPreparation repository={fixturePreparationRepository()} />);
      const stop = await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      await waitFor(() => {
         const confirmations = screen.getAllByText(/^Saved — back /);
         expect(confirmations.some((element) => !element.closest("[hidden]"))).toBe(true);
      });
      expect(screen.getByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(screen.getByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      expect(screen.getByRole("button", { name: /Not yet/ })).toHaveAttribute("aria-disabled", "false");
   });

   it("keeps one uncertain revision write busy across collapse and reopen", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.completeRevision.bind(repository);
      let calls = 0;
      let release!: () => void;
      const gate = new Promise<void>((resolve) => {
         release = resolve;
      });
      repository.completeRevision = async (mistakeId, input, options) => {
         calls += 1;
         await gate;
         return real(mistakeId, input, options);
      };
      render(<TodayPreparation repository={repository} />);
      const stop = await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ });
      fireEvent.click(stop);
      fireEvent.click(screen.getByRole("button", { name: /Not yet/ }));
      fireEvent.click(stop);
      expect(stop).toHaveAttribute("aria-expanded", "false");
      fireEvent.click(stop);
      const answer = screen.getByRole("button", { name: /Not yet/ });
      expect(answer).toHaveAttribute("aria-disabled", "true");
      fireEvent.click(answer);
      expect(calls).toBe(1);
      release();
      await waitFor(() => {
         const confirmations = screen.getAllByText(/^Saved — back /);
         expect(confirmations.some((element) => !element.closest("[hidden]"))).toBe(true);
      });
   });

   it("falls back to complete counts when the ordered event sequence is truncated", async () => {
      const repository = fixturePreparationRepository();
      repository.readGoalProgress = async () => ({
         ...FIXTURE_GOALS,
         day: { ...FIXTURE_GOALS.day, completion_events: FIXTURE_GOALS.day.completion_events.slice(0, 1), completion_events_total: 501, completion_events_truncated: true, completed_items: 501 },
      });
      render(<TodayPreparation repository={repository} />);
      expect(await screen.findByText(/The ordered row is too long to show as stones/)).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: "501 of 2 today" })).toBeInTheDocument();
   });

   it("edits a mistake in place from the Today trail", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return real(mistakeId, patch);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      fireEvent.click(screen.getByRole("button", { name: "Edit" }));
      fireEvent.change(screen.getByLabelText(/What went wrong/), { target: { value: "Synthetic today edit" } });
      fireEvent.click(screen.getByRole("button", { name: "Save" }));
      await waitFor(() => expect(patches).toHaveLength(1));
      expect(patches[0]).toMatchObject({ title: "Synthetic today edit", version: 3 });
      expect(patches[0]).not.toHaveProperty("detail");
      expect(patches[0]).not.toHaveProperty("topic_keys");
      await waitFor(() => expect(screen.queryByLabelText(/What went wrong/)).toBeNull(), { timeout: 1500 });
      expect(screen.getByRole("button", { name: "Edit" })).toBeInTheDocument();
   });

   it("puts an active mistake away with the row version and removes it from the schedule", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.patchMistake.bind(repository);
      const patches: MistakePatchInput[] = [];
      repository.patchMistake = async (mistakeId, patch) => {
         patches.push(patch);
         return real(mistakeId, patch);
      };
      render(<TodayPreparation repository={repository} />);
      fireEvent.click(await screen.findByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ }));
      fireEvent.click(screen.getByRole("button", { name: "Put away" }));
      await waitFor(() => expect(patches).toEqual([{ status: "resolved", version: 3 }]));
      await waitFor(() => expect(screen.queryByRole("button", { name: /Synthetic fixture mistake: cache invalidation/ })).toBeNull());
      expect(screen.getByText("Put away.")).toBeInTheDocument();
   });

   it("keeps the All mistakes link available when nothing is due", async () => {
      const repository = fixturePreparationRepository();
      repository.readRevisionSchedule = async () => ({ items: [], total: 0 });
      render(<TodayPreparation repository={repository} />);
      expect(await screen.findByText("Nothing for today")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "All mistakes" })).toHaveAttribute("href", "/progress/mistakes");
   });
});
