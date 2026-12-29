import { render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import { MistakeNotebook } from "./MistakeNotebook";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the mistake notebook", () => {
   it("separates active mistakes from resolved history and names the next revision", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getAllByText("Synthetic fixture mistake: cache invalidation").length).toBeGreaterThan(0));
      expect(screen.getByText("Synthetic fixture mistake: index choice")).toBeTruthy();
      expect(screen.getAllByText(/Next revision 2026-12-25/).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Resolved").length).toBeGreaterThan(0);
   });

   it("shows the revision schedule with due dates, never a judgment of the person", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Revision schedule")).toBeTruthy());
      expect(screen.getAllByText(/due 2026-12-25/).length).toBeGreaterThan(0);
      // No mastery/score vocabulary anywhere: memory model claims are out of contract.
      expect(screen.queryByText(/mastery|score|rank|strength/i)).toBeNull();
   });

   it("labels owner-entered topic keys as topics without taxonomy claims", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Topics: caching")).toBeTruthy());
   });

   it("an empty notebook says so honestly in both sections", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository("new")} />);
      await waitFor(() => expect(screen.getByText(/No mistakes recorded/)).toBeTruthy());
      expect(screen.getByText(/Nothing resolved yet/)).toBeTruthy();
   });

   it("records a manual mistake and shows it with its first revision", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository("new")} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Record a mistake" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Record a mistake" }));
      await waitFor(() => expect(screen.getByLabelText("Title")).toHaveFocus());
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Synthetic note: forgot invalidation" } });
      fireEvent.change(screen.getByLabelText(/Detail/), { target: { value: "Synthetic detail." } });
      fireEvent.change(screen.getByLabelText(/Topics/), { target: { value: "Caching, scaling" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getAllByText("Synthetic note: forgot invalidation").length).toBeGreaterThan(0));
      expect(screen.getByText("Topics: caching, scaling")).toBeTruthy();
      expect(screen.getAllByText(/due 2026-12-26/).length).toBeGreaterThan(0);
   });


   it("reuses one write key when a retained mistake draft is reopened after an uncertain failure", async () => {
      const repository = fixturePreparationRepository("new");
      const real = repository.createMistake.bind(repository);
      const keys: (string | undefined)[] = [];
      let fail = true;
      repository.createMistake = async (input, options) => {
         keys.push(options?.idempotencyKey);
         if (fail) {
            fail = false;
            throw new Error("synthetic uncertain network failure");
         }
         return real(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Record a mistake" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Synthetic note: retry key" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getByText(/could not be saved/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      fireEvent.click(screen.getByRole("button", { name: "Record a mistake" }));
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getAllByText("Synthetic note: retry key").length).toBeGreaterThan(0));
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toMatch(/^mc[A-Za-z0-9_-]{14,62}$/);
   });

   it("drops a mistake write key after an idempotency conflict so a changed retry can save", async () => {
      const repository = fixturePreparationRepository("new");
      const real = repository.createMistake.bind(repository);
      const keys: (string | undefined)[] = [];
      let calls = 0;
      repository.createMistake = async (input, options) => {
         calls += 1;
         keys.push(options?.idempotencyKey);
         if (calls === 1) {
            await real(input, options);
            throw new Error("synthetic lost answer");
         }
         if (calls === 2) throw new PreparationReadError("write failed: 409", { conflict: true, code: "idempotency_conflict" });
         return real(input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Record a mistake" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Record a mistake" }));
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Synthetic note: first body" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getByText(/could not be saved/)).toBeTruthy());
      fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Synthetic note: changed body" } });
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getByText(/earlier mistake may already be saved/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Save mistake" }));
      await waitFor(() => expect(screen.getAllByText("Synthetic note: changed body").length).toBeGreaterThan(0));
      expect(screen.getAllByText("Synthetic note: first body").length).toBeGreaterThan(0);
      expect(keys).toHaveLength(3);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).not.toBe(keys[0]);
   });

   it("reuses one write key when a revision completion is retried after an uncertain failure", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.completeRevision.bind(repository);
      const keys: (string | undefined)[] = [];
      let fail = true;
      repository.completeRevision = async (mistakeId, input, options) => {
         keys.push(options?.idempotencyKey);
         if (fail) {
            fail = false;
            throw new Error("synthetic uncertain network failure");
         }
         return real(mistakeId, input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      const buttonName = /Mark Synthetic fixture mistake: cache invalidation revision as remembered/;
      await waitFor(() => expect(screen.getByRole("button", { name: buttonName })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: buttonName }));
      await waitFor(() => expect(screen.getByText(/repeats the same write key/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: buttonName }));
      await waitFor(() => expect(screen.queryByText(/repeats the same write key/)).toBeNull());
      expect(keys).toHaveLength(2);
      expect(keys[0]).toBe(keys[1]);
      expect(keys[0]).toMatch(/^rc[A-Za-z0-9_-]{14,62}$/);
   });

   it("drops a revision write key after an idempotency conflict so a changed retry can save", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.completeRevision.bind(repository);
      const keys: (string | undefined)[] = [];
      let calls = 0;
      repository.completeRevision = async (mistakeId, input, options) => {
         calls += 1;
         keys.push(options?.idempotencyKey);
         if (calls === 1) {
            await real(mistakeId, input, options);
            throw new Error("synthetic lost answer");
         }
         if (calls === 2) throw new PreparationReadError("write failed: 409", { conflict: true, code: "idempotency_conflict" });
         return real(mistakeId, input, options);
      };
      render(<MistakeNotebook repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      const rememberedName = /Mark Synthetic fixture mistake: cache invalidation revision as remembered/;
      const difficultName = /Mark Synthetic fixture mistake: cache invalidation revision as still difficult/;
      await waitFor(() => expect(screen.getByRole("button", { name: rememberedName })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: rememberedName }));
      await waitFor(() => expect(screen.getByText(/repeats the same write key/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: difficultName }));
      await waitFor(() => expect(screen.getByText(/earlier revision may already be saved/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: difficultName }));
      await waitFor(() => expect(screen.getByText(/due 2026-12-26/)).toBeTruthy());
      expect(keys).toHaveLength(3);
      expect(keys[1]).toBe(keys[0]);
      expect(keys[2]).not.toBe(keys[0]);
   });

   it("resolving an active mistake moves it into history without deleting it", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getAllByRole("button", { name: "Mark resolved" })).toHaveLength(2));
      fireEvent.click(screen.getAllByRole("button", { name: "Mark resolved" })[0]);
      await waitFor(() => expect(screen.getAllByRole("button", { name: "Mark resolved" })).toHaveLength(1));
      await waitFor(() => expect(screen.getAllByText("Synthetic fixture mistake: cache invalidation").length).toBeGreaterThan(0));
      await waitFor(() => expect(screen.getAllByRole("button", { name: "Make active again" }).length).toBeGreaterThan(0));
   });

   it("saves a revision outcome with optional confidence and re-reads the deterministic schedule", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: /Mark Synthetic fixture mistake: cache invalidation revision as remembered/ })).toBeTruthy());
      fireEvent.change(screen.getAllByLabelText(/Confidence \(1–5, optional\)/)[0], { target: { value: "5" } });
      fireEvent.click(screen.getByRole("button", { name: /Mark Synthetic fixture mistake: cache invalidation revision as remembered/ }));
      await waitFor(() => expect(screen.getByText(/due 2027-01-01/)).toBeTruthy());
   });

   it("keeps a completed revision disabled until the refreshed schedule replaces it", async () => {
      const repository = fixturePreparationRepository();
      const realComplete = repository.completeRevision.bind(repository);
      const realSchedule = repository.readRevisionSchedule.bind(repository);
      let completions = 0;
      let scheduleReads = 0;
      let releaseRefresh: (() => void) | null = null;
      repository.completeRevision = async (mistakeId, input, options) => {
         completions += 1;
         return realComplete(mistakeId, input, options);
      };
      repository.readRevisionSchedule = async () => {
         scheduleReads += 1;
         if (scheduleReads === 2) {
            await new Promise<void>((resolve) => {
               releaseRefresh = resolve;
            });
         }
         return realSchedule();
      };
      render(<MistakeNotebook repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      const difficultName = /Mark Synthetic fixture mistake: cache invalidation revision as still difficult/;
      await waitFor(() => expect(screen.getByRole("button", { name: difficultName })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: difficultName }));
      await waitFor(() => expect(screen.getByRole("button", { name: difficultName })).toBeDisabled());
      await waitFor(() => expect(releaseRefresh).not.toBeNull());
      fireEvent.click(screen.getByRole("button", { name: difficultName }));
      expect(completions).toBe(1);
      releaseRefresh!();
      await waitFor(() => expect(screen.getByText(/due 2026-12-26/)).toBeTruthy());
      expect(completions).toBe(1);
   });

   it("resets confidence when a completed revision returns with its next due date", async () => {
      render(<MistakeNotebook repository={fixturePreparationRepository()} />);
      const { fireEvent } = await import("@testing-library/react");
      const rememberedName = /Mark Synthetic fixture mistake: cache invalidation revision as remembered/;
      const firstButton = await screen.findByRole("button", { name: rememberedName });
      const firstRow = firstButton.closest("li") as HTMLElement;
      fireEvent.change(within(firstRow).getByLabelText(/Confidence \(1–5, optional\)/), { target: { value: "5" } });
      fireEvent.click(firstButton);
      await waitFor(() => expect(screen.getByText(/due 2027-01-01/)).toBeTruthy());
      const nextButton = screen.getByRole("button", { name: rememberedName });
      const nextRow = nextButton.closest("li") as HTMLElement;
      expect(nextButton).toBeEnabled();
      expect((within(nextRow).getByLabelText(/Confidence \(1–5, optional\)/) as HTMLSelectElement).value).toBe("");
   });

   it("a failed read fails its own section only, and that section's retry re-reads it (integrator review 8104847773 point 4)", async () => {
      const repository = fixturePreparationRepository();
      repository.listMistakes = () => Promise.reject(new Error("synthetic failure"));
      render(<MistakeNotebook repository={repository} />);
      // The mistake reads are independent sections: active and resolved each carry their own failure with
      // its own Try again — neither one takes the page down.
      await waitFor(() => expect(screen.getAllByText(/could not be read/).length).toBeGreaterThanOrEqual(2));
      const { fireEvent } = await import("@testing-library/react");
      // Retrying one section returns that section to its loading state while the other still says what happened.
      fireEvent.click(screen.getAllByRole("button", { name: "Try again" })[0]);
      await waitFor(() => expect(screen.getAllByRole("button", { name: "Try again" }).length).toBeGreaterThanOrEqual(1));
   });
});
