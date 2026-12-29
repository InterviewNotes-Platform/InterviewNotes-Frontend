import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));
import { EMPTY_EXTERNAL_LIST, fixturePreparationRepository } from "@/lib/preparation/fixture";
import { ExternalTracker } from "./ExternalTracker";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the external-practice tracker", () => {
   it("lists recorded problems with their platform, topics and self-reported status", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Synthetic fixture external problem: LRU cache")).toBeTruthy());
      expect(screen.getByText("Solved")).toBeTruthy();
      expect(screen.getByText("In progress")).toBeTruthy();
      expect(screen.getByText(/caching, data-structures/)).toBeTruthy();
      // A problem without a title is honest about it, never blank.
      expect(screen.getByText("Untitled problem")).toBeTruthy();
   });

   it("states the truth exactly: the owner's own record, never opened, never run — and nobody reviews it (integrator review 8104847773 point 6)", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/Results are your own record/)).toBeTruthy());
      expect(screen.getByText(/does not open the link or run your code/)).toBeTruthy();
      expect(screen.queryByText(/reviews the record/i)).toBeNull();
      expect(screen.queryByText(/mastery|score|rank/i)).toBeNull();
   });

   it("an empty tracker says so honestly", async () => {
      render(<ExternalTracker repository={{ ...fixturePreparationRepository(), listExternalProblems: async () => EMPTY_EXTERNAL_LIST }} />);
      await waitFor(() => expect(screen.getByText(/No problems recorded/)).toBeTruthy());
   });

   it("a list longer than one page says so honestly and offers Show more at the right offset (integrator review 8104847773 point 5)", async () => {
      const fixture = fixturePreparationRepository();
      // Build 25+5 rows from the fixture row shape without inventing fields: clone the one fixture row with distinct ids.
      const base = (await fixture.listExternalProblems()).items[0];
      const rows = Array.from({ length: 30 }, (_, index) => ({ ...base, id: `row-${index}`, title: `Row ${index}` }));
      const repository = fixturePreparationRepository();
      const offsets: number[] = [];
      repository.listExternalProblems = async (options) => {
         const offset = options?.offset ?? 0;
         offsets.push(offset);
         return { items: rows.slice(offset, offset + 25), total: 30 };
      };
      render(<ExternalTracker repository={repository} />);
      await waitFor(() => expect(screen.getByText(/Showing 25 of 30/)).toBeTruthy());
      const { fireEvent } = await import("@testing-library/react");
      fireEvent.click(screen.getByRole("button", { name: /Show more/ }));
      await waitFor(() => expect(screen.getByText("Row 29")).toBeTruthy());
      expect(offsets).toEqual([0, 25]);
      // All rows shown: the count line and the button leave.
      expect(screen.queryByText(/Showing 25 of 30/)).toBeNull();
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.listExternalProblems = () => Promise.reject(new Error("synthetic failure"));
      render(<ExternalTracker repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      // The retry returns the screen to its loading state rather than sitting on the failure (P2-3).
      const { fireEvent } = await import("@testing-library/react");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull());
   });
});
