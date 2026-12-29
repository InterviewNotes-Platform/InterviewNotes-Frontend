import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { EMPTY_MOCK_LIST, fixturePreparationRepository } from "@/lib/preparation/fixture";
import { MockSessions } from "./MockSessions";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the mock-interview list", () => {
   it("lists configured and completed mocks with category, duration and status", async () => {
      render(<MockSessions repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/System design · 45 min/)).toBeTruthy());
      expect(screen.getByText(/Behavioral · 30 min/)).toBeTruthy();
   });

   it("a mock whose practice surface does not exist yet says so instead of offering a start", async () => {
      render(<MockSessions repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/cannot start yet/)).toBeTruthy());
   });

   it("completion is labelled as activity only, never quality", async () => {
      render(<MockSessions repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/activity only/)).toBeTruthy());
      expect(screen.queryByText(/score|rank|mastery|passed|failed/i)).toBeNull();
   });

   it("an empty list says so honestly", async () => {
      render(<MockSessions repository={{ ...fixturePreparationRepository(), listMockSessions: async () => EMPTY_MOCK_LIST }} />);
      await waitFor(() => expect(screen.getByText(/No mock interviews yet/)).toBeTruthy());
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.listMockSessions = () => Promise.reject(new Error("synthetic failure"));
      render(<MockSessions repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      // The retry returns the screen to its loading state rather than sitting on the failure (P2-3).
      const { fireEvent } = await import("@testing-library/react");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull());
   });
});
