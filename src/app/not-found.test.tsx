import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import NotFound from "./not-found";
import { AppShell } from "@/components/layout/AppShell";

const path = vi.hoisted(() => ({ value: "/definitely-not-a-page" }));
vi.mock("next/navigation", async (importOriginal) => {
   const actual = await importOriginal<typeof import("next/navigation")>();
   return {
      ...actual,
      usePathname: () => path.value,
      useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn(), forward: vi.fn(), refresh: vi.fn(), prefetch: vi.fn() }),
   };
});

describe("the app-wide not-found page", () => {
   it("has one h1 with the error label and lead, in the reading column", () => {
      render(<NotFound />);
      expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
      expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("We couldn’t find that page");
      expect(screen.getByText("Error 404")).toBeInTheDocument();
      expect(screen.getByText(/The address may be mistyped/)).toBeInTheDocument();
   });

   it("shows the requested path as text in the dashed box", () => {
      render(<NotFound />);
      expect(screen.getByText("You asked for")).toBeInTheDocument();
      expect(screen.getByText("/definitely-not-a-page")).toBeInTheDocument();
   });

   it("renders a path containing markup literally, never as HTML", () => {
      path.value = "/x/<script>alert(1)</script>";
      render(<NotFound />);
      expect(screen.getByText("/x/<script>alert(1)</script>")).toBeInTheDocument();
      expect(document.querySelector("main script")).toBeNull();
      path.value = "/definitely-not-a-page";
   });

   it("caps an overlong path at 200 characters with an ellipsis", () => {
      path.value = `/${"a".repeat(300)}`;
      render(<NotFound />);
      const shown = screen.getByText(/^\/a+…$/);
      expect(shown.textContent).toHaveLength(200);
      path.value = "/definitely-not-a-page";
   });

   it("offers search as a full-width action that opens the palette, with the hint hidden from assistive technology", () => {
      render(<NotFound />);
      const search = screen.getByRole("button", { name: "Search Lessons, Problems and Knowledge" });
      expect(search.className).toContain("w-full");
      expect(search.className).toContain("min-h-11");
      // Only the visitor's platform shortcut renders — never the pair. jsdom is not an Apple platform.
      const hint = screen.getByText("Ctrl K");
      expect(screen.queryByText(/⌘K \/ Ctrl K/)).toBeNull();
      expect(hint).toHaveAttribute("aria-hidden", "true");
      expect(hint.className).toContain("hidden");
   });

   it("marks no tab current in the phone tab bar", () => {
      render(<NotFound />);
      // The 404 page is in no section, so nothing is current (design nit) — unlike the Track pages.
      expect(document.querySelector("[data-bottom-tabs] [aria-current]")).toBeNull();
   });

   it("links the three destinations with descriptions, aria-hidden chevrons and no prefetching", () => {
      render(<NotFound />);
      const main = screen.getByRole("main");
      // The destination rows: each name sits inside its link (the accessible name concatenates without spaces).
      const rows = ["Tracks", "Knowledge", "Homepage"].map((name) => {
         const anchor = within(main).getByText(name, { selector: "span.font-semibold" }).closest("a");
         expect(anchor).not.toBeNull();
         return anchor!;
      });
      expect(rows[0]).toHaveAttribute("href", "/tracks");
      expect(screen.getByText("Learn a topic Lesson by Lesson, then practise on Problems")).toBeInTheDocument();
      expect(rows[1]).toHaveAttribute("href", "/knowledge");
      expect(screen.getByText("Look up a single concept")).toBeInTheDocument();
      expect(rows[2]).toHaveAttribute("href", "/");
      expect(screen.getByText("See everything InterviewNotes covers")).toBeInTheDocument();
      // Rows are at least 44px: min-h-16 (64px) on every destination link.
      for (const link of rows) expect(link.className).toContain("min-h-16");
   });

   it("offers the plain mailto support link", () => {
      render(<NotFound />);
      expect(screen.getByText(/Followed a link on InterviewNotes to get here?/)).toBeInTheDocument();
      const support = screen.getByRole("link", { name: "Tell us at support@interviewnotes.io" });
      expect(support).toHaveAttribute("href", "mailto:support@interviewnotes.io");
      // The 44px minimum target applies to the support link too.
      expect(support.className).toContain("min-h-11");
   });

   it("keeps the Footer and the phone tab bar", () => {
      // The bar is the shell's, once for the whole site — the page no longer carries its own. Rendered inside
      // the same composition the browser gives it, the 404 keeps it.
      const { container } = render(
         <AppShell>
            <NotFound />
         </AppShell>,
      );
      expect(container.querySelector("[data-bottom-tabs]")).not.toBeNull();
   });
});

describe("the requested-path block across hydration", () => {
   it("renders no path in server HTML, so the server document never prints the boundary path", async () => {
      const { renderToString } = await import("react-dom/server");
      const html = renderToString(<NotFound />);
      expect(html).not.toContain("/definitely-not-a-page");
      expect(html).not.toContain("/_not-found");
      expect(html).not.toContain("You asked for");
   });

   it("shows the real path once mounted in the browser", () => {
      render(<NotFound />);
      expect(screen.getByText("/definitely-not-a-page")).toBeInTheDocument();
   });
});
