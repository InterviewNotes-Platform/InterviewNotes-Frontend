import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProgressState } from "./ProgressState";

const getSession = vi.hoisted(() => vi.fn());
const clientThrows = vi.hoisted(() => ({ value: false }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => {
      if (clientThrows.value) throw new Error("Missing Supabase env vars");
      return { auth: { getSession } };
   },
}));

const session = (present: boolean) => ({ data: { session: present ? { access_token: "t" } : null }, error: null });

describe("the Progress page's state island while it is not switched on (design check 2026-12-27)", () => {
   it("every reader sees the one muted line, signed in or signed out", async () => {
      getSession.mockResolvedValue(session(false));
      const { unmount } = render(<ProgressState />);
      await screen.findByText("Your plan, what is due and your notes will show here once Progress opens.");
      unmount();
      getSession.mockResolvedValue(session(true));
      render(<ProgressState />);
      expect(await screen.findAllByText("Your plan, what is due and your notes will show here once Progress opens.")).not.toHaveLength(0);
   });

   it("the practice-history quiet row appears only for a signed-in reader with Practice on", async () => {
      getSession.mockResolvedValue(session(true));
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
      const { unmount } = render(<ProgressState />);
      await screen.findByText("Your plan, what is due and your notes will show here once Progress opens.");
      expect(screen.getByRole("link", { name: "Open" })).toHaveAttribute("href", "/practice/history");
      expect(screen.getByText("Practice history")).toBeInTheDocument();
      expect(screen.getByText("Your past attempts.")).toBeInTheDocument();
      unmount();
      // Signed out, even with Practice on, the row is absent.
      getSession.mockResolvedValue(session(false));
      render(<ProgressState />);
      await screen.findAllByText("Your plan, what is due and your notes will show here once Progress opens.");
      expect(screen.queryByText("Practice history")).toBeNull();
      vi.unstubAllEnvs();
   });

   it("a failed sign-in check leaves the practice row out with no error and no complaint", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
      getSession.mockResolvedValue({ data: { session: null }, error: { message: "network", status: 0 } });
      render(<ProgressState />);
      await screen.findByText("Your plan, what is due and your notes will show here once Progress opens.");
      expect(screen.queryByText("Practice history")).toBeNull();
      expect(screen.queryByText(/failed/)).toBeNull();
      vi.unstubAllEnvs();
   });

   it("never says Nothing here yet: no read exists that could answer no data", async () => {
      getSession.mockResolvedValue(session(true));
      render(<ProgressState />);
      await screen.findByText("Your plan, what is due and your notes will show here once Progress opens.");
      expect(screen.queryByText(/Nothing here yet/)).toBeNull();
   });

   it("a build whose client cannot even be constructed degrades to the same truth, never a crash", async () => {
      clientThrows.value = true;
      try {
         render(<ProgressState />);
         // The page renders its ordinary state — no error screen — and the optional row simply stays out.
         await screen.findByText("Your plan, what is due and your notes will show here once Progress opens.");
         expect(screen.queryByText("Practice history")).toBeNull();
      } finally {
         clientThrows.value = false;
      }
   });
});

describe("the per-reader states, kept for the day Progress is switched on", () => {
   it("signed out renders nothing under the card — the card is the page's only sign-in (design review 8120812022/4)", async () => {
      getSession.mockResolvedValue(session(false));
      const { container } = render(<ProgressState switchedOn />);
      // Wait for the check to resolve, then nothing private and no second sign-in block is present.
      await waitFor(() => expect(screen.queryByText(/Checking your sign-in/)).toBeNull());
      expect(container).toBeEmptyDOMElement();
   });

   it("a session check resolving with an error and no session is the failed check, not signed out", async () => {
      // The usual network-failure shape: getSession resolves rather than rejects.
      getSession.mockResolvedValue({ data: { session: null }, error: { message: "network", status: 0 } });
      render(<ProgressState switchedOn />);
      await screen.findByText(/sign-in check failed/);
      expect(screen.queryByRole("link", { name: "Sign in" })).toBeNull();
   });

   it("a rejected check is the failed check too, and Try again re-runs it", async () => {
      getSession.mockRejectedValueOnce(new Error("network"));
      render(<ProgressState switchedOn />);
      await screen.findByText(/sign-in check failed/);
      getSession.mockResolvedValue(session(false));
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      // The retry re-runs the check; resolving signed out renders nothing, as designed — the failed state is gone.
      await waitFor(() => expect(screen.queryByText(/sign-in check failed/)).toBeNull());
      await waitFor(() => expect(screen.queryByText(/Checking your sign-in/)).toBeNull());
   });
});
