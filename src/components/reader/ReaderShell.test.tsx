import type { ReactNode } from "react";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TrackSidebarOutline } from "@/lib/catalog/outline";
import { PRIMARY_NAV } from "@/lib/primary-navigation";
import { PRIVACY_HREF } from "@/lib/privacy";
import { forgetWrittenReaderPrefs } from "@/lib/reader/readerPrefs";
import { readerOrientation } from "@/lib/reader/shellPolicy";
import { ReaderShell } from "./ReaderShell";
import { ReaderToolStoreProvider, useReaderMode, useReaderToolState } from "./readerState";

// The browser auth client's events, driven by the test: `emit(id)` is a session for that user, `emit(null)` a sign-out.
const auth = vi.hoisted(() => {
   const listeners = new Set<(event: string, session: { user: { id: string } } | null) => void>();
   return { listeners, emit: (id: string | null) => listeners.forEach((listener) => listener("SIGNED_IN", id ? { user: { id } } : null)) };
});
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         onAuthStateChange: (listener: (event: string, session: { user: { id: string } } | null) => void) => {
            auth.listeners.add(listener);
            return { data: { subscription: { unsubscribe: () => auth.listeners.delete(listener) } } };
         },
      },
   }),
}));

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: { href: string; prefetch?: boolean; children: ReactNode }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

const OUTLINE: TrackSidebarOutline = {
   title: "Home Track",
   href: "/tracks/home",
   groups: [
      {
         key: "m1",
         number: 1,
         title: "Module one",
         current: true,
         entries: [
            { id: "lesson.a", title: "Lesson A", href: "/lessons/a", type: "lesson", kind: null, access: "free", current: true },
            { id: "lesson.b", title: "Lesson B", href: "/lessons/b", type: "lesson", kind: null, access: "premium", current: false },
         ],
      },
   ],
};

const shell = () => document.querySelector("[data-reader]") as HTMLElement;
const before = (a: Element, b: Element) => expect(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
const page = <main>Page body</main>;

// A viewport for `(min-width: Npx)` queries; `resize` notifies the shell's media subscriptions.
let width = 1024;
const listeners = new Set<() => void>();
function resize(next: number) {
   width = next;
   act(() => listeners.forEach((listener) => listener()));
}
beforeEach(() => {
   width = 1024;
   vi.stubGlobal("matchMedia", (query: string) => ({
      get matches() {
         return width >= Number(/min-width:\s*(\d+)px/.exec(query)?.[1] ?? Infinity);
      },
      addEventListener: (_: string, listener: () => void) => listeners.add(listener),
      removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
   }));
});
afterEach(() => {
   // The mode is remembered on the device (FE-3 §7.3.1): each test starts with no preference.
   forgetWrittenReaderPrefs();
   document.cookie = "in_reader_prefs=; Path=/; Max-Age=0";
   delete document.documentElement.dataset.readerSidebarOverride;
   listeners.clear();
   vi.unstubAllGlobals();
});

/** A stand-in for a T27 study tool: its text lives in the shell's tool state, not in this component. */
function ScratchFixture() {
   const [text, setText] = useReaderToolState("scratch", "");
   return (
      <label>
         Scratch ({useReaderMode()})
         <input value={text} onChange={(event) => setText(event.target.value)} />
      </label>
   );
}

/** The mode radios live in the header's Reading menu (FE-3 §7.3). */
function modeRadio(name: "Study" | "Read") {
   if (!screen.queryByRole("radiogroup", { name: "Reading mode" })) fireEvent.click(screen.getByRole("button", { name: "Reading preferences" }));
   return screen.getByRole("radio", { name });
}

describe("readerOrientation (S-LSN-18, revised 2026-12-25)", () => {
   it("presents the outline the server pass handed it, for either access, and none when there is none", () => {
      // Since the revision a locked Lesson carries orientation built from public reads alone; the shell is not the gate.
      expect(readerOrientation(OUTLINE).outline).toBe(OUTLINE);
      expect(readerOrientation(undefined).outline).toBeNull();
      expect(readerOrientation(null).outline).toBeNull();
   });
});

describe("ReaderShell", () => {
   it("shows a locked page the orientation it is handed, but no reading controls, tools or learner state (S-LSN-18 revised)", () => {
      render(
         <ReaderShell access="locked" surface="paper" outline={OUTLINE} tools={<p>Tool</p>}>
            {page}
         </ReaderShell>
      );
      // The orientation itself is present: the sidebar the Track page's public outline builds.
      expect(screen.getByText("Lesson B")).toBeInTheDocument();
      // Reading controls and study tools stay withheld: the locked page has no body they could act on.
      expect(screen.queryByRole("radiogroup", { name: "Reading mode" })).not.toBeInTheDocument();
      expect(screen.queryByText("Tool")).not.toBeInTheDocument();
      expect(screen.getByText("Page body")).toBeInTheDocument();
   });

   it("shows a locked page no orientation when the server found none (S-LSN-18)", () => {
      render(
         <ReaderShell access="locked" surface="paper" tools={<p>Tool</p>}>
            {page}
         </ReaderShell>
      );
      expect(screen.queryByRole("navigation", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByText("Home Track")).not.toBeInTheDocument();
      expect(screen.queryByText("Lesson B")).not.toBeInTheDocument();
   });

   it("acknowledges a click on the rail's Track overview icon: never prefetched, with the pending hint (P8-RSP-02)", () => {
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      const overview = document.querySelector("[data-reader-rail-icon]") as HTMLElement;
      expect(overview).toHaveAttribute("href", "/tracks/home");
      expect(overview).toHaveAttribute("data-prefetch", "false");
      expect(overview).toHaveClass("relative");
      expect(overview.querySelector('span[aria-hidden="true"]')).not.toBeNull(); // LinkPending, shown only while pending
   });

   it("offers Study/Read on a readable page with no Track and no tools, such as an unplaced Knowledge entry (T26-1)", () => {
      render(
         <ReaderShell access="readable" surface="desk" outline={null}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-surface", "desk");
      fireEvent.click(modeRadio("Read"));
      expect(shell()).toHaveAttribute("data-reader-mode", "read");
      expect(screen.queryByRole("complementary", { name: "Track navigation" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Track contents" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Study tools" })).not.toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveTextContent("Page body");
   });

   it("puts the Track outline in the rail, collapsed by default, and toggles it with one control", () => {
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      const rail = screen.getByRole("complementary", { name: "Track navigation" });
      const toggle = within(rail).getByRole("button", { name: "Expand Track sidebar" });
      expect(toggle).toHaveAttribute("aria-expanded", "false");
      // Never chosen: the responsive auto state, collapsed at this width and expanded by the stylesheet alone
      // where the rail has room — one fold rule for every reader page, never folded by page type (N2).
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "auto");
      const panel = document.getElementById(toggle.getAttribute("aria-controls") ?? "");
      expect(panel).toContainElement(within(rail).getByRole("navigation", { name: "Track contents" }));
      expect(within(rail).getByRole("link", { name: "Lesson A" })).toHaveAttribute("aria-current", "page");
      fireEvent.click(toggle);
      expect(within(rail).getByRole("button", { name: "Collapse Track sidebar" })).toHaveAttribute("aria-expanded", "true");
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
   });

   it("uses the one responsive default on every reader page, which a click overrides", () => {
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "auto");
      fireEvent.click(screen.getByRole("button", { name: "Expand Track sidebar" }));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
   });

   it("reads a stored fold at first paint, open or closed, and stores the explicit choice (N2)", () => {
      const { unmount } = render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "study", chosenSize: null, sidebar: "open" }}>
            {page}
         </ReaderShell>
      );
      // Open from the first render — the server reads the same cookie, so nothing moves after paint.
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
      unmount();
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "study", chosenSize: null, sidebar: "closed" }}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      fireEvent.click(screen.getByRole("button", { name: "Expand Track sidebar" }));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
      expect(document.cookie).toContain("in_reader_prefs=v1.study.auto.open");
      fireEvent.click(screen.getByRole("button", { name: "Collapse Track sidebar" }));
      expect(document.cookie).toContain("in_reader_prefs=v1.study.auto.closed");
   });

   it("reports the sidebar closed on a page without a Track even when an open fold is stored", () => {
      // A Problem not placed in any Track renders no sidebar; the stored fold then has nothing to act on, and
      // no rule keyed on the open state — the practice-rail placement among them — may fire.
      render(
         <ReaderShell access="readable" surface="paper" prefs={{ mode: "study", chosenSize: null, sidebar: "open" }}>
            {page}
         </ReaderShell>
      );
      expect(screen.queryByRole("complementary", { name: "Track navigation" })).not.toBeInTheDocument();
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
   });

   it("adopts the pre-paint record on a statically rendered page, and a later mode write keeps the fold (N2)", () => {
      // A static page is served with the default preference; the root layout's inline script has already
      // recorded the stored fold on <html> before the first paint.
      document.documentElement.dataset.readerSidebarOverride = "closed";
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      // The adoption lands in the preference, so a mode write carries the fold instead of erasing it —
      // and nothing rewrote the cookie just to adopt it.
      fireEvent.click(modeRadio("Read"));
      expect(document.cookie).toContain("in_reader_prefs=v1.read.auto.closed");
   });

   it("adopts a stored open the same way", () => {
      document.documentElement.dataset.readerSidebarOverride = "open";
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
   });

   it("keeps the stored mode and text size when a statically rendered page writes only the fold", () => {
      // A static page is served the default preference whatever the cookie holds: the mode and size in
      // its state are defaults, so the fold write must merge the live cookie rather than erase them.
      document.cookie = "in_reader_prefs=v1.read.21.5.auto; Path=/";
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      fireEvent.click(screen.getByRole("button", { name: "Expand Track sidebar" }));
      expect(document.cookie).toContain("in_reader_prefs=v1.read.21.5.open");
   });

   it("uses the one responsive default at every width on every layout, never by page type (N2)", () => {
      // 1366 px is between the two breakpoints the layouts used before the unification: the rail opens here.
      width = 1366;
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      expect(screen.getByRole("button", { name: "Collapse Track sidebar" })).toHaveAttribute("aria-expanded", "true");
   });

   it("keeps the stored text size when a mode change is written on a statically rendered page", () => {
      // No control writes a value it did not change: the mode write merges the live cookie's size and fold.
      document.cookie = "in_reader_prefs=v1.study.21.5.auto; Path=/";
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      fireEvent.click(modeRadio("Read"));
      expect(document.cookie).toContain("in_reader_prefs=v1.read.21.5.auto");
   });

   it("keeps a stored fold across a mode change, which collapses the rail only for the moment", () => {
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "study", chosenSize: null, sidebar: "open" }}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
      fireEvent.click(modeRadio("Read"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      // The mode write carries the stored fold with it rather than dropping it.
      expect(document.cookie).toContain("in_reader_prefs=v1.read.auto.open");
   });

   it("returns to a stored closed fold on the way back to Study, using the default only when nothing is stored", () => {
      width = 1440;
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "study", chosenSize: null, sidebar: "closed" }}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      fireEvent.click(modeRadio("Read"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      fireEvent.click(modeRadio("Study"));
      // The stored fold wins over the wide-screen default: the rail stays closed.
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
   });

   it("returns to the responsive default on the way back to Study when no fold is stored", () => {
      width = 1440;
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "study", chosenSize: null, sidebar: null }}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "auto");
      fireEvent.click(modeRadio("Read"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      fireEvent.click(modeRadio("Study"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "auto");
   });

   it("starts folded on a reload in Read even with a stored open fold, as when Read is chosen", () => {
      width = 1440;
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} prefs={{ mode: "read", chosenSize: null, sidebar: "open" }}>
            {page}
         </ReaderShell>
      );
      expect(shell()).toHaveAttribute("data-reader-mode", "read");
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      // The stored fold is not erased: it is still there for the return to Study.
      fireEvent.click(modeRadio("Study"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "open");
   });

   it("switches Study and Read as a radio group; Read collapses the sidebar and hides the study tools", () => {
      width = 1280;
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE} tools={<p>Margin tools</p>}>
            {page}
         </ReaderShell>
      );
      const study = modeRadio("Study");
      expect(study).toHaveAttribute("aria-checked", "true");
      expect(screen.getByRole("complementary", { name: "Study tools" })).toHaveTextContent("Margin tools");
      fireEvent.keyDown(study, { key: "ArrowRight" });
      const read = modeRadio("Read");
      expect(read).toHaveAttribute("aria-checked", "true");
      expect(read).toHaveFocus();
      expect(shell()).toHaveAttribute("data-reader-mode", "read");
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "closed");
      expect(screen.queryByRole("complementary", { name: "Study tools" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Study tools" })).not.toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveTextContent("Page body");
      fireEvent.click(modeRadio("Study"));
      expect(shell()).toHaveAttribute("data-reader-sidebar-state", "auto");
   });

   it("opens the Track sheet below 768 px as a modal with the same outline, and makes the page inert while open", () => {
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      const opener = screen.getByRole("button", { name: "Track contents" });
      expect(opener.parentElement).toHaveClass("md:hidden");
      fireEvent.click(opener);
      const sheet = screen.getByRole("dialog", { name: "Home Track" });
      expect(within(sheet).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["/tracks/home", "/lessons/a", "/lessons/b", "/tracks/home"]);
      expect(shell().closest("[inert]")).not.toBeNull();
      fireEvent.keyDown(sheet, { key: "Escape" });
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.querySelector("[inert]")).toBeNull();
   });

   it("offers the page's study tools in a sheet below 1280 px, and none when the page supplies none", () => {
      const { unmount } = render(
         <ReaderShell access="readable" surface="paper" tools={<p>Margin tools</p>}>
            {page}
         </ReaderShell>
      );
      fireEvent.click(screen.getByRole("button", { name: "Study tools" }));
      expect(screen.getByRole("dialog", { name: "Study tools" })).toHaveTextContent("Margin tools");
      unmount();
      render(
         <ReaderShell access="readable" surface="paper" outline={OUTLINE}>
            {page}
         </ReaderShell>
      );
      expect(screen.queryByRole("button", { name: "Study tools" })).not.toBeInTheDocument();
   });

   it("keeps a tool's state through Study → Read → Study, with the tool unmounted while reading (T26-2)", () => {
      width = 1280;
      render(
         <ReaderShell access="readable" surface="paper" tools={<ScratchFixture />}>
            {page}
         </ReaderShell>,
         { wrapper: ReaderToolStoreProvider }
      );
      fireEvent.change(screen.getByRole("textbox", { name: /Scratch/ }), { target: { value: "kv cache note" } });
      fireEvent.click(modeRadio("Read"));
      expect(screen.queryByRole("textbox", { name: /Scratch/ })).not.toBeInTheDocument();
      fireEvent.click(modeRadio("Study"));
      expect(screen.getByRole("textbox", { name: "Scratch (study)" })).toHaveValue("kv cache note");
   });

   it("mounts the tools in one place at a time and keeps their state between the margin and the sheet (T26-2)", () => {
      width = 1280;
      render(
         <ReaderShell access="readable" surface="paper" tools={<ScratchFixture />}>
            {page}
         </ReaderShell>,
         { wrapper: ReaderToolStoreProvider }
      );
      expect(screen.queryByRole("button", { name: "Study tools" })).not.toBeInTheDocument();
      fireEvent.change(screen.getByRole("textbox", { name: /Scratch/ }), { target: { value: "pinned table" } });

      resize(390);
      expect(screen.queryByRole("complementary", { name: "Study tools" })).not.toBeInTheDocument();
      expect(screen.queryAllByRole("textbox", { hidden: true })).toHaveLength(0);
      fireEvent.click(screen.getByRole("button", { name: "Study tools" }));
      const sheet = screen.getByRole("dialog", { name: "Study tools" });
      expect(within(sheet).getByRole("textbox", { name: /Scratch/ })).toHaveValue("pinned table");
      fireEvent.change(within(sheet).getByRole("textbox", { name: /Scratch/ }), { target: { value: "pinned table, edited" } });

      resize(1440);
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(document.querySelector("[inert]")).toBeNull();
      expect(screen.getAllByRole("textbox", { hidden: true })).toHaveLength(1);
      expect(screen.getByRole("complementary", { name: "Study tools" })).toContainElement(screen.getByRole("textbox", { name: /Scratch/ }));
      expect(screen.getByRole("textbox", { name: /Scratch/ })).toHaveValue("pinned table, edited");
   });

   it("keeps tool state across reader page transitions under the root layout's store, and clears it on reload and on a session change", () => {
      width = 1280;
      // One reader page as App Router renders it under the persistent root layout: a new page is a new shell (the key).
      const at = (route: string, surface: "paper" | "desk" = "paper") => (
         <ReaderToolStoreProvider>
            <ReaderShell key={route} access="readable" surface={surface} tools={<ScratchFixture />}>
               <main>{route}</main>
            </ReaderShell>
         </ReaderToolStoreProvider>
      );
      const scratch = () => screen.getByRole("textbox", { name: /Scratch/ });
      const { rerender, unmount } = render(at("/lessons/a"));
      act(() => auth.emit("user-1"));
      fireEvent.change(scratch(), { target: { value: "kv cache note" } });
      fireEvent.click(modeRadio("Read"));

      rerender(at("/knowledge/b"));
      expect(screen.getByRole("main")).toHaveTextContent("/knowledge/b");
      // The mode is remembered on the device (FE-3 §7.3.1), so the next page opens in Read.
      expect(shell()).toHaveAttribute("data-reader-mode", "read");
      fireEvent.click(modeRadio("Study"));
      expect(scratch()).toHaveValue("kv cache note");

      rerender(
         <ReaderToolStoreProvider>
            <main>/pricing</main>
         </ReaderToolStoreProvider>
      );
      rerender(at("/problems/c", "desk"));
      expect(scratch()).toHaveValue("kv cache note");

      act(() => auth.emit("user-2"));
      expect(scratch()).toHaveValue("");
      fireEvent.change(scratch(), { target: { value: "second user's note" } });
      act(() => auth.emit(null));
      expect(scratch()).toHaveValue("");
      fireEvent.change(scratch(), { target: { value: "signed-out note" } });

      unmount();
      render(at("/problems/c", "desk"));
      expect(scratch()).toHaveValue("");
   });

   it("ends every reader page, readable or locked, with the one site footer and its real destinations (T26-3)", () => {
      for (const access of ["readable", "locked"] as const) {
         const { unmount } = render(
            <ReaderShell access={access} surface="paper" outline={OUTLINE}>
               {page}
            </ReaderShell>
         );
         const footers = screen.getAllByRole("contentinfo");
         expect(footers).toHaveLength(1);
         expect(shell()).toContainElement(footers[0]);
         before(screen.getByRole("main"), footers[0]);
         expect(within(footers[0]).getByRole("link", { name: "Privacy & AI Use" })).toHaveAttribute("href", PRIVACY_HREF);
         const explore = PRIMARY_NAV.map(({ label, href }) => [label, within(footers[0]).getByRole("link", { name: label }).getAttribute("href"), href]);
         explore.forEach(([, actual, expected]) => expect(actual).toBe(expected));
         expect(within(footers[0]).queryByRole("link", { name: /Home Track|Lesson/ })).not.toBeInTheDocument();
         unmount();
      }
   });
});
