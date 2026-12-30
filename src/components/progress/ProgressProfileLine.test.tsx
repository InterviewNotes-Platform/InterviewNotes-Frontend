import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const session = vi.hoisted(() => ({ signedIn: true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({ auth: { getSession: () => Promise.resolve({ data: { session: session.signedIn ? { user: { id: "tester" } } : null }, error: null }) } }),
}));

import { fixturePreparationRepository } from "@/lib/preparation/fixture";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { ProgressProfileLine } from "./ProgressProfileLine";

// The interview line's show rules (the launch-layout decision): role only, date only, both, neither, the
// failed read's retry in the same slot — and never a read fired without a session.
function repositoryWith(profile: { target_role: string | null; interview_on: string | null }): PreparationRepository {
   const repository = fixturePreparationRepository();
   repository.readProfile = async () => ({ ...(await fixturePreparationRepository().readProfile()), ...profile });
   return repository;
}

describe("the interview line under the Progress H1", () => {
   it("role and date: both parts, the date day then month the platform's way ('15 Jan 2027')", async () => {
      render(<ProgressProfileLine repository={repositoryWith({ target_role: "ML platform engineering", interview_on: "2027-01-15" })} />);
      await waitFor(() => expect(screen.getByText(/interview on 15 Jan 2027/)).toBeTruthy());
      expect(screen.getByText(/ML platform engineering/)).toBeTruthy();
   });

   it("role only: no date part", async () => {
      render(<ProgressProfileLine repository={repositoryWith({ target_role: "ML platform engineering", interview_on: null })} />);
      await waitFor(() => expect(screen.getByText(/ML platform engineering/)).toBeTruthy());
      expect(screen.queryByText(/interview on/)).toBeNull();
   });

   it("date only: no role part", async () => {
      render(<ProgressProfileLine repository={repositoryWith({ target_role: null, interview_on: "2027-01-15" })} />);
      await waitFor(() => expect(screen.getByText(/interview on 15 Jan 2027/)).toBeTruthy());
      expect(screen.queryByText(/Preparing for/)).toBeNull();
   });

   it("neither: the line never shows", async () => {
      const { container } = render(<ProgressProfileLine repository={repositoryWith({ target_role: null, interview_on: null })} />);
      await waitFor(() => expect(container.querySelector("[data-progress-profile]")).toBeNull());
      // let the read settle, then still nothing
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(container.querySelector("[data-progress-profile]")).toBeNull();
   });

   it("a failed read shows its retry only where the device flag stands, and the button is a full-height target", async () => {
      const repository = repositoryWith({ target_role: "x", interview_on: null });
      repository.readProfile = () => Promise.reject(new Error("synthetic failure"));
      // Without the flag the line is optional information: nothing shows (MO-1 v1.1 F4).
      window.localStorage.removeItem("in-interview");
      const { unmount } = render(<ProgressProfileLine repository={repository} />);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(screen.queryByText(/could not be read right now/)).toBeNull();
      unmount();
      // With it the retry sits in the reserved slot, at a full-height target outside the truncating line.
      window.localStorage.setItem("in-interview", "1");
      render(<ProgressProfileLine repository={repository} />);
      await waitFor(() => expect(screen.getByText(/could not be read right now/)).toBeTruthy());
      const retry = screen.getByRole("button", { name: "Try again" });
      expect(retry.className).toContain("min-h-11");
      window.localStorage.removeItem("in-interview");
   });

   it("the device flag holds the line count, never the content: both parts write 2, one part writes 1, empty removes it", async () => {
      const { unmount } = render(<ProgressProfileLine repository={repositoryWith({ target_role: "ML platform engineering", interview_on: "2027-01-15" })} />);
      await waitFor(() => expect(window.localStorage.getItem("in-interview")).toBe("2"));
      unmount();
      render(<ProgressProfileLine repository={repositoryWith({ target_role: "ML platform engineering", interview_on: null })} />);
      await waitFor(() => expect(window.localStorage.getItem("in-interview")).toBe("1"));
   });

   it("the two-line discipline below 640: a column there, one row from sm, the date never shrinking", async () => {
      render(<ProgressProfileLine repository={repositoryWith({ target_role: "ML platform engineering", interview_on: "2027-01-15" })} />);
      await waitFor(() => expect(screen.getByText(/interview on/)).toBeTruthy());
      const line = document.querySelector("[data-progress-profile]")!;
      expect(line.className).toContain("flex-col");
      expect(line.className).toContain("sm:flex-row");
      expect(line.className).toContain("sm:whitespace-nowrap");
   });

   it("signed out: no line and the read is never fired", async () => {
      session.signedIn = false;
      const repository = repositoryWith({ target_role: "x", interview_on: null });
      const spy = vi.fn(repository.readProfile);
      repository.readProfile = spy;
      render(<ProgressProfileLine repository={repository} />);
      await new Promise((resolve) => setTimeout(resolve, 30));
      expect(spy).not.toHaveBeenCalled();
      expect(screen.queryByText(/Preparing for/)).toBeNull();
      session.signedIn = true;
   });

   it("the truncating discipline: the role carries min-w-0 truncate, the date never shrinks", async () => {
      render(<ProgressProfileLine repository={repositoryWith({ target_role: "A".repeat(60), interview_on: "2027-01-15" })} />);
      await waitFor(() => expect(screen.getByText(/interview on/)).toBeTruthy());
      const line = document.querySelector("[data-progress-profile]")!;
      expect(line.className).toContain("whitespace-nowrap");
      const roleSpan = screen.getByText((content) => content.includes("A".repeat(60)));
      expect(roleSpan.className).toContain("truncate");
      expect(roleSpan.className).toContain("min-w-0");
      const dateSpan = screen.getByText(/interview on 15 Jan 2027/);
      expect(dateSpan.className).toContain("shrink-0");
   });
});
