import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { suppressTabBar } from "@/lib/tabBarSuppression";
import { BottomTabBar } from "./BottomTabBar";

const auth = vi.hoisted(() => ({ user: null as { email: string } | null, loading: false }));
const nav = vi.hoisted(() => ({ push: vi.fn(), refresh: vi.fn(), signOut: vi.fn(async () => ({})), pathname: "/" }));
const entitlement = vi.hoisted(() => ({ value: "free" as string }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => auth }));
vi.mock("next/navigation", () => ({ useRouter: () => nav, usePathname: () => nav.pathname }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: nav.signOut } }) }));
vi.mock("@/components/layout/usePremiumEntitlement", () => ({ usePremiumEntitlement: () => entitlement.value }));

beforeEach(() => {
   auth.user = null;
   auth.loading = false;
   entitlement.value = "free";
   nav.pathname = "/";
   vi.unstubAllEnvs();
});

const bar = () => screen.getByRole("navigation", { name: "Sections" });

describe("BottomTabBar", () => {
   it("carries Home, Learn, Practice, Progress and Account, the areas marked like the header", () => {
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
      ]);
      expect(within(bar()).getByRole("button", { name: "Account" })).toBeInTheDocument();
   });

   it("carries no Search tab — Search stays in the phone header", () => {
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("button", { name: "Search" })).not.toBeInTheDocument();
   });

   it("keeps the page's bottom clear with an in-flow spacer the bar's height plus the safe area", () => {
      const { container } = render(<BottomTabBar />);
      const spacer = container.querySelector("[data-bottom-tabs-spacer]")!;
      expect(spacer).toBeInTheDocument();
      expect(spacer.className).toContain("4rem+env(safe-area-inset-bottom)");
   });

   it.each([
      ["/", "Home"],
      ["/tracks", "Learn"],
      ["/tracks/example", "Learn"],
      ["/lessons/example", "Learn"],
      ["/knowledge", "Learn"],
      ["/practice", "Practice"],
      ["/progress", "Progress"],
   ])("marks only %s's area as current, like the header", (pathname, label) => {
      nav.pathname = pathname;
      render(<BottomTabBar />);
      const current = within(bar())
         .getAllByRole("link")
         .filter((a) => a.getAttribute("aria-current"));
      expect(current.map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([[label, "page"]]);
   });

   it("marks Account current under /account/** and nothing current on a page outside every area", () => {
      auth.user = { email: "learner@example.test" };
      nav.pathname = "/account/billing";
      const { unmount } = render(<BottomTabBar />);
      expect(within(bar()).getByRole("button", { name: "Account" })).toHaveAttribute("aria-current", "page");
      expect(within(bar()).getByRole("link", { name: "Learn" })).not.toHaveAttribute("aria-current");
      unmount();
      for (const outside of ["/help", "/about"]) {
         nav.pathname = outside;
         const again = render(<BottomTabBar />);
         expect(bar().querySelectorAll('[aria-current="page"]')).toHaveLength(0);
         again.unmount();
      }
   });

   it("signed out, the Account tab opens the sheet rather than /login, offering Sign in with the return path, Premium, Help and the theme", () => {
      nav.pathname = "/tracks/example";
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(within(sheet).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/login?redirect=${encodeURIComponent("/tracks/example")}`);
      expect(within(sheet).getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
      expect(within(sheet).getByRole("link", { name: "Help" })).toHaveAttribute("href", "/help");
      expect(within(sheet).getByText("Theme")).toBeInTheDocument();
      expect(within(sheet).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
      expect(within(sheet).queryByRole("button", { name: "Log out" })).not.toBeInTheDocument();
   });

   it("sends no return path from the sign-in pages themselves", () => {
      for (const here of ["/login", "/signup"]) {
         nav.pathname = here;
         const { unmount } = render(<BottomTabBar />);
         fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
         const sheet = screen.getByRole("dialog", { name: "Account" });
         expect(within(sheet).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", `/login?redirect=${encodeURIComponent("/")}`);
         unmount();
      }
   });

   it("shows neither membership row while the membership is still loading", () => {
      auth.user = { email: "learner@example.test" };
      entitlement.value = "loading";
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(within(sheet).queryByRole("link", { name: "Premium" })).not.toBeInTheDocument();
      expect(within(sheet).queryByRole("link", { name: "Premium membership" })).not.toBeInTheDocument();
      expect(within(sheet).getByRole("link", { name: "Help" })).toBeInTheDocument();
   });

   it("the sheet is capped at the window's height and scrolls", () => {
      auth.user = { email: "learner@example.test" };
      entitlement.value = "free";
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(sheet.className).toContain("max-h-[85dvh]");
      expect(sheet.className).toContain("overflow-y-auto");
   });

   it("offers no Account control while the session is unknown", () => {
      auth.loading = true;
      render(<BottomTabBar />);
      expect(within(bar()).queryByRole("button", { name: "Account" })).not.toBeInTheDocument();
      expect(within(bar()).queryByRole("link", { name: "Account" })).not.toBeInTheDocument();
   });

   it("signed in, the sheet takes over everything only the menu holds: Account, Billing, the upsell, Practice history, Help, the theme, Log out", async () => {
      vi.stubEnv("NEXT_PUBLIC_PRACTICE_ENABLED", "true");
      auth.user = { email: "learner@example.test" };
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(sheet).toHaveTextContent("learner@example.test");
      expect(within(sheet).getByRole("link", { name: "Account" })).toHaveAttribute("href", "/account");
      expect(within(sheet).getByRole("link", { name: "Billing" })).toHaveAttribute("href", "/account/billing");
      // Free: the upsell row — never the membership row.
      expect(within(sheet).getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
      expect(within(sheet).queryByRole("link", { name: "Premium membership" })).not.toBeInTheDocument();
      expect(within(sheet).getByRole("link", { name: "Practice history" })).toHaveAttribute("href", "/practice/history");
      expect(within(sheet).getByRole("link", { name: "Help" })).toHaveAttribute("href", "/help");
      expect(within(sheet).getByText("Theme")).toBeInTheDocument();
      fireEvent.click(within(sheet).getByRole("button", { name: "Log out" }));
      await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/"));
      expect(nav.signOut).toHaveBeenCalled();
   });

   it("signed in as a member, the sheet carries Premium membership instead of the upsell", () => {
      entitlement.value = "premium";
      auth.user = { email: "member@example.test" };
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      const sheet = screen.getByRole("dialog", { name: "Account" });
      expect(within(sheet).getByRole("link", { name: "Premium membership" })).toHaveAttribute("href", "/account/billing");
      expect(within(sheet).queryByRole("link", { name: "Premium" })).not.toBeInTheDocument();
   });

   it("hides Practice history when practice is unavailable", () => {
      auth.user = { email: "learner@example.test" };
      render(<BottomTabBar />);
      fireEvent.click(within(bar()).getByRole("button", { name: "Account" }));
      expect(within(screen.getByRole("dialog", { name: "Account" })).queryByRole("link", { name: "Practice history" })).not.toBeInTheDocument();
   });

   it("renders nothing — neither bar nor spacer — while a registered exception suppresses it", () => {
      const release = suppressTabBar("test-exception");
      const { container } = render(<BottomTabBar />);
      expect(screen.queryByRole("navigation", { name: "Sections" })).not.toBeInTheDocument();
      expect(container.querySelector("[data-bottom-tabs-spacer]")).not.toBeInTheDocument();
      expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(true);
      release();
      expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(false);
   });
});
