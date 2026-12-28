import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AppShell, MAIN_CONTENT_ID } from "./AppShell";
import { useReaderToolState } from "@/components/reader/readerState";

vi.mock("next/navigation", () => ({ usePathname: () => "/", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/hooks/use-auth", () => ({ useAuth: () => ({ user: null, loading: false }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: vi.fn() }));

const FOCUSABLE = "a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex='-1'])";

function shell() {
    return render(
        <AppShell>
            <main>
                <h1>Page</h1>
                <a href="/inside">Inside</a>
            </main>
        </AppShell>
    );
}

describe("skip link", () => {
    it("passes the Track bar: with one on the page it focuses <main> instead", () => {
        render(<AppShell><nav data-track-tabs="">Tracks</nav><main>Body</main></AppShell>);
        const followed = fireEvent.click(screen.getByRole("link", { name: "Skip to content" }));
        expect(followed).toBe(false);
        expect(screen.getByRole("main")).toHaveFocus();
    });

    it("follows its fragment where there is no Track bar", () => {
        render(<AppShell><main>Body</main></AppShell>);
        expect(fireEvent.click(screen.getByRole("link", { name: "Skip to content" }))).toBe(true);
    });

    it("is the first focusable element, ahead of the header", () => {
        const { container } = shell();
        const first = container.querySelector(FOCUSABLE);
        expect(first).toBe(screen.getByRole("link", { name: "Skip to content" }));
        expect(first).toHaveAttribute("href", `#${MAIN_CONTENT_ID}`);
        expect(first!.compareDocumentPosition(screen.getByRole("banner")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });

    it("is hidden until focused", () => {
        shell();
        expect(screen.getByRole("link", { name: "Skip to content" }).className).toMatch(/\bsr-only\b.*\bfocus:not-sr-only\b/);
    });

    it("targets a stable, programmatically focusable wrapper around the page", () => {
        const { container } = shell();
        const target = container.querySelector(`#${MAIN_CONTENT_ID}`) as HTMLElement;
        expect(target).toHaveAttribute("tabindex", "-1");
        expect(target).toContainElement(screen.getByRole("main"));
        expect(target).not.toContainElement(screen.getByRole("banner"));

        target.focus();
        expect(target).toHaveFocus();
    });

    it("adds no <main> landmark of its own", () => {
        const { container } = shell();
        expect(container.querySelectorAll("main, [role='main']")).toHaveLength(1);
        expect(screen.getAllByRole("main")).toHaveLength(1);
    });
});

// P8-T26: the root layout's shell provides the reader's tab-level study-tool store to every page.
function ToolProbe() {
    const [value] = useReaderToolState("probe", "store present");
    return <p>{value}</p>;
}

describe("the reader's study-tool store", () => {
    it("is provided around the pages, so it outlives any one page", () => {
        render(
            <AppShell>
                <ToolProbe />
            </AppShell>
        );
        expect(screen.getByText("store present")).toBeInTheDocument();
    });
});
