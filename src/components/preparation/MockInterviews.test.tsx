import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true, userId: "tester", authCallback: null as null | ((event: string) => void) }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: session.userId } } : null }, error: null }),
         onAuthStateChange: (callback: (event: string, session: unknown) => void) => {
            session.authCallback = callback as (event: string) => void;
            return { data: { subscription: { unsubscribe: vi.fn() } } };
         },
      },
   }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { MockInterviews } from "./MockInterviews";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

async function repositoryWithMock(rounds: { category: "system_design" | "behavioral" | "low_level_design" | "coding"; duration: number }[] = [{ category: "system_design", duration: 45 }, { category: "behavioral", duration: 15 }], persona: "active" | "new" = "new"): Promise<{ repository: PreparationRepository; id: string }> {
   const repository = fixturePreparationRepository(persona);
   const created = await repository.createMockInterview({
      title: "A rehearsal",
      rounds: rounds.map((round) => ({ category: round.category, mode: "text", duration_minutes: round.duration })),
   });
   return { repository, id: created.id };
}

describe("the Earlier-mocks screen", () => {
   it("lists mixed mocks and legacy singles in one list, newest first, without inventing quality", async () => {
      const { repository } = await repositoryWithMock(undefined, "active");
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      // The legacy fixture singles are still there, as their own rows.
      expect(screen.getAllByRole("button", { pressed: false }).length).toBeGreaterThan(0);
      expect(screen.queryByText(/score|rank|mastery|passed|failed/i)).toBeNull();
   });

   it("selecting a mock in the rail shows its rounds in the pane", async () => {
      const { repository } = await repositoryWithMock();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      fireEvent.click(screen.getByRole("button", { name: /A rehearsal/ }));
      const pane = screen.getByRole("region", { name: /A rehearsal/ });
      await waitFor(() => expect(within(pane).getByText(/System design · 45 min/)).toBeTruthy());
      expect(within(pane).getByText(/Behavioral · 15 min/)).toBeTruthy();
      expect(within(pane).getByText(/60 min planned/)).toBeTruthy();
   });

   it("an open mock offers a continue that never replaces it silently", async () => {
      const { repository, id } = await repositoryWithMock();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getByText(/You have a mock open/)).toBeTruthy());
      const link = screen.getByRole("link", { name: "Continue" });
      expect(link.getAttribute("href")).toBe(`/practice/mocks/${id}`);
   });

   it("an ended mock never disappears and its unstarted rounds read Never started", async () => {
      const { repository, id } = await repositoryWithMock();
      await repository.endMockInterview(id);
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      expect(screen.queryByText(/You have a mock open/)).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: /A rehearsal/ }));
      const pane = screen.getByRole("region", { name: /A rehearsal/ });
      await waitFor(() => expect(within(pane).getAllByText("Never started").length).toBe(2));
      expect(within(pane).getByText(/Ended early/)).toBeTruthy();
   });

   it("deleting asks first, says the practice work is kept, and removes the mock only on confirm", async () => {
      const { repository } = await repositoryWithMock();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      fireEvent.click(screen.getByRole("button", { name: /A rehearsal/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(within(dialog).getByText(/never removes your work|stays — deleting/)).toBeTruthy();
      fireEvent.click(within(dialog).getByRole("button", { name: "Keep it" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0);
      fireEvent.click(screen.getByRole("button", { name: "Delete" }));
      const again = await screen.findByRole("alertdialog");
      fireEvent.click(within(again).getByRole("button", { name: "Delete this mock" }));
      await waitFor(() => expect(screen.queryByText("A rehearsal")).toBeNull());
      // The delete is gone from the seam too, not just hidden on screen.
      expect((await repository.listMockInterviews({})).items.filter((item) => item.kind === "mixed")).toHaveLength(0);
   });

   it("a delete retry re-reads the version when the first read failed, without reopening the dialog", async () => {
      const { repository } = await repositoryWithMock();
      let fail = true;
      const original = repository.readMixedMock.bind(repository);
      repository.readMixedMock = (async (id: string) => {
         if (fail) throw new Error("read_failed");
         return original(id);
      }) as typeof repository.readMixedMock;
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      fireEvent.click(screen.getByRole("button", { name: /A rehearsal/ }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      const dialog = await screen.findByRole("alertdialog");
      // The version read fails behind the dialog: the first delete attempt cannot fire and says so.
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete this mock" }));
      await waitFor(() => expect(within(dialog).getByText(/couldn't be deleted|did not go through|try again/i)).toBeTruthy());
      expect((await repository.listMockInterviews({})).items.filter((item) => item.kind === "mixed")).not.toHaveLength(0);
      // The read heals; pressing Delete again in the same dialog re-reads the version and the delete fires.
      fail = false;
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete this mock" }));
      await waitFor(async () => expect((await repository.listMockInterviews({})).items.filter((item) => item.kind === "mixed")).toHaveLength(0));
   });

   it("a legacy single can be deleted through the same dialog", async () => {
      const repository = fixturePreparationRepository();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getByRole("navigation", { name: "Earlier mocks" })).toBeTruthy());
      const before = (await repository.listMockInterviews({})).items.filter((item) => item.kind === "single").length;
      expect(before).toBeGreaterThan(0);
      const singles = (await repository.listMockInterviews({})).items.filter((item) => item.kind === "single");
      const nav = screen.getByRole("navigation", { name: "Earlier mocks" });
      const buttons = within(nav).getAllByRole("button");
      fireEvent.click(buttons[buttons.length - 1]);
      fireEvent.click(await screen.findByRole("button", { name: "Delete" }));
      const dialog = await screen.findByRole("alertdialog");
      fireEvent.click(within(dialog).getByRole("button", { name: "Delete this mock" }));
      await waitFor(async () => expect((await repository.listMockInterviews({})).items.filter((item) => item.kind === "single").length).toBe(before - 1));
      void singles;
   });

   it("an empty list says so honestly", async () => {
      const repository = fixturePreparationRepository();
      repository.listMockInterviews = async () => ({ items: [], total: 0, options: [] });
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getByText(/No mock interviews yet/)).toBeTruthy());
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.listMockInterviews = () => Promise.reject(new Error("synthetic failure"));
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull());
   });

   it("an account switch in another tab remounts the list so the previous account's mocks never stay on screen", async () => {
      const { repository } = await repositoryWithMock();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      // The switch is a SIGNED_IN event with no sign-out in between; the workspace keys on the identity, so
      // everything the first account rendered unmounts and the list re-reads for the new account.
      let reads = 0;
      const original = repository.listMockInterviews.bind(repository);
      repository.listMockInterviews = (async (...args: Parameters<typeof original>) => {
         reads += 1;
         return original(...args);
      }) as typeof repository.listMockInterviews;
      const before = reads;
      // The new account has no mocks: the re-read returns empty, so anything of the old account still on
      // screen after the settlement is leaked data, not a re-read coincidence.
      repository.listMockInterviews = (async () => {
         reads += 1;
         return { items: [], total: 0 };
      }) as unknown as typeof repository.listMockInterviews;
      act(() => (session.authCallback as unknown as (event: string, sess: unknown) => void)?.("SIGNED_IN", { user: { id: "someone-else" } }));
      await waitFor(() => expect(reads).toBeGreaterThan(before));
      await waitFor(() => expect(screen.queryByText("A rehearsal")).toBeNull());
   });

   it("round states come from the activity vocabulary only", async () => {
      const { repository } = await repositoryWithMock();
      render(<MockInterviews repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("A rehearsal").length).toBeGreaterThan(0));
      const pane = screen.getByRole("region", { name: /A rehearsal/ });
      // The disclaimer sentence is the only place the words even appear: no row labels a round good or bad.
      const rows = Array.from(pane.querySelectorAll("li"));
      for (const row of rows) expect(row.textContent).toMatch(/Not started|In progress|Done|Skipped|Stopped|Never started|Not available/);
      for (const row of rows) expect(row.textContent).not.toMatch(/well|poorly|strong|weak/i);
   });

   it("falls back to the single-mock list when the unified read answers preparation_feature_disabled", async () => {
      const { repository } = await repositoryWithMock();
      repository.listMockInterviews = () => Promise.reject(new PreparationReadError("gated", { code: "preparation_feature_disabled", status: 403 }));
      render(<MockInterviews repository={repository} />);
      await screen.findByText(/Timed practice you configure yourself/);
      expect(screen.queryByText(/Timed practice rounds you put together yourself/)).toBeNull();
      expect(screen.queryByRole("link", { name: /set up/i })).toBeNull();
      expect(document.querySelector('a[href="/practice/mocks/new"]')).toBeNull();
   });

   it("falls back to the single-mock list when the unified read answers 404", async () => {
      const { repository } = await repositoryWithMock();
      repository.listMockInterviews = () => Promise.reject(new PreparationReadError("absent", { status: 404 }));
      render(<MockInterviews repository={repository} />);
      await screen.findByText(/Timed practice you configure yourself/);
      expect(screen.queryByText(/Timed practice rounds you put together yourself/)).toBeNull();
   });

   it("keeps the failed state for any other failure of the unified read", async () => {
      const { repository } = await repositoryWithMock();
      repository.listMockInterviews = () => Promise.reject(new PreparationReadError("server", { status: 500 }));
      render(<MockInterviews repository={repository} />);
      await screen.findByText(/could not be read right now/);
      expect(screen.queryByText(/Timed practice you configure yourself/)).toBeNull();
   });
});
