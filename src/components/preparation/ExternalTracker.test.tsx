import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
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

   it("states what InterviewNotes did: reviewed, never executed", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/does not execute your solutions/)).toBeTruthy());
      expect(screen.queryByText(/mastery|score|rank/i)).toBeNull();
   });

   it("an empty tracker says so honestly", async () => {
      render(<ExternalTracker repository={{ ...fixturePreparationRepository(), listExternalProblems: async () => EMPTY_EXTERNAL_LIST }} />);
      await waitFor(() => expect(screen.getByText(/Nothing recorded yet/)).toBeTruthy());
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
