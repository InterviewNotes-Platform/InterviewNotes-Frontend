import type { ComponentProps } from "react";
import { act, render, screen, waitFor, within } from "@testing-library/react";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { cachedCompletion, claimCompletions, COMPLETION_TTL_MS, forgetCompletions } from "@/components/track/completionCache";
import { CompletionMarksProvider, ITEM_STATE_READ_CAP, ITEM_STATE_READ_CONCURRENCY } from "@/components/track/CompletionMarks";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogModule, CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

import { TrackCurriculum, TrackHeader } from "./TrackCurriculum";

const BASE = "https://api.example.test";
const entry = (id: string, over: Partial<CatalogOutlineEntry> = {}): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const mod = (key: string, items: CatalogOutlineEntry[]): CatalogModule => ({ key, title: `Part ${key}`, position: 0, items });
const track = (modules: CatalogModule[]): CatalogTrack => ({ id: "track.home", slug: "home", title: "Home Track", summary: "", modules });

const TRACK = track([
   mod("basics", [entry("lesson.alpha"), entry("problem.beta"), entry("knowledge.skipped"), entry("lesson.premium", { access: "premium" })]),
   mod("depth", [entry("lesson.gamma"), entry("lesson.delta")]),
]);

type Options = { signedIn?: boolean; continuity?: boolean; track?: CatalogTrack; done?: string[]; fetch?: (api: ReturnType<typeof createFakePrepApi>) => typeof fetch; withItemState?: boolean; list?: boolean };

async function setup({ signedIn = true, continuity = true, track: t = TRACK, done = [], fetch: wrap, withItemState = true, list = false }: Options = {}) {
   // Per-item reads are what a backend without the completed list gets (§10.2.1); `list` serves it.
   const api = createFakePrepApi({ continuity, completedList: list });
   const token = signedIn ? api.signIn("ada") : null;
   const getAccessToken = async () => token;
   if (token) {
      const seed = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
      for (const id of done) await seed.updateItemState(id, { version: 0, completed: true });
   }
   api.requests.length = 0;
   const curriculum = curriculumOf(t);
   const page = (
      <>
         <TrackHeader track={t} curriculum={curriculum} />
         <TrackCurriculum track={t} curriculum={curriculum} />
      </>
   );
   const fetchImpl = wrap ? wrap(api) : api.fetch;
   const tree = withItemState ? (
      <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={fetchImpl}>
         {page}
      </CompletionMarksProvider>
   ) : (
      page
   );
   const view = render(tree);
   return { api, view, tree };
}

const calls = (api: ReturnType<typeof createFakePrepApi>) => api.requests.map(({ method, path }) => `${method} ${path}`);
const row = (title: string) => within(screen.getByRole("navigation", { name: "Home Track outline" })).getByRole("link", { name: new RegExp(title) });
const column = (key: string) => screen.getByRole("group", { name: new RegExp(`^Part ${key}`) });
// One item's own read, not the completed list.
const PER_ITEM = /\/item-state\/(lesson|problem)\./;
const reads = (api: ReturnType<typeof createFakePrepApi>) => calls(api).filter((call) => call.startsWith("GET ") && PER_ITEM.test(call));
const slotOf = (title: string) => row(title).querySelector('[data-slot="entry-leading"]') as HTMLElement;
// React's generated ids differ between renders of the same tree.
const markup = (container: HTMLElement) => container.innerHTML.replace(/_r_\w+_/g, "_r_");
const settle = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 20))));

beforeAll(() => {
   Element.prototype.scrollIntoView = vi.fn();
});
beforeEach(() => forgetItemStateAvailability());

describe("completion marks in the leading slot", () => {
   it("marks a completed Lesson", async () => {
      await setup({ done: ["lesson.alpha"] });
      await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
      expect(within(slotOf("Title alpha")).getByText("Completed")).toBeInTheDocument();
      expect(row("Title alpha")).toHaveAccessibleName(/^Completed\s*Title alpha/);
   });

   it("marks a completed Problem", async () => {
      await setup({ done: ["problem.beta"] });
      await waitFor(() => expect(slotOf("Title beta")).toHaveAttribute("data-state", "completed"));
      expect(row("Title beta")).toHaveAccessibleName(/^Completed\s*Title beta/);
   });

   it("shows no mark for an entry with no row or with a row that is not completed", async () => {
      const { api } = await setup({ done: ["lesson.alpha"] });
      const other = createPrepClient({ baseUrl: BASE, getAccessToken: async () => api.signIn("ada"), fetch: api.fetch });
      await other.updateItemState("problem.beta", { version: 0, bookmarked: true });
      await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
      await settle();
      expect(slotOf("Title beta")).not.toHaveAttribute("data-state", "completed");
      expect(screen.getAllByText("Completed")).toHaveLength(1);
   });

   it("reads only Lessons and Problems, so a Knowledge entry never triggers an item-state read", async () => {
      const { api } = await setup();
      await waitFor(() => expect(calls(api)).toContain("GET /item-state/problem.beta"));
      await settle();
      expect(calls(api).filter((call) => call.includes("knowledge"))).toEqual([]);
   });
});

describe("when nothing may be read", () => {
   it("makes no request at all for a signed-out reader", async () => {
      const { api } = await setup({ signedIn: false });
      await settle();
      expect(api.requests).toEqual([]);
      expect(document.querySelector('[data-state="completed"]')).toBeNull();
   });

   it("makes no item-state request when M2 is off", async () => {
      const { api } = await setup({ continuity: false });
      await settle();
      expect(calls(api)).toEqual(["GET /features"]);
   });

   it("asks the capability read first, once, before any item-state read", async () => {
      const { api } = await setup();
      await waitFor(() => expect(calls(api).filter((call) => call.startsWith("GET /item-state/"))).toHaveLength(5));
      expect(calls(api)[0]).toBe("GET /features");
      expect(calls(api).filter((call) => call === "GET /features")).toHaveLength(1);
      expect(calls(api).every((call) => call.startsWith("GET "))).toBe(true);
   });

   it("renders the same markup as a build without preparation, signed out or with M2 off", async () => {
      const plain = await setup({ withItemState: false });
      const html = markup(plain.view.container);
      plain.view.unmount();
      for (const options of [{ signedIn: false }, { continuity: false }]) {
         forgetItemStateAvailability();
         const { view } = await setup(options);
         await settle();
         expect(markup(view.container)).toBe(html);
         view.unmount();
      }
   });
});

describe("requests", () => {
   it("keeps at most four reads in flight and still reads every entry", async () => {
      const lessons = Array.from({ length: 10 }, (_, index) => entry(`lesson.l${index}`));
      let active = 0;
      let peak = 0;
      const releases: (() => void)[] = [];
      const { api } = await setup({
         track: track([mod("big", lessons)]),
         fetch: (inner) =>
            (async (input, init) => {
               if (!PER_ITEM.test(String(input))) return inner.fetch(input, init);
               active += 1;
               peak = Math.max(peak, active);
               await new Promise<void>((resolve) => releases.push(resolve));
               active -= 1;
               return inner.fetch(input, init);
            }) as typeof fetch,
      });
      await waitFor(() => expect(releases.length).toBe(ITEM_STATE_READ_CONCURRENCY));
      expect(ITEM_STATE_READ_CONCURRENCY).toBe(4);
      await settle();
      expect(releases.length).toBe(4);
      while (reads(api).length < 10) {
         await act(async () => releases.splice(0).forEach((release) => release()));
         await settle();
      }
      await act(async () => releases.splice(0).forEach((release) => release()));
      expect(peak).toBe(4);
      expect(reads(api)).toHaveLength(10);
   });

   it("starts no further read once the page is left, though more than four are queued", async () => {
      const lessons = Array.from({ length: 10 }, (_, index) => entry(`lesson.l${index}`));
      const releases: (() => void)[] = [];
      const { api, view } = await setup({
         track: track([mod("big", lessons)]),
         fetch: (inner) =>
            (async (input, init) => {
               if (!PER_ITEM.test(String(input))) return inner.fetch(input, init);
               await new Promise<void>((resolve) => releases.push(resolve));
               return inner.fetch(input, init);
            }) as typeof fetch,
      });
      await waitFor(() => expect(releases.length).toBe(ITEM_STATE_READ_CONCURRENCY));
      view.unmount();
      await act(async () => releases.splice(0).forEach((release) => release()));
      await settle();
      expect(releases).toEqual([]);
      expect(reads(api)).toHaveLength(ITEM_STATE_READ_CONCURRENCY);
   });

   it("reads every step of the board once, Module by Module in order", async () => {
      const { api } = await setup();
      await waitFor(() => expect(reads(api)).toHaveLength(5));
      await settle();
      expect(reads(api)).toEqual(["alpha", "beta", "premium", "gamma", "delta"].map((slug) => `GET /item-state/${slug === "beta" ? "problem" : "lesson"}.${slug}`));
   });

   it(`stops at ${ITEM_STATE_READ_CAP} reads for one page view`, async () => {
      const lessons = Array.from({ length: ITEM_STATE_READ_CAP + 5 }, (_, index) => entry(`lesson.l${index}`));
      const { api } = await setup({ track: track([mod("big", lessons)]) });
      await waitFor(() => expect(reads(api)).toHaveLength(ITEM_STATE_READ_CAP));
      await settle();
      expect(ITEM_STATE_READ_CAP).toBe(60);
      expect(reads(api)).toHaveLength(ITEM_STATE_READ_CAP);
   });

   it("reads nothing again within 5 minutes, and reads afresh after", async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      try {
         const { api, view, tree } = await setup({ done: ["lesson.alpha"] });
         await waitFor(() => expect(reads(api)).toHaveLength(5));
         await settle();
         view.unmount();
         api.requests.length = 0;
         const second = render(tree);
         await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
         await settle();
         expect(reads(api)).toEqual([]);
         second.unmount();
         vi.setSystemTime(Date.now() + 5 * 60_000 + 1);
         render(tree);
         await waitFor(() => expect(reads(api)).toHaveLength(5));
      } finally {
         vi.useRealTimers();
         forgetCompletions();
      }
   });

   it("never asks for a catalog body", async () => {
      const urls: string[] = [];
      await setup({
         fetch: (inner) =>
            ((input, init) => {
               urls.push(String(input));
               return inner.fetch(input, init);
            }) as typeof fetch,
      });
      await settle();
      expect(urls.length).toBeGreaterThan(0);
      expect(urls.every((url) => url.startsWith(`${BASE}/me/prep/`))).toBe(true);
   });
});

describe("with the completed list (B1, §10.2.1)", () => {
   const LIST = "GET /item-state/completed?limit=100&offset=0";
   const lists = (api: ReturnType<typeof createFakePrepApi>) => calls(api).filter((call) => call.startsWith("GET /item-state/"));

   it("reads the list once and no item, and marks every row from it", async () => {
      const { api } = await setup({ list: true, done: ["lesson.alpha", "lesson.delta"] });
      await waitFor(() => expect(slotOf("Title delta")).toHaveAttribute("data-state", "completed"));
      await settle();
      expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed");
      expect(slotOf("Title gamma")).not.toHaveAttribute("data-state", "completed");
      expect(lists(api)).toEqual([expect.stringMatching(/^GET \/item-state\/completed/)]);
   });

   it("reads nothing again within 5 minutes, then the list afresh", async () => {
      const clock = vi.spyOn(Date, "now").mockReturnValue(1_000_000);
      const { api, view, tree } = await setup({ list: true, done: ["lesson.alpha"] });
      await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
      for (const [later, expected] of [[1_000_000 + COMPLETION_TTL_MS - 1, 1], [1_000_000 + COMPLETION_TTL_MS, 2]] as const) {
         view.unmount();
         clock.mockReturnValue(later);
         const again = render(tree);
         await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
         await settle();
         expect(lists(api)).toHaveLength(expected);
         again.unmount();
      }
      clock.mockRestore();
   });

   it("shows no mark when the list cannot be read, and does not read item by item instead", async () => {
      const { api } = await setup({
         list: true,
         done: ["lesson.alpha"],
         fetch: (inner) =>
            (async (input, init) => {
               if (!String(input).includes("/item-state/completed")) return inner.fetch(input, init);
               return new Response("{}", { status: 503 });
            }) as typeof fetch,
      });
      await settle();
      await settle();
      expect(slotOf("Title alpha")).not.toHaveAttribute("data-state");
      expect(lists(api).filter((call) => call !== LIST)).toEqual([]);
   });
});

describe("a session that changes under a read", () => {
   it("never files a late answer under the next learner", async () => {
      forgetCompletions();
      const releases: (() => void)[] = [];
      let answered = 0;
      const { view } = await setup({
         done: ["lesson.alpha"],
         fetch: (inner) =>
            (async (input, init) => {
               if (!String(input).includes("/item-state/")) return inner.fetch(input, init);
               await new Promise<void>((resolve) => releases.push(resolve));
               const response = await inner.fetch(input, init);
               answered += 1;
               return response;
            }) as typeof fetch,
      });
      await waitFor(() => expect(releases.length).toBeGreaterThan(0));
      view.unmount();
      // Another account signs in and its first page claims the cache while the old reads are still out.
      claimCompletions("token-grace");
      const sent = releases.length;
      await act(async () => releases.splice(0).forEach((release) => release()));
      await waitFor(() => expect(answered).toBe(sent));
      await settle();
      expect(cachedCompletion("lesson.alpha")).toBeUndefined();
      forgetCompletions();
   });
});

describe("a read that fails", () => {
   it("leaves the entry unmarked and says nothing, while the others still show their state", async () => {
      await setup({
         done: ["lesson.alpha", "problem.beta"],
         fetch: (inner) =>
            ((input, init) => (String(input).endsWith("/item-state/problem.beta") ? Promise.reject(new TypeError("offline")) : inner.fetch(input, init))) as typeof fetch,
      });
      await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
      await settle();
      expect(slotOf("Title beta")).not.toHaveAttribute("data-state");
      expect(slotOf("Title beta")).toHaveTextContent("");
      expect(document.body.textContent).not.toMatch(/couldn.?t|error/i);
   });

   it("shows no mark when the capability read itself fails", async () => {
      const { api } = await setup({
         done: ["lesson.alpha"],
         fetch: (inner) => ((input, init) => (String(input).endsWith("/features") ? Promise.reject(new TypeError("offline")) : inner.fetch(input, init))) as typeof fetch,
      });
      await settle();
      expect(calls(api).filter((call) => call.startsWith("GET /item-state/"))).toEqual([]);
      expect(document.querySelector('[data-state="completed"]')).toBeNull();
   });
});

describe("the row", () => {
   it("keeps the slot's box, the link's target and its place in the tab order when it shows a mark", async () => {
      await setup({ done: ["lesson.alpha"] });
      const box = () => slotOf("Title alpha").className;
      const before = box();
      const href = row("Title alpha").getAttribute("href");
      const siblings = row("Title alpha").children.length;
      await waitFor(() => expect(slotOf("Title alpha")).toHaveAttribute("data-state", "completed"));
      expect(box()).toBe(before);
      expect(row("Title alpha")).toHaveAttribute("href", href);
      expect(row("Title alpha").children.length).toBe(siblings);
      expect(row("Title alpha")).toHaveAttribute("data-prefetch", "false");
      expect(slotOf("Title alpha").querySelector("a, button, [tabindex]")).toBeNull();
      expect(slotOf("Title alpha").querySelector("svg")).toHaveAttribute("aria-hidden", "true");
   });

   it("keeps a premium entry's label and link, and shows its mark like any other", async () => {
      await setup({ done: ["lesson.premium"] });
      await waitFor(() => expect(slotOf("Title premium")).toHaveAttribute("data-state", "completed"));
      expect(row("Title premium")).toHaveTextContent("Premium");
      expect(row("Title premium")).toHaveAttribute("data-prefetch", "false");
   });
});

// learning-progress §2.2.9: counts from recorded completions, and no reward copy.
describe("Module and Track progress", () => {
   const all = ["lesson.alpha", "problem.beta", "lesson.premium", "lesson.gamma", "lesson.delta"];
   const bar = (name: string) => screen.getByRole("progressbar", { name });

   it.each([
      ["part of the Track", all.slice(0, 2), "2 of 5 steps", ["2", "0"], [/In progress/, /Not started/]],
      ["the whole Track", all, "5 of 5 steps", ["3", "2"], [/Complete/, /Complete/]],
   ] as const)("counts the Track and each Module with %s done", async (_, done, count, modules, states) => {
      const { view } = await setup({ done: [...done] });
      await waitFor(() => expect(bar("Track progress")).toHaveAttribute("aria-valuenow", String(done.length)));
      expect(bar("Track progress")).toHaveAttribute("aria-valuemax", "5");
      expect(view.container).toHaveTextContent(count);
      modules.forEach((value, index) => expect(bar(`Module ${index + 1} progress`)).toHaveAttribute("aria-valuenow", value));
      ["basics", "depth"].forEach((key, index) => expect(column(key)).toHaveTextContent(states[index]));
      if (done.length === all.length) expect(view.container).toHaveTextContent("Track complete");
      else expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/lessons/premium");
      expect(view.container.textContent).not.toMatch(/streak|congratulations|you.ve finished/i);
   });

   it("counts nothing for a signed-out reader", async () => {
      const { view } = await setup({ signedIn: false });
      await settle();
      expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
      expect(view.container.textContent).not.toMatch(/\d+%|not started|in progress|your progress/i);
      expect(screen.getByRole("link", { name: "Start the Track" })).toHaveAttribute("href", "/lessons/alpha");
   });
});
