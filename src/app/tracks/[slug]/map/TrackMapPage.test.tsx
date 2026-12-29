import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogTrack, listCatalogTracks } = vi.hoisted(() => ({ getCatalogTrack: vi.fn(), listCatalogTracks: vi.fn() }));
vi.mock("@/lib/catalog/client", () => ({ getCatalogTrack, listCatalogTracks }));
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

import TrackMapPage, { generateMetadata } from "./page";

const entry = (id: string, access = "free") => {
   const [type, slug] = id.split(".");
   return { id, type, slug, title: `Title ${slug}`, access, primary: true, summary: `About ${slug}.` };
};
const TRACK = {
   id: "track.genai-system-design",
   slug: "genai-system-design",
   title: "Synthetic Design-First Track",
   summary: "Track summary.",
   modules: [
      { key: "retrieval", title: "Retrieval", position: 1, items: [entry("lesson.support"), entry("problem.alpha"), entry("problem.beta", "premium")] },
      { key: "serving", title: "Serving", position: 2, items: [entry("problem.gamma")] },
   ],
};
const view = async (slug = TRACK.slug) => render(await TrackMapPage({ params: Promise.resolve({ slug }) }));

beforeEach(() => {
   vi.clearAllMocks();
   getCatalogTrack.mockResolvedValue({ status: "ok", data: TRACK });
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [{ id: TRACK.id, slug: TRACK.slug, title: TRACK.title, summary: TRACK.summary }] } });
});

describe("the map's metadata", () => {
   it("is noindex but followable, since the map duplicates the Track page as a navigation aid", async () => {
      const metadata = await generateMetadata({ params: Promise.resolve({ slug: TRACK.slug }) });
      expect(metadata.robots).toMatchObject({ index: false, follow: true });
   });

   it("stays noindex when the Track read is unavailable — a thin notice is even less indexable than the duplicate", async () => {
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "transport" });
      const metadata = await generateMetadata({ params: Promise.resolve({ slug: TRACK.slug }) });
      expect(metadata.robots).toMatchObject({ index: false, follow: true });
   });
});

describe("design-first Track curriculum map page", () => {
   it("reads the one public outline and renders subdomain columns of worked designs only", async () => {
      await view();
      expect(getCatalogTrack).toHaveBeenCalledExactlyOnceWith(TRACK.slug);
      expect(screen.getByRole("heading", { level: 1, name: "Curriculum map" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { name: /Retrieval/ })).toHaveTextContent("2 designs");
      expect(screen.getByRole("heading", { name: /Serving/ })).toHaveTextContent("1 design");
      expect(screen.queryByRole("button", { name: /support/ })).not.toBeInTheDocument();
      for (const slug of ["alpha", "beta", "gamma"]) expect(screen.getByRole("button", { name: new RegExp(`Title ${slug}`) })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Title beta/ })).toHaveTextContent("Premium");
   });

   it("leads back to the roadmap and keeps the source Track current in the Track bar", async () => {
      await view();
      expect(screen.getByRole("link", { name: "Back to the roadmap" })).toHaveAttribute("href", "/tracks/genai-system-design");
      const crumbs = within(screen.getByRole("navigation", { name: "Breadcrumb" }));
      expect(crumbs.getByRole("link", { name: "Tracks" })).toHaveAttribute("href", "/tracks");
      expect(crumbs.getByRole("link", { name: TRACK.title })).toHaveAttribute("href", "/tracks/genai-system-design");
      expect(crumbs.getByText("Curriculum map")).toHaveAttribute("aria-current", "page");
      expect(within(screen.getByRole("navigation", { name: "Tracks" })).getByRole("link", { name: TRACK.title })).toHaveAttribute("aria-current", "true");
   });

   it("is not a route for a lesson-first Track", async () => {
      getCatalogTrack.mockResolvedValue({ status: "ok", data: { ...TRACK, slug: "ml-and-ai-coding", id: "track.ml-and-ai-coding" } });
      await expect(view("ml-and-ai-coding")).rejects.toThrow("NEXT_NOT_FOUND");
   });

   it("keeps an unavailable catalog in its ordinary state notice", async () => {
      getCatalogTrack.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      await view();
      expect(screen.getByRole("status")).toHaveTextContent("temporarily unavailable");
      expect(screen.queryByRole("heading", { level: 1 })).not.toBeInTheDocument();
   });
});
