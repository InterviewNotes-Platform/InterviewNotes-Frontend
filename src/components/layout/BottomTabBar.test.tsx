import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { BottomTabBar } from "./BottomTabBar";

const auth = vi.hoisted(() => ({ user: null as { email: string } | null, loading: false }));
const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), signOut: vi.fn(async () => ({})), pathname: "/" }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, usePathname: () => nav.pathname }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: nav.signOut } }) }));

beforeEach(() => {
   auth.user = null;
   auth.loading = false;
   nav.pathname = "/";
});

const bar = () => screen.getByRole("navigation", { name: "Sections" });

describe("BottomTabBar", () => {
   it("carries Home, Learn, Practice, Progress and Account with the same links as the menu (design check 2026-12-27)", () => {
      render(<BottomTabBar />);
      expect(
         within(bar())
            .getAllByRole("link")
            .map((a) => [a.textContent, a.getAttribute("href")]),
      ).toEqual([
         ["Home", "/"],
         ["Learn", "/tracks"],
         ["Practice", "/practice"],
         ["Progress", "/progress"],
         ["Account", "/login"],
      ]);
   });

   it("carries no Search tab — Search stays in the phone header", () => {
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("button", { name: "Search" })).not.toBeInTheDocument();
   });

   it.each([
      ["/", "Home"],
      ["/tracks", "Learn"],
      ["/tracks/example", "Learn"],
      ["/lessons/example", "Learn"],
      ["/knowledge", "Learn"],
      ["/practice", "Practice"],
      ["/progress", "Progress"],
   ])("marks only %s's area as current, like the menu", (pathname, label) => {
      nav.pathname = pathname;
      render(<BottomTabBar />);
      const current = within(bar())
         .getAllByRole("link")
         .filter((a) => a.getAttribute("aria-current"));
      expect(current.map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([[label, "page"]]);
   });

   it("marks Account current under /account and nothing current on a page outside every area", () => {
      auth.user = { email: "learner@example.test" };
      nav.pathname = "/account";
      const { unmount } = render(<BottomTabBar />);
      expect(within(bar()).getByRole("button", { name: "Account" })).toHaveAttribute("aria-current", "page");
      expect(within(bar()).getByRole("link", { name: "Learn" })).not.toHaveAttribute("aria-current");
      unmount();
      nav.pathname = "/help";
      render(<BottomTabBar />);
      expect(bar().querySelectorAll('[aria-current="page"]')).toHaveLength(0);
   });

   it("sends a signed-out visitor's Account tab to sign in", () => {
      render(<BottomTabBar />);
      expect(within(bar()).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/login");
   });

   it("offers no sign-in link while the session is unknown", () => {
      auth.loading = true;
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
   });

   it("opens a signed-in account sheet with email, Account, Billing and Log out — and no Tracks row", async () => {
      auth.user = { email: "learner@example.test" };
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(sheet).toHaveTextContent("learner@example.test");
      expect(within(sheet).queryByRole("link", { name: "Tracks" })).not.toBeInTheDocument();
      expect(within(sheet).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
      expect(within(sheet).getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/account/billing");
      fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
      await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/"));
      expect(nav.signOut).toHaveBeenCalled();
   });
});
