import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LessonReaderFrame } from "@/components/lesson/LessonReaderFrame";
import type { TrackSidebarOutline } from "@/lib/catalog/outline";
import { forgetWrittenReaderPrefs } from "@/lib/reader/readerPrefs";
import { ReaderShell, type ReaderShellProps } from "./ReaderShell";

// FE-3 §7.3, §7.3.1: the Reading menu, the remembered preference and Focus.
vi.mock("next/navigation", () => ({ usePathname: () => "/lessons/a", useRouter: () => ({ push: vi.fn() }) }));

const OUTLINE: TrackSidebarOutline = {
   title: "Home Track",
   href: "/tracks/genai-system-design",
   groups: [{ key: "m1", number: 1, title: "First", current: true, entries: [{ id: "lesson.a", title: "A", href: "/lessons/a", type: "lesson", kind: null, access: "free", current: true }] }],
};
const CONTENTS = [
   { id: "one", level: 2 as const, text: "One" },
   { id: "two", level: 2 as const, text: "Two" },
];

/** A window 1440 px wide, or 390 px for a phone. */
const viewport = (width: number) =>
   vi.stubGlobal("matchMedia", (query: string) => ({
      matches: width >= Number(/min-width: (\d+)px/.exec(query)?.[1] ?? Infinity),
      addEventListener: () => {},
      removeEventListener: () => {},
   }));

const shell = (more: Partial<ReaderShellProps> = {}) => (
   <ReaderShell access="readable" surface="paper" outline={OUTLINE} columns contents={CONTENTS} tools={<p>Tool</p>} {...more}>
      <LessonReaderFrame chapters={2}>
         <div data-catalog-body="">
            <h2 id="one">One</h2>
            <h2 id="two">Two</h2>
         </div>
         <label>
            Note
            <textarea />
         </label>
      </LessonReaderFrame>
   </ReaderShell>
);
const reader = () => document.querySelector("[data-reader]")!;
const column = () => document.querySelector("[data-lesson-reader]")!;
const menu = () => screen.getByRole("button", { name: "Reading preferences" });
const openMenu = () => fireEvent.click(menu());
const focusButton = () => screen.getByRole("button", { name: "Focus" });
const cookie = () => document.cookie;

beforeEach(() => viewport(1440));
afterEach(() => {
   vi.unstubAllGlobals();
   forgetWrittenReaderPrefs();
   document.cookie = "in_reader_prefs=; Path=/; Max-Age=0";
});

describe("the tab bar exception (owner decision 2026-12-27)", () => {
   it("Read suppresses the phone tab bar and Study releases it", async () => {
      const view = render(shell());
      expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(false);
      // The radios live behind the Reading preferences control.
      fireEvent.click(screen.getByRole("button", { name: "Reading preferences" }));
      fireEvent.click(await screen.findByRole("radio", { name: "Read" }));
      await vi.waitFor(() => expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(true));
      fireEvent.click(screen.getByRole("radio", { name: "Study" }));
      await vi.waitFor(() => expect(document.documentElement.hasAttribute("data-tab-bar-suppressed")).toBe(false));
      view.unmount();
   });
});

describe("the reading preference", () => {
   it("writes nothing on view, on opening the menu or on Focus", () => {
      render(shell());
      openMenu();
      fireEvent.click(screen.getByRole("radio", { name: "Study" }));
      fireEvent.click(focusButton());
      expect(cookie()).toBe("");
   });

   it("stores a mode change as auto, then a chosen size, and keeps the size across Study and back", () => {
      render(shell());
      openMenu();
      expect(screen.queryByRole("radiogroup", { name: "Text size" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("radio", { name: "Read" }));
      expect(cookie()).toBe("in_reader_prefs=v1.read.auto.auto");
      const sizes = screen.getByRole("radiogroup", { name: "Text size" });
      expect(within(sizes).getByRole("radio", { name: "Standard text" })).toHaveAttribute("aria-checked", "true");
      expect(column()).not.toHaveAttribute("data-read-size");
      fireEvent.keyDown(within(sizes).getByRole("radio", { name: "Standard text" }), { key: "ArrowRight" });
      expect(within(sizes).getByRole("radio", { name: "Larger text" })).toHaveFocus();
      expect(column()).toHaveAttribute("data-read-size", "21.5");
      expect(cookie()).toBe("in_reader_prefs=v1.read.21.5.auto");
      fireEvent.click(screen.getByRole("radio", { name: "Study" }));
      expect(cookie()).toBe("in_reader_prefs=v1.study.21.5.auto");
      expect(column()).not.toHaveAttribute("data-read-size");
   });

   it("starts from what the server read", () => {
      render(shell({ prefs: { mode: "read", chosenSize: 17.5, sidebar: null } }));
      expect(reader()).toHaveAttribute("data-reader-mode", "read");
      expect(column()).toHaveAttribute("data-read-size", "17.5");
   });

   it("offers no text size on a Problem, and keeps the remembered one when the mode changes there", () => {
      render(shell({ surface: "desk", prefs: { mode: "read", chosenSize: 19.5, sidebar: null } }));
      openMenu();
      expect(screen.queryByRole("radiogroup", { name: "Text size" })).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole("radio", { name: "Study" }));
      expect(cookie()).toBe("in_reader_prefs=v1.study.19.5.auto");
   });

   it("closes the menu on Escape, returning focus, and on a press outside", () => {
      render(shell());
      openMenu();
      expect(menu()).toHaveAttribute("aria-expanded", "true");
      fireEvent.keyDown(screen.getByRole("radio", { name: "Study" }), { key: "Escape" });
      expect(menu()).toHaveAttribute("aria-expanded", "false");
      expect(menu()).toHaveFocus();
      openMenu();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole("radiogroup", { name: "Reading mode" })).not.toBeInTheDocument();
   });
});

describe("Focus", () => {
   it("collapses the panel and drops On this page and the tools, then returns to what was there, changing no preference", () => {
      render(shell());
      expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
      expect(screen.getByRole("complementary", { name: "Study tools" })).toBeInTheDocument();
      fireEvent.click(focusButton());
      expect(focusButton()).toHaveAttribute("aria-pressed", "true");
      expect(reader()).toHaveAttribute("data-reader-sidebar-state", "closed");
      expect(reader()).toHaveAttribute("data-reader-mode", "study");
      expect(document.documentElement).toHaveAttribute("data-reader-focus");
      expect(screen.queryByRole("navigation", { name: "On this page" })).not.toBeInTheDocument();
      expect(screen.queryByRole("complementary", { name: "Study tools" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /Track sidebar/ })).not.toBeInTheDocument();
      fireEvent.click(focusButton());
      expect(reader()).toHaveAttribute("data-reader-sidebar-state", "auto");
      expect(document.documentElement).not.toHaveAttribute("data-reader-focus");
      expect(screen.getByRole("navigation", { name: "On this page" })).toBeInTheDocument();
   });

   it("leaves on Escape, but not from a text field or while something else is open", () => {
      render(shell());
      fireEvent.click(focusButton());
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Note" }), { key: "Escape" });
      openMenu();
      fireEvent.keyDown(screen.getByRole("radio", { name: "Study" }), { key: "Escape" });
      expect(focusButton()).toHaveAttribute("aria-pressed", "true");
      act(() => void fireEvent.keyDown(document.body, { key: "Escape" }));
      expect(focusButton()).toHaveAttribute("aria-pressed", "false");
   });

   it("has no effect below 768 px", () => {
      viewport(390);
      render(shell());
      fireEvent.click(focusButton());
      expect(document.documentElement).not.toHaveAttribute("data-reader-focus");
   });
});

describe("reading position", () => {
   it("lists the headings and states the chapter, from 1280 px and in the phone's chapter bar", () => {
      render(shell());
      const toc = screen.getByRole("navigation", { name: "On this page" });
      expect(within(toc).getAllByRole("link").map((link) => link.getAttribute("href"))).toEqual(["#one", "#two"]);
      expect(toc).toHaveTextContent("Reading position: chapter 1 of 2");
      // The phone bar shares the step bar's model (FE-3L R4): above the first heading no chapter is current.
      expect(screen.getByRole("img", { name: "Before chapter 1 of 2" })).toBeInTheDocument();
      expect(toc.querySelector("progress, [role='progressbar']")).toBeNull();
   });

   it.each(["study", "read"] as const)("keeps a long list inside the window, scrolling on its own, in %s mode", (mode) => {
      render(shell({ prefs: { mode, chosenSize: null, sidebar: null } }));
      expect(screen.getByRole("navigation", { name: "On this page" }).parentElement).toHaveClass("xl:max-h-[calc(100vh-8rem)]", "xl:overflow-y-auto");
   });

   it("is absent without the columns layout, as on a Knowledge page", () => {
      render(shell({ columns: false, contents: undefined }));
      expect(screen.queryByRole("navigation", { name: "On this page" })).not.toBeInTheDocument();
      expect(screen.queryByRole("img", { name: /Chapter/ })).not.toBeInTheDocument();
   });
});
