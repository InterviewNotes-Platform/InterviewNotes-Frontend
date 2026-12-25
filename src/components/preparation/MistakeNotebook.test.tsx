import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { EMPTY_MISTAKE_LIST, fixturePreparationRepository } from "@/lib/preparation/fixture";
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
      await waitFor(() => expect(screen.getAllByText("Synthetic fixture mistake: cache invalidation ordering").length).toBeGreaterThan(0));
      expect(screen.getByText("Synthetic fixture mistake: index-only scan assumption")).toBeTruthy();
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
      await waitFor(() => expect(screen.getByText("Topics: caching, invalidation")).toBeTruthy());
   });

   it("an empty notebook says so honestly in both sections", async () => {
      const repository = fixturePreparationRepository({ listMistakes: EMPTY_MISTAKE_LIST, readRevisionSchedule: [] });
      render(<MistakeNotebook repository={repository} />);
      await waitFor(() => expect(screen.getByText(/No active mistakes/)).toBeTruthy());
      expect(screen.getByText(/Nothing resolved yet/)).toBeTruthy();
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.listMistakes = () => Promise.reject(new Error("synthetic failure"));
      render(<MistakeNotebook repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
   });
});
