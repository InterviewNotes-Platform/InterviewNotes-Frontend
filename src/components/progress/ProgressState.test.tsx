import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProgressState } from "./ProgressState";

const getSession = vi.hoisted(() => vi.fn());
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { getSession } }) }));

const session = (present: boolean) => ({ data: { session: present ? { access_token: "t" } : null } });

describe("the Progress page's state island (spec §5.6)", () => {
   it("signed out, the sign-in link uses the login page's real redirect parameter so the learner comes back to Progress", async () => {
      getSession.mockResolvedValue(session(false));
      render(<ProgressState />);
      const link = await screen.findByRole("link", { name: "Sign in" });
      // /login reads `redirect` — a `next` parameter would strand the learner away from Progress.
      expect(link).toHaveAttribute("href", "/login?redirect=%2Fprogress");
   });

   it("signed in, it says Progress is not switched on yet and links only to what exists today — never 'Nothing here yet', which no read has answered", async () => {
      getSession.mockResolvedValue(session(true));
      render(<ProgressState />);
      await screen.findByText(/not switched on yet/);
      expect(screen.queryByText(/Nothing here yet/)).toBeNull();
      expect(screen.getByRole("link", { name: "Browse Tracks" })).toHaveAttribute("href", "/tracks");
   });

   it("the practice-history link appears only where Practice is on", async () => {
      getSession.mockResolvedValue(session(true));
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
      const { unmount } = render(<ProgressState />);
      await screen.findByText(/not switched on yet/);
      expect(screen.getByRole("link", { name: "Your practice history" })).toHaveAttribute("href", "/practice/history");
      unmount();
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "");
      render(<ProgressState />);
      await screen.findAllByText(/not switched on yet/);
      expect(screen.queryByRole("link", { name: "Your practice history" })).toBeNull();
      vi.unstubAllEnvs();
   });

   it("a failed session check says the check failed and offers a retry; it never presents the failure as signed out", async () => {
      getSession.mockRejectedValueOnce(new Error("network"));
      render(<ProgressState />);
      await screen.findByText(/sign-in check failed/);
      expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
      getSession.mockResolvedValue(session(true));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      await waitFor(() => expect(screen.getByText(/not switched on yet/)).toBeInTheDocument());
   });

   it("a session check that resolves with an error and no session is the failed check, not signed out", async () => {
      // The usual network-failure shape: getSession resolves rather than rejects.
      getSession.mockResolvedValue({ data: { session: null }, error: { message: "network", status: 0 } });
      render(<ProgressState />);
      await screen.findByText(/sign-in check failed/);
      expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
   });

   it("an ended session resolving cleanly with no error is signed out", async () => {
      getSession.mockResolvedValue({ data: { session: null }, error: null });
      render(<ProgressState />);
      await screen.findByRole("link", { name: "Sign in" });
   });

   it("no learner figure and no invented state renders before the check answers", () => {
      getSession.mockReturnValue(new Promise(() => {}));
      render(<ProgressState />);
      expect(screen.getByText(/Checking your sign-in/)).toBeInTheDocument();
      expect(screen.queryByText(/Nothing here yet/)).toBeNull();
   });
});
