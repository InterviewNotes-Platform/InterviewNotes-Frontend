import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetSearchIndex } from "@/lib/search/indexClient";
import type { SearchIndex, SearchRow } from "@/lib/search/searchIndex";
import { openSearch } from "./openSearch";
import { SearchEntry } from "./SearchEntry";

const nav = vi.hoisted(() => ({ pathname: "/", push: vi.fn() }));
vi.mock("next/navigation", () => ({ usePathname: () => nav.pathname, useRouter: () => ({ push: nav.push }) }));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { default: ({ prefetch, ...props }: React.ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

type Listener = (event: string, session: { user: { id: string } } | null) => void;
const learner = vi.hoisted(() => ({ client: null as null | { getRecent: () => Promise<unknown> }, listeners: new Set<Listener>() }));
vi.mock("@/lib/prep-flag", () => ({ prepEnabled: () => true, prepApiUrl: () => "https://api.example.test" }));
vi.mock("@/components/prepare/stories/useStoryClient", () => ({ useStoryClient: () => learner.client }));
vi.mock("@/components/prepare/reader/itemStateAvailable", () => ({ itemStateAvailable: async () => true }));
vi.mock("@/lib/supabase/client", () => ({
   createClient: () => ({
      auth: {
         onAuthStateChange: (listener: Listener) => {
            learner.listeners.add(listener);
            return { data: { subscription: { unsubscribe: () => learner.listeners.delete(listener) } } };
         },
      },
   }),
}));
const signedInAs = (id: string | null) => act(() => learner.listeners.forEach((listener) => listener("SIGNED_IN", id ? { user: { id } } : null)));

const row = (id: string, title: string, over: Partial<SearchRow> = {}): SearchRow => {
   const [type, slug] = id.split(".");
   return { content_id: id, type: type as SearchRow["type"], slug, title, summary: "", tags: [], access: "free", href: `/${type}s/${slug}`, placements: [], ...over };
};
const placed = (track_slug: string, track_title: string, primary: boolean) => ({ track_slug, track_title, module_key: "m2", module_title: "Two", primary });
const INDEX: SearchIndex = {
   items: [
      row("lesson.cache", "Cache design", { placements: [placed("genai-system-design", "GenAI System Design", true), placed("ml-and-ai-coding", "ML and AI Coding", false)] }),
      row("knowledge.caching", "Caching basics"),
      row("problem.cache", "Design a cache", { access: "premium" }),
      row("lesson.other", "Other topic"),
   ],
   tracks: ["genai-system-design", "ml-and-ai-coding"].map((slug) => ({
      slug,
      title: slug === "genai-system-design" ? "GenAI System Design" : "ML and AI Coding",
      modules: [
         { key: "m1", title: "One", items: [] },
         { key: "m2", title: "Two", items: ["lesson.cache"] },
      ],
   })),
};

const fetchIndex = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeAll(async () => {
   await import("./SearchPalette");
});
beforeEach(() => {
   nav.pathname = "/";
   nav.push.mockReset();
   fetchIndex.mockReset().mockImplementation(async () => json(INDEX));
   vi.stubGlobal("fetch", fetchIndex);
   forgetSearchIndex();
   learner.client = null;
});
afterEach(() => vi.unstubAllGlobals());

const trigger = () => screen.getByRole("button", { name: "Search the library", hidden: true });
const input = () => screen.getByRole("combobox", { name: "Search the library" });
const options = () => screen.queryAllByRole("option");
const type = (value: string) => fireEvent.change(input(), { target: { value } });
const press = (key: string, more: Record<string, boolean> = {}) => fireEvent.keyDown(input(), { key, ...more });

async function open() {
   render(<SearchEntry />);
   trigger().focus();
   fireEvent.click(trigger());
   await screen.findByRole("combobox", { name: "Search the library" });
   await screen.findByRole("listbox");
}

describe("search palette", () => {
   it("reads nothing until it is opened, then once for the tab", async () => {
      render(<SearchEntry />);
      expect(fetchIndex).not.toHaveBeenCalled();
      fireEvent.keyDown(window, { key: "k", metaKey: true });
      await screen.findByRole("listbox");
      expect(input()).toHaveFocus();
      press("Escape");
      await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
      fireEvent.keyDown(window, { key: "K", ctrlKey: true });
      await screen.findByRole("listbox");
      expect(fetchIndex).toHaveBeenCalledTimes(1);
      expect(fetchIndex).toHaveBeenCalledWith("/api/search-index");
   });

   it("stays usable when ⌘K is pressed again while it is open", async () => {
      await open();
      const close = screen.getByRole("button", { name: "Close" });
      close.focus();
      fireEvent.keyDown(close, { key: "k", metaKey: true });
      expect(screen.getByRole("dialog").closest("[inert]")).toBeNull();
      press("Escape");
      await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
      expect(document.querySelector("[inert]")).toBeNull();
   });

   it("closes when the page under it changes, however it was left", async () => {
      const view = render(<SearchEntry />);
      fireEvent.click(trigger());
      await screen.findByRole("listbox");
      nav.pathname = "/lessons/cache";
      view.rerender(<SearchEntry />);
      await waitFor(() => expect(screen.queryByRole("combobox")).not.toBeInTheDocument());
      expect(document.querySelector("[inert]")).toBeNull();
   });

   it("takes recent visits down when the session ends in another tab", async () => {
      const getRecent = vi.fn().mockResolvedValue({ status: "ok", data: { items: [{ content_id: "lesson.other" }] } });
      learner.client = { getRecent };
      await open();
      signedInAs("ada");
      expect(await screen.findByText("Recently visited")).toBeInTheDocument();

      getRecent.mockResolvedValue({ status: "unauthenticated" });
      signedInAs(null);
      expect(screen.queryByText("Recently visited")).not.toBeInTheDocument();
      expect(screen.queryByRole("option", { name: /Other topic/ })).not.toBeInTheDocument();
   });

   it("leaves an input method's Enter to the input method", async () => {
      await open();
      type("cache");
      fireEvent.keyDown(input(), { key: "Enter", isComposing: true });
      expect(nav.push).not.toHaveBeenCalled();
      expect(input()).toBeInTheDocument();
   });

   it("leaves ⌘K alone inside a field", () => {
      render(
         <>
            <textarea aria-label="Note" />
            <SearchEntry />
         </>
      );
      fireEvent.keyDown(screen.getByRole("textbox", { name: "Note" }), { key: "k", metaKey: true });
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
   });

   it("opens from another entry point, and Escape returns focus to the opener", async () => {
      render(
         <>
            <button type="button">Elsewhere</button>
            <SearchEntry />
         </>
      );
      const elsewhere = screen.getByRole("button", { name: "Elsewhere" });
      elsewhere.focus();
      act(() => openSearch());
      await screen.findByRole("listbox");
      expect(elsewhere.closest("[inert]")).not.toBeNull();
      press("Escape");
      await waitFor(() => expect(elsewhere).toHaveFocus());
      expect(elsewhere.closest("[inert]")).toBeNull();
   });

   it("starts with the Tracks, none chosen, and groups results as Knowledge, Lessons, Problems", async () => {
      await open();
      expect(screen.getByRole("group", { name: "Tracks" })).toBeInTheDocument();
      expect(options().map((o) => o.getAttribute("href"))).toEqual(["/tracks/genai-system-design", "/tracks/ml-and-ai-coding"]);
      expect(input()).not.toHaveAttribute("aria-activedescendant");
      type("cach");
      expect(within(screen.getByRole("listbox")).getAllByRole("group").map((g) => g.getAttribute("aria-labelledby") && g.firstElementChild!.textContent)).toEqual(["Knowledge", "Lessons", "Problems"]);
      expect(options().map((o) => o.getAttribute("href"))).toEqual(["/knowledges/caching", "/lessons/cache", "/problems/cache"]);
      expect(options()[1]).toHaveTextContent("GenAI System Design · Module 2 · Lesson");
      expect(options()[2]).toHaveTextContent("Premium");
      expect(options()[2]).toHaveTextContent(/Problem$|ProblemPremium/);
   });

   it("moves with the arrows, Home and End, and opens with Enter", async () => {
      await open();
      type("cach");
      const active = () => document.getElementById(input().getAttribute("aria-activedescendant")!);
      expect(active()).toBe(options()[0]);
      press("ArrowUp");
      expect(active()).toBe(options()[2]);
      press("ArrowDown");
      expect(active()).toBe(options()[0]);
      press("End");
      expect(active()).toBe(options()[2]);
      press("Home");
      press("ArrowDown");
      expect(active()).toHaveAttribute("aria-selected", "true");
      press("Enter");
      await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/lessons/cache"));
      expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
   });

   it("opens a new tab with ⌘Enter and stays open", async () => {
      const opened = vi.spyOn(window, "open").mockReturnValue(null);
      await open();
      type("cach");
      press("Enter", { metaKey: true });
      expect(opened).toHaveBeenCalledWith("/knowledges/caching", "_blank", "noopener,noreferrer");
      expect(nav.push).not.toHaveBeenCalled();
      expect(input()).toBeInTheDocument();
      opened.mockRestore();
   });

   it("filters by kind, and by this Track using any placement", async () => {
      nav.pathname = "/tracks/ml-and-ai-coding";
      await open();
      type("cach");
      fireEvent.click(screen.getByRole("button", { name: "Lessons" }));
      expect(options()).toHaveLength(1);
      expect(screen.getByRole("button", { name: "Lessons" })).toHaveAttribute("aria-pressed", "true");
      fireEvent.click(screen.getByRole("button", { name: "All" }));
      fireEvent.click(screen.getByRole("button", { name: "This Track only" }));
      expect(options()).toHaveLength(1);
      expect(options()[0]).toHaveTextContent("ML and AI Coding · Module 2 · Lesson");
   });

   it("offers This Track only from a Lesson's home Track, and not elsewhere", async () => {
      nav.pathname = "/lessons/cache";
      await open();
      expect(screen.getByRole("button", { name: "This Track only" })).toBeInTheDocument();
   });

   it("has no Track filter outside a Track", async () => {
      nav.pathname = "/knowledge";
      await open();
      expect(screen.queryByRole("button", { name: "This Track only" })).not.toBeInTheDocument();
   });

   it("says when nothing matches and announces the count", async () => {
      await open();
      type("zebra");
      expect(screen.getByText(/No matches for "zebra"/)).toBeInTheDocument();
      expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
      expect(input()).toHaveAttribute("aria-expanded", "false");
      type("cach");
      await waitFor(() => expect(within(screen.getByRole("dialog")).getByRole("status")).toHaveTextContent("3 results"));
   });

   it("shows loading, then an error that Try again recovers from", async () => {
      let answer: (response: Response) => void = () => {};
      fetchIndex.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
      vi.spyOn(console, "error").mockImplementation(() => {});
      render(<SearchEntry />);
      fireEvent.click(trigger());
      await screen.findByRole("combobox", { name: "Search the library" });
      expect(screen.getByText("Loading the library…")).toBeInTheDocument();
      await act(async () => answer(json({ code: "unavailable" }, 503)));
      expect(await screen.findByRole("alert")).toHaveTextContent("Search isn't available right now.");
      screen.getByRole("button", { name: "Try again" }).focus();
      fireEvent.click(screen.getByRole("button", { name: "Try again" }));
      expect(input()).toHaveFocus();
      expect(await screen.findByRole("listbox")).toBeInTheDocument();
      expect(fetchIndex).toHaveBeenCalledTimes(2);
      vi.mocked(console.error).mockRestore();
   });
});
