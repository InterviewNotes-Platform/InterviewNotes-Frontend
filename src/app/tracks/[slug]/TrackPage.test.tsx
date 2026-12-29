import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogTrack, getCatalogItem, getCatalogItemMeta, getCatalogRelated, listCatalogItems, listCatalogTracks } = vi.hoisted(() => ({
   listCatalogTracks: vi.fn(),
   getCatalogTrack: vi.fn(),
   getCatalogItem: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
   listCatalogItems: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogTrack, getCatalogItem, getCatalogItemMeta, getCatalogRelated, listCatalogItems, listCatalogTracks }));
vi.mock("next/navigation", () => ({
   notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
   },
   usePathname: () => "/tracks",
}));
vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
      useLinkStatus: () => ({ pending: false }),
   };
});

import TrackPage from "./page";

const TOKEN = "unit-synthetic-preview-token-0123456789abcdef";
const entry = (id: string, access = "free") => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, access, primary: true };
};
const TRACK = {
   id: "track.curriculum",
   slug: "curriculum",
   title: "Curriculum Track",
   summary: "Track summary.",
   modules: [
      { key: "one", title: "First module", position: 1, items: [entry("lesson.alpha"), entry("problem.beta")] },
      { key: "two", title: "Second module", position: 2, items: [entry("lesson.gamma", "premium")] },
      { key: "three", title: "Third module", position: 3, items: [] },
   ],
};
const view = async () => render(await TrackPage({ params: Promise.resolve({ slug: "curriculum" }) }));

const listed = (slugs: string[], next_cursor: string | null = null) => ({
   status: "ok",
   data: { items: slugs.map((slug) => ({ id: `lesson.${slug}`, summary: `About ${slug}.` })), next_cursor },
});

beforeEach(() => {
   vi.clearAllMocks();
   getCatalogTrack.mockResolvedValue({ status: "ok", data: TRACK });
   listCatalogItems.mockResolvedValue(listed(["alpha", "gamma"]));
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
});

afterEach(() => {
   vi.unstubAllEnvs();
});

describe("Track page", () => {
   it("marks its own Track as the current page in the Track bar, and omits the bar when the list fails", async () => {
      listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: TRACK.id, slug: TRACK.slug, title: TRACK.title, summary: TRACK.summary }] } });
      const { unmount } = await view();
      expect(within(screen.getByRole("navigation", { name: "Tracks" })).getByRole("link", { name: "Curriculum Track" })).toHaveAttribute("aria-current", "page");
      unmount();
      listCatalogTracks.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await view();
      expect(screen.queryByRole("navigation", { name: "Tracks" })).not.toBeInTheDocument();
   });

   const outline = () => within(screen.getByRole("navigation", { name: "Curriculum Track outline" }));
   const columns = () => outline().getAllByRole("group");

   it("reads the one outline, then lays out the header with its Start action above the board", async () => {
      await view();
      expect(getCatalogTrack).toHaveBeenCalledExactlyOnceWith("curriculum");
      const main = screen.getByRole("main");
      const order = [
         within(main).getByRole("heading", { level: 1 }),
         within(main).getByRole("link", { name: "Start the Track" }),
         within(main).getByRole("navigation", { name: "Curriculum Track outline" }),
      ];
      for (let index = 1; index < order.length; index++) {
         expect(order[index - 1].compareDocumentPosition(order[index]) & Node.DOCUMENT_POSITION_FOLLOWING, `step ${index}`).toBeTruthy();
      }
   });

   it("takes the whole width on the desk in its Track's colours: no rail and no reading control (FE-3 §6.2)", async () => {
      const { container } = await view();
      expect(container.querySelector("[data-reader]")).toHaveAttribute("data-reader-surface", "desk");
      expect(container.querySelector("[data-reader]")).toHaveAttribute("data-track", "neutral");
      expect(screen.queryByRole("complementary", { name: "Track navigation" })).not.toBeInTheDocument();
      expect(screen.queryByRole("radiogroup", { name: "Reading mode" })).not.toBeInTheDocument();
      // The phone's tab bar marks its own section; nothing in the page itself is marked current.
      expect([...container.querySelectorAll("[aria-current]")].filter((mark) => !mark.closest("[data-bottom-tabs]"))).toEqual([]);
   });

   it("leads back to /tracks through a breadcrumb that names the Track", async () => {
      await view();
      const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
      expect(crumbs.getByRole("link", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
      expect(crumbs.getByText("Curriculum Track")).toBeInTheDocument();
   });

   it("lays the Modules out in order, each linking its own page, with no Lesson list read", async () => {
      await view();
      expect(columns().map((column) => column.querySelector("h2")!.textContent)).toEqual(["First module", "Second module", "Third module"]);
      expect(outline().getAllByRole("link", { name: /^Open Module/ }).map((link) => link.getAttribute("href"))).toEqual(
         ["one", "two", "three"].map((key) => `/tracks/curriculum/modules/${key}`)
      );
      expect(outline().getByRole("link", { name: /Title beta/ })).toHaveAttribute("href", "/problems/beta");
      expect(outline().getByRole("link", { name: /Title gamma/ })).toHaveTextContent("Premium");
      expect(listCatalogItems).not.toHaveBeenCalled();
      for (const read of [getCatalogItem, getCatalogItemMeta, getCatalogRelated]) expect(read).not.toHaveBeenCalled();
   });

   it("starts a premium-first curriculum at its premium Lesson, from the public outline alone", async () => {
      getCatalogTrack.mockResolvedValue({
         status: "ok",
         data: { ...TRACK, modules: [{ key: "one", title: "First module", position: 1, items: [entry("lesson.paid", "premium"), entry("lesson.free")] }] },
      });
      await view();
      const start = screen.getByRole("link", { name: "Start the Track" });
      expect(start).toHaveAttribute("href", "/lessons/paid");
      expect(start).toHaveAccessibleDescription(/Premium.*Title paid/);
      for (const read of [getCatalogItem, getCatalogItemMeta, getCatalogRelated]) expect(read).not.toHaveBeenCalled();
   });

   it("renders a Track whose outline is empty without a Start action or a crash", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...TRACK, modules: [] } });
      await view();
      expect(screen.getByRole("heading", { level: 1, name: "Curriculum Track" })).toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      expect(screen.getByText("Nothing is published in this Track yet.")).toBeInTheDocument();
   });

   it("marks a preview and keeps the unavailable state free of a heading and of the Track", async () => {
      vi.stubEnv("CATALOG_PREVIEW_TOKEN", TOKEN);
      await view();
      expect(screen.getByRole("complementary", { name: "Preview" })).toBeInTheDocument();

      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      document.body.innerHTML = "";
      await view();
      expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toHaveTextContent("temporarily unavailable");
   });
});

describe("a level-choice Track (A-9)", () => {
   const LEVELS = {
      ...TRACK,
      id: "track.behavioral-interview-preparation",
      slug: "behavioral-interview-preparation",
      title: "Levels Track",
      modules: [
         {
            key: "choose",
            title: "Choose",
            position: 1,
            items: [entry("lesson.one"), entry("lesson.two", "premium"), entry("lesson.three"), entry("lesson.four")],
         },
      ],
   };
   const levelView = async () => render(await TrackPage({ params: Promise.resolve({ slug: LEVELS.slug }) }));

   beforeEach(() => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: LEVELS });
      listCatalogItems.mockResolvedValue(listed(["one", "two", "three", "four"]));
   });

   it("replaces Start with a Choose your level group of every Lesson, in curriculum order, with titles and summaries", async () => {
      await levelView();
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      const group = within(screen.getByRole("region", { name: "Choose your level" }));
      const links = group.getAllByRole("link");
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/lessons/one", "/lessons/two", "/lessons/three", "/lessons/four"]);
      expect(links.map((link) => link.getAttribute("data-prefetch"))).toEqual(["false", "false", "false", "false"]);
      for (const slug of ["one", "two", "three", "four"]) {
         expect(group.getByRole("link", { name: new RegExp(`Title ${slug}.*About ${slug}\\.`) })).toBeInTheDocument();
      }
      expect(links[1]).toHaveTextContent("Premium");
   });

   it("presents no level as recommended, first or preferred, and keeps the curriculum below", async () => {
      await levelView();
      expect(screen.queryByText(/recommended|preferred|start with|default/i)).not.toBeInTheDocument();
      const choice = screen.getByRole("region", { name: "Choose your level" });
      const outline = screen.getByRole("navigation", { name: "Levels Track outline" });
      expect(choice.compareDocumentPosition(outline) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(within(outline).getAllByRole("listitem")).toHaveLength(4);
   });

   it("reads one outline, and one Lesson scan for the summaries it lists", async () => {
      await levelView();
      expect(getCatalogTrack).toHaveBeenCalledExactlyOnceWith(LEVELS.slug);
      expect(listCatalogItems).toHaveBeenCalledExactlyOnceWith({ type: "lesson", track: LEVELS.slug, limit: 100, cursor: undefined });
      for (const read of [getCatalogItem, getCatalogItemMeta, getCatalogRelated]) expect(read).not.toHaveBeenCalled();
   });

   const embedded = (id: string) => ({ ...entry(id), summary: `Embedded ${id.split(".")[1]}.` });

   it("uses summaries embedded in the outline without scanning, and scans when any Lesson entry predates them", async () => {
      const modules = (items: object[]) => [{ key: "choose", title: "Choose", position: 1, items }];
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...LEVELS, modules: modules([embedded("lesson.one"), embedded("lesson.two")]) } });
      await levelView();
      expect(listCatalogItems).not.toHaveBeenCalled();
      expect(screen.getByText("Embedded two.")).toBeInTheDocument();

      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...LEVELS, modules: modules([embedded("lesson.one"), entry("lesson.two")]) } });
      document.body.innerHTML = "";
      await levelView();
      expect(listCatalogItems).toHaveBeenCalledOnce();
      expect(screen.queryByText("Embedded one.")).not.toBeInTheDocument();
   });

   it("follows next_cursor across pages, and shows none when a page fails or the five-page cap is reached", async () => {
      listCatalogItems.mockResolvedValueOnce(listed(["one"], "lesson.one")).mockResolvedValueOnce(listed(["two"]));
      await levelView();
      expect(listCatalogItems.mock.calls.map(([params]) => params.cursor)).toEqual([undefined, "lesson.one"]);
      expect(screen.getByText("About two.")).toBeInTheDocument();

      listCatalogItems.mockReset().mockResolvedValueOnce(listed(["one"], "lesson.one")).mockResolvedValueOnce({ status: "unavailable", cause: "upstream" });
      document.body.innerHTML = "";
      await levelView();
      expect(screen.queryByText(/^About /)).not.toBeInTheDocument();

      listCatalogItems.mockReset().mockImplementation(async ({ cursor }) => listed(["one"], `lesson.next-${cursor ?? "0"}`));
      document.body.innerHTML = "";
      await levelView();
      expect(listCatalogItems).toHaveBeenCalledTimes(5);
      expect(screen.queryByText(/^About /)).not.toBeInTheDocument();
   });

   it("still lists every level, without summaries, when the scan fails", async () => {
      listCatalogItems.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await levelView();
      expect(within(screen.getByRole("region", { name: "Choose your level" })).getAllByRole("link")).toHaveLength(4);
      expect(screen.queryByText(/^About /)).not.toBeInTheDocument();
   });

   it("never renders Start for a listed Track with no Lesson, empty or holding only Problems", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...LEVELS, modules: [] } });
      await levelView();
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Choose your level" })).not.toBeInTheDocument();
      expect(screen.getByText("Nothing is published in this Track yet.")).toBeInTheDocument();

      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...LEVELS, modules: [{ key: "d", title: "Drills", position: 1, items: [entry("problem.only")] }] } });
      document.body.innerHTML = "";
      await levelView();
      expect(screen.queryByRole("link", { name: /^Start/ })).not.toBeInTheDocument();
      expect(screen.queryByText("Recommended starting point")).not.toBeInTheDocument();
      expect(listCatalogItems).not.toHaveBeenCalled();
   });

   it("leaves an ordinary Track's Start action alone", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: TRACK });
      await view();
      expect(screen.getByRole("link", { name: "Start the Track" })).toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Choose your level" })).not.toBeInTheDocument();
   });
});
