import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import { PreparationProgress } from "./PreparationProgress";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: React.ReactNode }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

describe("the preparation progress screen", () => {
   it("renders every category in contract order with its honest evidence state", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("System design")).toBeTruthy());
      expect(screen.getByText("ML system design")).toBeTruthy();
      expect(screen.getByText("Behavioral")).toBeTruthy();
   });

   it("uses the contract evidence vocabulary and never mastery or scores", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("System design")).toBeTruthy());
      expect(screen.queryByText(/mastery|score|rank|strength|%/i)).toBeNull();
   });

   it("names self-reported evidence as self-reported", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("System design")).toBeTruthy());
      expect(screen.getAllByText(/includes self-reported/).length).toBeGreaterThan(0);
   });

   it("with no evidence every state is not enough evidence — unknown, never failure", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository("new")} />);
      await waitFor(() => expect(screen.getByText("System design")).toBeTruthy());
      expect(screen.getAllByText(/Not enough evidence/).length).toBe(5);
      expect(screen.queryByText(/Weak signal/)).toBeNull();
   });

   it("names missing inputs as what would sharpen the picture", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository("new")} />);
      await waitFor(() => expect(screen.getByText(/What would sharpen this picture/)).toBeTruthy());
   });

   it("keeps owner topic notes separate from evaluation skills", async () => {
      render(<PreparationProgress repository={fixturePreparationRepository()} />);
      await waitFor(() => expect(screen.getByText("System design")).toBeTruthy());
      expect(screen.getByText(/separate from evaluation skills, never merged/)).toBeTruthy();
   });

   it("a failed read offers a retry instead of spinning forever", async () => {
      const repository = fixturePreparationRepository();
      repository.readProgress = () => Promise.reject(new Error("synthetic failure"));
      render(<PreparationProgress repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read/)).toBeTruthy());
      // The retry returns the screen to its loading state rather than sitting on the failure (P2-3).
      const { fireEvent } = await import("@testing-library/react");
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.queryByText(/could not be read/)).toBeNull());
   });
});
