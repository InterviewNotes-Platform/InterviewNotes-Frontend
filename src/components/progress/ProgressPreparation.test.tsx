import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ signedIn: true }));
// The catalog titles' seam: which rows the public search index carries, per test.
const indexRows = vi.hoisted(() => ({ items: [] as { content_id: string; title: string }[] }));
vi.mock("@/lib/search/indexClient", () => ({
   loadSearchIndex: async () => ({ items: indexRows.items, tracks: [] }),
   forgetSearchIndex: () => {},
}));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PlanAction, PlanEntryOut } from "@/lib/preparation/types";
import { ProgressPreparation } from "./ProgressPreparation";

describe("the merged progress home (design ruling 8104874391)", () => {
   it("renders the sections in order: today's goals and plan, progress as evidence, next Problems, recently viewed", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Items completed today")).toBeTruthy());
      expect(screen.getByText("Today's plan")).toBeTruthy();
      expect(screen.getByText("Progress, as evidence")).toBeTruthy();
      expect(screen.getByText("Next Problems")).toBeTruthy();
      expect(screen.getByText("Recently viewed")).toBeTruthy();
   });

   it("links to the mistake notebook at its progress address", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByRole("link", { name: "Mistake notebook" }).getAttribute("href")).toBe("/progress/mistakes"));
   });

   it("marks the first planned entry as the next activity and gives only weak evidence rows the existing actions", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Next activity · 10 min")).toBeTruthy());
      expect(screen.getAllByText(/Next activity ·/)).toHaveLength(1);
      expect(screen.getByRole("link", { name: "Synthetic fixture mistake: cache invalidation" }).getAttribute("href")).toBe("/progress/mistakes");
      expect(screen.getByRole("link", { name: "Skills over time" }).getAttribute("href")).toBe("/progress/skills");
      expect(screen.getByRole("link", { name: "See next Problems for architecture" }).getAttribute("href")).toBe("/progress#progress-next-heading");
      expect(screen.getByRole("link", { name: "Open mistake notebook for caching" }).getAttribute("href")).toBe("/progress/mistakes");
      expect(screen.queryByRole("link", { name: "See next Problems for problem framing" })).toBeNull();
   });

   it("keeps the Skills over time link reachable when there are no evaluation-skill rows yet", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository("new")} />);
      const link = await screen.findByRole("link", { name: "Skills over time" });
      expect(link.getAttribute("href")).toBe("/progress/skills");
      expect(screen.queryByRole("link", { name: /See next Problems for / })).toBeNull();
   });

   it("moves keyboard focus to the Next Problems heading after following a weak-skill action", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      const action = await screen.findByRole("link", { name: "See next Problems for architecture" });
      fireEvent.click(action);
      await waitFor(() => expect(document.activeElement?.id).toBe("progress-next-heading"));
   });

   it("does not move focus in the original tab for a modified click that opens a new tab", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      const action = await screen.findByRole("link", { name: "See next Problems for architecture" });
      fireEvent.click(action, { ctrlKey: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.activeElement?.id).not.toBe("progress-next-heading");
   });

   it("opens preparation-only planned actions at their existing owning surfaces without inventing unavailable controls", async () => {
      const repository = fixturePreparationRepository();
      const entry = (action: PlanAction, title: string): PlanEntryOut => ({ action, resource: null, title, planned_minutes: 5, continues: false, reasons: [] });
      const plan = await repository.readPlan();
      repository.readPlan = async () => ({
         ...plan,
         days_out: [
            {
               ...plan.days_out[0],
               entries: [
                  entry("revise_mistake", "Revise action"),
                  entry("practice_problem", "Practice action"),
                  entry("complete_catalog_item", "Catalog action"),
                  entry("external_coding", "External action"),
                  entry("mock_session", "Mock action"),
                  entry("review_note", "Review-note action"),
                  entry("confidence_check", "Confidence action"),
               ],
            },
         ],
      });
      render(<ProgressPreparation repository={repository} />);
      await waitFor(() => expect(screen.getByRole("link", { name: "Revise action" }).getAttribute("href")).toBe("/progress/mistakes"));
      expect(screen.getByRole("link", { name: "Practice action" }).getAttribute("href")).toBe("/practice");
      expect(screen.getByRole("link", { name: "Catalog action" }).getAttribute("href")).toBe("/tracks");
      expect(screen.getByRole("link", { name: "External action" }).getAttribute("href")).toBe("/practice/coding");
      expect(screen.getByRole("link", { name: "Mock action" }).getAttribute("href")).toBe("/practice/mocks");
      expect(screen.queryByRole("link", { name: "Review-note action" })).toBeNull();
      expect(screen.queryByRole("link", { name: "Confidence action" })).toBeNull();
   });

   it("one failed read never takes the rest of the page down: the section that failed says so, the rest render (integrator review 8104847773 point 4)", async () => {
      const repository = fixturePreparationRepository();
      repository.readPlan = () => Promise.reject(new Error("synthetic failure"));
      render(<ProgressPreparation repository={repository} />);
      // The plan section carries its own failure…
      await waitFor(() => expect(screen.getByText(/Today's plan could not be read right now/)).toBeTruthy());
      // …while the sections that loaded stay.
      expect(screen.getByText("Items completed today")).toBeTruthy();
      expect(screen.getByText("Progress, as evidence")).toBeTruthy();
   });

   it("never says '1 practice attempts': counts agree in number", async () => {
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Progress, as evidence")).toBeTruthy());
      expect(screen.queryByText(/1 practice attempts|1 observations|1 items completed/)).toBeNull();
   });

   it("signed out, nothing renders under the card — the card is the only sign-in — and no read fires (design review 8120812022/4)", async () => {
      session.signedIn = false;
      try {
         const repository = fixturePreparationRepository();
         let reads = 0;
         repository.readGoalProgress = async () => {
            reads += 1;
            throw new Error("must not be called");
         };
         const { container } = render(<ProgressPreparation repository={repository} />);
         await waitFor(() => expect(screen.queryByText(/Checking your sign-in/)).toBeNull());
         expect(container).toBeEmptyDOMElement();
         await new Promise((resolve) => setTimeout(resolve, 50));
         expect(reads).toBe(0);
      } finally {
         session.signedIn = true;
      }
   });

   it("a read that fails unauthenticated (the server answered 401) shows the sign-in state, not a retry (integrator review 8104847773 point 3)", async () => {
      const repository = fixturePreparationRepository();
      repository.readGoalProgress = () => Promise.reject(new PreparationReadError("read failed: 401", { unauthenticated: true }));
      render(<ProgressPreparation repository={repository} />);
      await waitFor(() => expect(screen.getAllByText("Sign in to see yours.").length).toBeGreaterThan(0));
      expect(screen.queryByText(/Your goals could not be read/)).toBeNull();
   });

   it("the recently viewed second line is the item type from the id prefix — Problem, Lesson, Knowledge — and no line for anything else (design check 8106558494)", async () => {
      const { recentKindLabel } = await import("./ProgressPreparation");
      expect(recentKindLabel("problem.design-a-feed")).toBe("Problem");
      expect(recentKindLabel("lesson.intro-to-caching")).toBe("Lesson");
      expect(recentKindLabel("knowledge.backpressure")).toBe("Knowledge");
      expect(recentKindLabel("mistake.123")).toBeNull();
      expect(recentKindLabel("note.abc")).toBeNull();
      // The rows render the word, never the raw wire kind.
      render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Recently viewed")).toBeTruthy());
      expect(screen.queryByText(/catalog item/)).toBeNull();
   });

   it("a recently viewed row without a display label carries the catalog title, never the id's readable tail", async () => {
      // The fixture's lesson row carries no display_label of its own — exactly the production shape for
      // Lessons and Problems. The title is read at runtime from the public search index — never baked into
      // any build — so a title published after the deploy names its row all the same; the tail is the
      // honest last resort when the index does not carry the item, and a row's own label always wins.
      indexRows.items = [{ content_id: "lesson.synthetic-caching-intro", title: "How caching actually works" }];
      const withTitles = render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(withTitles.container.textContent).toContain("How caching actually works"));
      expect(withTitles.container.textContent).not.toContain("synthetic caching intro");
      // The owner's own display label still wins over the catalog.
      expect(withTitles.container.textContent).toContain("Synthetic fixture problem: rate limiter");
      withTitles.unmount();
      indexRows.items = [];
      const without = render(<ProgressPreparation repository={fixturePreparationRepository()} />);
      // The heading shows while the rows are still being read, so wait for a row.
      await waitFor(() => expect(without.container.textContent).toContain("Synthetic fixture problem: rate limiter"));
      expect(without.container.textContent).not.toContain("How caching actually works");
   });

   it("saves daily and weekly completion goals through the profile write and re-reads the cards", async () => {
      const repository = fixturePreparationRepository();
      render(<ProgressPreparation repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Change goals" }));
      await waitFor(() => expect(screen.getByLabelText("Daily goal")).toHaveFocus());
      fireEvent.change(screen.getByLabelText("Daily goal"), { target: { value: "4" } });
      fireEvent.change(screen.getByLabelText("Weekly goal"), { target: { value: "12" } });
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(screen.getByText(/of 4/)).toBeTruthy());
      expect(screen.getByText(/of 12/)).toBeTruthy();
      const profile = await repository.readProfile();
      expect(profile.daily_goal_items).toBe(4);
      expect(profile.weekly_goal_items).toBe(12);
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toHaveFocus());
   });

   it("a goal conflict keeps the editor, its entries and its alert while the current profile re-reads", async () => {
      const repository = fixturePreparationRepository();
      const realRead = repository.readProfile.bind(repository);
      let profileReads = 0;
      repository.readProfile = async () => {
         profileReads += 1;
         return realRead();
      };
      repository.updateProfile = async () => {
         throw new PreparationReadError("write failed: 409", { conflict: true });
      };
      render(<ProgressPreparation repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Change goals" }));
      fireEvent.change(screen.getByLabelText("Daily goal"), { target: { value: "4" } });
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(profileReads).toBe(2));
      expect((screen.getByLabelText("Daily goal") as HTMLInputElement).value).toBe("4");
      expect(screen.getByText(/These goals changed somewhere else/)).toBeTruthy();
   });

   it("a retry after a goal conflict sends only the edited goal, not the untouched stale one", async () => {
      const repository = fixturePreparationRepository();
      const real = repository.updateProfile.bind(repository);
      const realRead = repository.readProfile.bind(repository);
      const patches: Parameters<typeof repository.updateProfile>[0][] = [];
      let calls = 0;
      let profileReads = 0;
      repository.readProfile = async () => {
         profileReads += 1;
         return realRead();
      };
      repository.updateProfile = async (patch) => {
         calls += 1;
         patches.push(patch);
         if (calls === 1) {
            await real({ weekly_goal_items: 12, version: 4 });
            throw new PreparationReadError("write failed: 409", { conflict: true, code: "version_conflict" });
         }
         return real(patch);
      };
      render(<ProgressPreparation repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Change goals" }));
      fireEvent.change(screen.getByLabelText("Daily goal"), { target: { value: "4" } });
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(screen.getByText(/These goals changed somewhere else/)).toBeTruthy());
      await waitFor(() => expect(profileReads).toBe(2));
      await waitFor(() => expect(screen.getByText(/of 12/)).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(screen.getByText(/of 4/)).toBeTruthy());
      expect(screen.getByText(/of 12/)).toBeTruthy();
      expect(patches).toHaveLength(2);
      expect(patches[1]).toEqual({ daily_goal_items: 4, version: 5 });
      expect("weekly_goal_items" in patches[1]).toBe(false);
   });

   it("rejects an out-of-contract goal in the form without firing the write", async () => {
      const repository = fixturePreparationRepository();
      let writes = 0;
      const real = repository.updateProfile.bind(repository);
      repository.updateProfile = async (patch) => {
         writes += 1;
         return real(patch);
      };
      render(<ProgressPreparation repository={repository} />);
      const { fireEvent } = await import("@testing-library/react");
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toBeTruthy());
      fireEvent.click(screen.getByRole("button", { name: "Change goals" }));
      fireEvent.change(screen.getByLabelText("Daily goal"), { target: { value: "21" } });
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(screen.getByText(/whole number from 1 to 20/)).toBeTruthy());
      expect(writes).toBe(0);
      fireEvent.change(screen.getByLabelText("Daily goal"), { target: { value: "1e" } });
      fireEvent.click(screen.getByRole("button", { name: "Save goals" }));
      await waitFor(() => expect(screen.getAllByText(/whole number from 1 to 20/).length).toBeGreaterThan(0));
      expect(writes).toBe(0);
      fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.getByRole("button", { name: "Change goals" })).toHaveFocus());
   });

   it("a failed read retries its own section", async () => {
      const repository = fixturePreparationRepository();
      let calls = 0;
      const real = repository.readRecentResources.bind(repository);
      repository.readRecentResources = () => {
         calls += 1;
         return calls === 1 ? Promise.reject(new Error("synthetic failure")) : real();
      };
      render(<ProgressPreparation repository={repository} />);
      await waitFor(() => expect(screen.getByText(/Your recently viewed could not be read right now/)).toBeTruthy());
      const { fireEvent } = await import("@testing-library/react");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText(/Your recently viewed could not be read right now/)).toBeNull());
      expect(calls).toBe(2);
   });
});
