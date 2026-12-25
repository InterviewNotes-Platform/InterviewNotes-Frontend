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
   it("lists recorded problems with self-reported results labelled as self-reported", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("Synthetic fixture external problem: two-sum variant")).toBeTruthy());
      expect(screen.getByText(/Latest self-reported result: passed/)).toBeTruthy();
   });

   it("separates assisted work from independent work", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/1 with assistance/)).toBeTruthy());
      expect(screen.getByText(/independent/)).toBeTruthy();
   });

   it("states what InterviewNotes did: reviewed, never executed", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText(/does not execute your solutions/)).toBeTruthy());
      expect(screen.queryByText(/mastery|score|rank/i)).toBeNull();
   });

   it("an empty tracker says so honestly", async () => {
      render(<ExternalTracker repository={fixturePreparationRepository({ listExternalProblems: EMPTY_EXTERNAL_LIST })} />);
      await waitFor(() => expect(screen.getByText(/Nothing recorded yet/)).toBeTruthy());
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.listExternalProblems = () => Promise.reject(new Error("synthetic failure"));
      render(<ExternalTracker repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
   });
});
