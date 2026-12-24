import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { OPEN_SEARCH_EVENT } from "@/components/search/openSearch";
import { BottomTabBar } from "./BottomTabBar";

const auth = vi.hoisted(() => ({ user: null as { email: string } | null, loading: false }));
const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), signOut: vi.fn(async () => ({})) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: nav.signOut } }) }));

beforeEach(() => {
   auth.user = null;
   auth.loading = false;
});

const bar = () => screen.getByRole("navigation", { name: "Sections" });

describe("BottomTabBar", () => {
   it("marks Tracks current, opens search, and sends a signed-out visitor to sign in", () => {
      render(<BottomTabBar />);
      expect(within(bar()).getByRole("link", { name: "Tracks" })).toHaveAttribute("aria-current", "page");
      expect(within(bar()).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/login");
      const opened = vi.fn();
      window.addEventListener(OPEN_SEARCH_EVENT, opened);
      fireEvent.click(within(bar()).getByRole("button", { name: "Search" }));
      expect(opened).toHaveBeenCalledTimes(1);
      window.removeEventListener(OPEN_SEARCH_EVENT, opened);
   });

   it("marks Account current under /account and nothing current when passed null", () => {
      auth.user = { email: "learner@example.test" };
      const { unmount } = render(<BottomTabBar current="account" />);
      expect(within(bar()).getByRole("button", { name: "Account" })).toHaveAttribute("aria-current", "page");
      expect(within(bar()).getByRole("link", { name: "Tracks" })).not.toHaveAttribute("aria-current");
      unmount();
      render(<BottomTabBar current={null} />);
      expect(bar().querySelectorAll('[aria-current="page"]')).toHaveLength(0);
   });

   it("offers no sign-in link while the session is unknown", () => {
      auth.loading = true;
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
   });

   it("opens a signed-in account sheet with email, Tracks, Billing and Log out", async () => {
      auth.user = { email: "learner@example.test" };
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(sheet).toHaveTextContent("learner@example.test");
      expect(within(sheet).getByRole("link", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
      expect(within(sheet).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
      expect(within(sheet).getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/account/billing");
      fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
      await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/"));
      expect(nav.signOut).toHaveBeenCalled();
   });
});
