import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { HomeContent } from "@/app/HomeContent";
import { TRACKS_ENTRY } from "@/lib/primary-navigation";
import { Footer } from "./Footer";
import { Header } from "./Header";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), usePathname: () => "/", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const hrefs = () => screen.getAllByRole("link").map((a) => a.getAttribute("href"));

describe("public navigation", () => {
    it("header links go to Home, Learn, Practice and Progress, Premium and sign-in only (owner decision 2026-12-26, spec §5.6)", () => {
        render(<Header />);
        const links = hrefs();
        expect(links).toEqual(expect.arrayContaining(["/", "/tracks", "/practice", "/progress"]));
        expect(links).not.toEqual(expect.arrayContaining(["/#faq"]));
        for (const href of links) expect(["/", "/tracks", "/practice", "/progress", "/pricing", "/login"]).toContain(href);
    });

    it("the Learn link opens the same place in the header and the mobile menu, and Tracks stays one step away from the homepage actions", () => {
        render(<><Header /><HomeContent tracks={{ status: "empty" }} freeChapterHref={null} /></>);
        const header = within(screen.getByRole("banner"));
        const desktopLinks = [...header.getByRole("navigation", { name: "Primary" }).querySelectorAll("a[href]")];
        expect(desktopLinks.map((a) => a.textContent)).toContain("Learn");
        expect(desktopLinks.find((a) => a.textContent === "Learn")).toHaveAttribute("href", "/tracks");
        const home = within(screen.getByRole("main")); // read before the open menu hides the page from the role tree
        const homeTargets = [...home.getAllByRole("link", { name: /^(Browse Tracks|Start Learning)$/ })];
        fireEvent.click(header.getByRole("button", { name: "Menu" }));
        const mobile = within(screen.getByRole("dialog")).getByRole("link", { name: "Learn" });
        expect(mobile).toHaveAttribute("href", "/tracks");
        expect(new Set(homeTargets.map((a) => a.getAttribute("href")))).toEqual(new Set([TRACKS_ENTRY]));
        expect(TRACKS_ENTRY).toBe("/tracks");
    });

    it("header sends Premium to the /pricing page, never to a purchase route; Pricing itself left the header for the footer", () => {
        render(<Header />);
        expect(screen.getByRole("link", { name: "Premium" })).toHaveAttribute("href", "/pricing");
        expect(screen.queryByRole("link", { name: "Pricing" })).toBeNull();
        expect(hrefs().filter((h) => /checkout|billing|purchase|subscribe|stripe|payment/i.test(h ?? ""))).toEqual([]);
    });

    it("footer links are real routes and expose no dead placeholders", () => {
        render(<Footer />);
        expect(hrefs()).toEqual(["/", "/", "/tracks", "/practice", "/progress", "/pricing", "/#faq", "/help", "/about", "/how-ai-works", "/privacy"]);
        // The one legal link is the real Privacy & AI Use route (P7-T35); P7 has no Terms of Service page.
        expect(screen.getByRole("link", { name: "Privacy & AI Use" })).toHaveAttribute("href", "/privacy");
        expect(screen.queryByText(/blog|newsletter|about us|terms/i)).toBeNull();
    });
});
