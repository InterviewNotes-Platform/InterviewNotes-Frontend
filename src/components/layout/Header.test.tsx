import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { User } from "@supabase/supabase-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearEntitlementCache } from "@/lib/billing/entitlementCache";
import { registerLeaveGuard } from "@/lib/leave-guard";
import { Header } from "./Header";

const mocks = vi.hoisted(() => ({
    pathname: "/",
    auth: { user: null as unknown, loading: false },
    signOut: vi.fn(),
    push: vi.fn(),
    refresh: vi.fn(),
    billingStatus: vi.fn(),
    stableClient: null as unknown,
}));

vi.mock("next/navigation", () => ({
    usePathname: () => mocks.pathname,
    useRouter: () => ({ push: mocks.push, refresh: mocks.refresh }),
}));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => mocks.auth }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ auth: { signOut: mocks.signOut } }) }));
vi.mock("@/lib/billing/useBillingClient", () => ({
   useBillingClient: () => (mocks.stableClient ??= { getStatus: (...args: unknown[]) => mocks.billingStatus(...args) }),
}));

const signedIn = (user: Partial<User>) => (mocks.auth = { user: { user_metadata: {}, ...user }, loading: false });

const PREMIUM_STATUS = { premium: true, source: "stripe", plan: "annual", state: "active", active_until: null, grace_until: null, renews: true, purchase_enabled: true,
      lifetime_purchase_enabled: false };

beforeEach(() => {
        clearEntitlementCache();
    mocks.pathname = "/";
    mocks.auth = { user: null, loading: false };
    mocks.signOut.mockReset().mockResolvedValue({});
    mocks.push.mockReset();
    mocks.refresh.mockReset();
    mocks.billingStatus.mockReset().mockResolvedValue({ status: "ok", data: PREMIUM_STATUS });
});

const banner = () => screen.getByRole("banner");
const primary = () => within(banner()).getByRole("navigation", { name: "Primary" });

describe("desktop shell", () => {
    it("holds the logo, Home / Learn / Practice / Progress, Premium, account and theme controls in the banner", () => {
        render(<Header />);
        expect(within(banner()).getByRole("link", { name: "InterviewNotes" })).toHaveAttribute("href", "/");
        expect(within(primary()).getAllByRole("link").map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
            ["Home", "/"],
            ["Learn", "/tracks"],
            ["Practice", "/practice"],
            ["Progress", "/progress"],
        ]);
        expect(within(banner()).getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
        expect(within(banner()).getByRole("link", { name: "Sign in" })).toBeInTheDocument();
        expect(within(banner()).getByRole("button", { name: "Toggle theme" })).toBeInTheDocument();
    });

    it("has no purchase affordance, and one search button", () => {
        render(<Header />);
        expect(screen.queryByRole("link", { name: /subscribe|upgrade|buy|checkout|get premium/i })).toBeNull();
        expect(screen.queryByRole("searchbox")).toBeNull();
        expect(within(banner()).getByRole("button", { name: "Search the library" })).toHaveAttribute("aria-keyshortcuts", "Meta+K Control+K");
    });

    it("marks a premium member on the avatar only: no header element, no upsell, no active wording", async () => {
        signedIn({ email: "a@b.c" });
        render(<Header />);
        const trigger = await within(banner()).findByRole("button", { name: "Account menu, Premium member" });
        expect(trigger).toBeInTheDocument();
        // Approved option A: nothing renders in the Premium slot for members — no link, no pill.
        expect(within(banner()).queryByRole("link", { name: "Premium" })).toBeNull();
        expect(within(banner()).queryByRole("link", { name: /billing/i })).toBeNull();
        // The word "active" must not appear anywhere, including aria text.
        banner().querySelectorAll("[aria-label]").forEach((el) => expect(el.getAttribute("aria-label")).not.toMatch(/active/i));
        expect(banner().textContent).not.toMatch(/active/i);
    });

    it("opens the account menu leading with the Premium membership billing row for a member", async () => {
        signedIn({ email: "a@b.c" });
        render(<Header />);
        const trigger = await within(banner()).findByRole("button", { name: "Account menu, Premium member" });
        fireEvent.keyDown(trigger, { key: "Enter" });
        const menu = await screen.findByRole("menu");
        const billing = within(menu).getByRole("menuitem", { name: /Premium membership/ });
        expect(billing).toHaveAttribute("href", "/account/billing");
        expect(within(billing).getByText("Manage billing")).toBeInTheDocument();
        // No element in the menu carries the word "active".
        expect(menu.textContent).not.toMatch(/active/i);
        // Design-owner polish: the star and chevron centre vertically on the two-line row.
        expect(billing.className).toContain("items-center");
        expect(billing.className).not.toContain("items-start");
    });

    it("shows a keyboard-only focus ring on the avatar trigger", async () => {
        signedIn({ email: "a@b.c" });
        render(<Header />);
        const trigger = await within(banner()).findByRole("button", { name: "Account menu, Premium member" });
        expect(trigger.className).toContain("focus-visible:ring-2");
        expect(trigger.className).toContain("focus-visible:ring-foreground");
        expect(trigger.className).toContain("focus-visible:ring-offset-2");
        expect(trigger.className).toContain("focus-visible:ring-offset-background");
    });

    it("keeps the pricing upsell for a signed-in account the server says is free", async () => {
        mocks.billingStatus.mockResolvedValue({ status: "ok", data: { ...PREMIUM_STATUS, premium: false } });
        signedIn({ email: "a@b.c" });
        render(<Header />);
        await waitFor(() => expect(mocks.billingStatus).toHaveBeenCalled());
        expect(within(banner()).getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
        expect(within(banner()).queryByRole("button", { name: "Account menu, Premium member" })).toBeNull();
    });

    it("shows neither the upsell nor the badge while entitlement resolves", () => {
        mocks.billingStatus.mockReturnValue(new Promise(() => {}));
        signedIn({ email: "a@b.c" });
        render(<Header />);
        expect(within(banner()).queryByRole("link", { name: "Premium" })).toBeNull();
        expect(within(banner()).queryByRole("button", { name: "Account menu, Premium member" })).toBeNull();
    });

    it("names every icon-only control", () => {
        signedIn({ email: "a@b.c" });
        render(<Header />);
        for (const name of ["Menu", "Toggle theme", "Account menu"]) {
            expect(within(banner()).getByRole("button", { name })).toBeInTheDocument();
        }
    });
});

describe("Prepare entry", () => {
    afterEach(() => vi.unstubAllEnvs());

    it("is absent while the flag is off", () => {
        render(<Header />);
        expect(screen.queryByRole("link", { name: "Prepare" })).toBeNull();
    });

    it("is listed after Practice when the flag is on, and is the current page on /prepare", () => {
        vi.stubEnv("NEXT_PUBLIC_PREP_ENABLED", "true");
        mocks.pathname = "/prepare";
        render(<Header />);
        const links = within(primary()).getAllByRole("link");
        expect(links.map((a) => [a.textContent, a.getAttribute("href")])).toEqual([
            ["Home", "/"],
            ["Learn", "/tracks"],
            ["Practice", "/practice"],
            ["Prepare", "/prepare"],
            ["Progress", "/progress"],
        ]);
        expect(links.filter((a) => a.hasAttribute("aria-current")).map((a) => a.textContent)).toEqual(["Prepare"]);
    });
});

describe("active area", () => {
    it.each([
        ["/tracks", "Learn"],
        ["/tracks/example", "Learn"],
        ["/lessons/example", "Learn"],
        ["/practice", "Practice"],
        ["/practice/example", "Practice"],
        ["/problems/example", "Learn"],
        ["/knowledge", "Learn"],
        ["/knowledge/example", "Learn"],
        ["/learn", "Learn"],
        ["/progress", "Progress"],
    ])("marks only %s's area as the current page", (pathname, label) => {
        mocks.pathname = pathname;
        render(<Header />);
        const current = within(primary()).getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
        expect(current.map((a) => [a.textContent, a.getAttribute("aria-current")])).toEqual([[label, "page"]]);
    });

    it("marks Home on the homepage exactly", () => {
        mocks.pathname = "/";
        render(<Header />);
        const current = within(primary()).getAllByRole("link").filter((a) => a.getAttribute("aria-current"));
        expect(current.map((a) => a.textContent)).toEqual(["Home"]);
    });

    it.each(["/login", "/signup", "/demo", "/not-a-route", "/pricing"])("marks nothing on %s", (pathname) => {
        mocks.pathname = pathname;
        render(<Header />);
        expect(within(primary()).getAllByRole("link").filter((a) => a.hasAttribute("aria-current"))).toEqual([]);
    });
});

describe("account", () => {
    it("signed out: one quiet Sign in link and no sign-up pair or account menu", () => {
        render(<Header />);
        expect(within(banner()).getByRole("link", { name: "Sign in" })).toHaveAttribute("href", "/login");
        expect(within(banner()).queryByRole("link", { name: /sign up|log in|login|get started/i })).toBeNull();
        expect(within(banner()).queryByRole("button", { name: "Account menu" })).toBeNull();
    });

    it("reserves the slot without showing either state while auth resolves", () => {
        mocks.auth = { user: null, loading: true };
        render(<Header />);
        expect(within(banner()).queryByRole("link", { name: "Sign in" })).toBeNull();
        expect(within(banner()).queryByRole("button", { name: "Account menu" })).toBeNull();
    });

    it("signed in: shows initials, then email, Tracks and Log out from the keyboard", () => {
        signedIn({ email: "ada.lovelace@example.com", user_metadata: { full_name: "Ada Lovelace" } });
        render(<Header />);
        expect(within(banner()).queryByRole("link", { name: "Sign in" })).toBeNull();

        const trigger = within(banner()).getByRole("button", { name: "Account menu" });
        expect(trigger).toHaveTextContent("AL");
        fireEvent.keyDown(trigger, { key: "Enter" });

        const menu = screen.getByRole("menu");
        expect(within(menu).getByText("ada.lovelace@example.com")).toBeInTheDocument();
        expect(within(menu).getByRole("menuitem", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
        expect(within(menu).getByRole("menuitem", { name: "Log out" })).toBeInTheDocument();
    });

    it("falls back to the email initial", () => {
        signedIn({ email: "grace@example.com" });
        render(<Header />);
        expect(within(banner()).getByRole("button", { name: "Account menu" })).toHaveTextContent("G");
    });

    it("Log out signs out through Supabase, then returns home and refreshes", async () => {
        signedIn({ email: "grace@example.com" });
        render(<Header />);
        fireEvent.keyDown(within(banner()).getByRole("button", { name: "Account menu" }), { key: "Enter" });
        fireEvent.click(screen.getByRole("menuitem", { name: "Log out" }));

        await waitFor(() => expect(mocks.refresh).toHaveBeenCalledTimes(1));
        expect(mocks.signOut).toHaveBeenCalledTimes(1);
        expect(mocks.push).toHaveBeenCalledWith("/");
    });

    it("Log out waits for a page holding unsaved work, and does nothing when that page says no", async () => {
        signedIn({ email: "grace@example.com" });
        const guard = vi.fn().mockResolvedValue(false);
        const release = registerLeaveGuard(guard);
        render(<Header />);
        fireEvent.keyDown(within(banner()).getByRole("button", { name: "Account menu" }), { key: "Enter" });
        fireEvent.click(screen.getByRole("menuitem", { name: "Log out" }));

        await waitFor(() => expect(guard).toHaveBeenCalledTimes(1));
        expect(mocks.signOut).not.toHaveBeenCalled();
        expect(mocks.push).not.toHaveBeenCalled();
        release();
    });
});
