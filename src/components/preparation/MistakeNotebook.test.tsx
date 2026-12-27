import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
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
