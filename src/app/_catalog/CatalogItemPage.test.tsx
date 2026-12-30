import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogItem, getCatalogItemMeta, getCatalogRelated, listCatalogTracks } = vi.hoisted(() => ({
   getCatalogItem: vi.fn(),
   listCatalogTracks: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack: vi.fn(), listCatalogTracks }));

const { orientationTrack } = vi.hoisted(() => ({ orientationTrack: vi.fn() }));
vi.mock("@/lib/catalog/orientation", async (importOriginal) => {
   const original = await importOriginal<typeof import("@/lib/catalog/orientation")>();
   // The reads are the page's to arrange; the module's own cutoff behaviour is pinned in its own suite.
   return { ...original, orientationTrack, ORIENTATION_WAIT_MS: 5 };
});
vi.mock("next/navigation", () => ({
   notFound: () => {
      throw new Error("NEXT_NOT_FOUND");
   },
}));
vi.mock("@/components/mdx/Mermaid", () => ({ Mermaid: () => null }));

import { CatalogItemPage, catalogItemMetadata } from "./CatalogItemPage";
import { itemImage } from "@/lib/seo";

const META = {
   id: "lesson.dynamic-batching",
   type: "lesson",
   slug: "dynamic-batching",
   title: "Synthetic Lesson",
   summary: "Synthetic summary",
   tags: [],
   difficulty: null,
   level: null,
   access: "premium",
};
const LESSON = {
   ...META,
   category: null,
   body: { format: "markdown@1", text: "Synthetic premium prose." },
   headings: [],
   sections: [],
   sections_withheld: false,
};
const KNOWLEDGE = {
   ...META,
   id: "knowledge.rag",
   type: "knowledge",
   slug: "rag",
   title: "Synthetic Knowledge",
   access: "free",
   category: "concept",
   body: null,
   sections: [{ id: "definition", type: "definition", title: "Definition", body: { format: "markdown@1", text: "Synthetic free section." } }],
   sections_withheld: true,
};

async function show(type: "lesson" | "problem" | "knowledge", slug: string) {
   render(await CatalogItemPage({ type, slug }));
}

beforeEach(() => {
   vi.clearAllMocks();
   getCatalogItemMeta.mockResolvedValue({ status: "ok", data: META });
   listCatalogTracks.mockResolvedValue({ status: "ok", data: { tracks: [] } });
   getCatalogRelated.mockResolvedValue({ status: "unavailable", cause: "upstream" });
});

describe("CatalogItemPage lookup", () => {
   it.each(["lesson", "problem", "knowledge"] as const)("looks up a %s by its own type and slug", async (type) => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: LESSON });
      await show(type, "some-slug");
      expect(getCatalogItem).toHaveBeenCalledExactlyOnceWith(type, "some-slug", { includeRelated: true });
   });
});

describe("CatalogItemPage states", () => {
   it("renders a lesson body through the shared renderer", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: LESSON });
      await show("lesson", "dynamic-batching");
      expect(screen.getByRole("heading", { level: 1, name: "Synthetic Lesson" })).toBeInTheDocument();
      expect(screen.getByText("Synthetic premium prose.")).toBeInTheDocument();
   });

   it("renders authorized sections and flags withheld ones", async () => {
      getCatalogItem.mockResolvedValue({ status: "ok", data: KNOWLEDGE });
      await show("knowledge", "rag");
      expect(screen.getByRole("heading", { level: 2, name: "Fast understanding" })).toBeInTheDocument();
      expect(screen.getByRole("heading", { level: 3, name: "Definition" })).toBeInTheDocument();
      expect(screen.getByText("Synthetic free section.")).toBeInTheDocument();
      expect(screen.getByRole("note")).toHaveTextContent(/premium/i);
   });

   it("asks an unauthenticated reader to sign in, returning to the same canonical URL", async () => {
      getCatalogItem.mockResolvedValue({ status: "unauthenticated" });
      await show("lesson", "dynamic-batching");
      expect(screen.getByRole("link", { name: "Sign in" })).toHaveAttribute(
         "href",
         "/login?redirect=%2Flessons%2Fdynamic-batching"
      );
      expect(screen.getByRole("heading", { name: "Synthetic Lesson" })).toBeInTheDocument();
      expect(screen.queryByText("Synthetic premium prose.")).not.toBeInTheDocument();
   });

   it("tells an unentitled reader access is unavailable, with no sign-in prompt and no body", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      await show("lesson", "dynamic-batching");
      expect(screen.getByRole("status")).toHaveTextContent("Paid access is not available yet.");
      expect(screen.queryByRole("link", { name: "Sign in" })).not.toBeInTheDocument();
      expect(screen.queryByText("Synthetic premium prose.")).not.toBeInTheDocument();
   });

   it("keeps a locked page teaser to public metadata only", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      orientationTrack.mockResolvedValue(null);
      await show("lesson", "dynamic-batching");
      expect(getCatalogItemMeta).toHaveBeenCalledWith("lesson", "dynamic-batching");
      // No Track bar on a locked page; the orientation lookup is its own read, and it found no placement here.
      expect(orientationTrack).toHaveBeenCalledWith("lesson.dynamic-batching");
      expect(screen.queryByRole("navigation", { name: "Tracks" })).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
   });

   it("a locked Lesson in one Track carries the public orientation: sidebar titles, breadcrumb, titled Previous and Next", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      orientationTrack.mockResolvedValue({
         id: "track.systems",
         slug: "systems",
         title: "Public Track Title",
         summary: "Synthetic track",
         modules: [
            {
               key: "m1",
               title: "Public Module Title",
               position: 1,
               items: [
                  { id: "lesson.before", type: "lesson", slug: "before", title: "The Lesson Before", access: "free", primary: false },
                  { id: "lesson.dynamic-batching", type: "lesson", slug: "dynamic-batching", title: "Synthetic Lesson", access: "premium", primary: false },
                  { id: "lesson.after", type: "lesson", slug: "after", title: "The Lesson After", access: "free", primary: false },
               ],
            },
         ],
      });
      await show("lesson", "dynamic-batching");
      // The breadcrumb for the Track and Module, as a readable Lesson presents it.
      const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
      expect(crumbs).toHaveTextContent("Public Track Title");
      expect(crumbs).toHaveTextContent("Public Module Title");
      // Previous and Next, titled, across the public sequence.
      expect(screen.getByRole("link", { name: /Previous lesson: The Lesson Before/ })).toBeInTheDocument();
      expect(screen.getByRole("link", { name: /Next lesson: The Lesson After/ })).toBeInTheDocument();
      // The sidebar lists the outline's titles with the locked Lesson the current entry.
      expect(screen.getAllByText("The Lesson Before").length).toBeGreaterThan(0);
      expect(screen.getAllByText("The Lesson After").length).toBeGreaterThan(0);
   });

   it("no withheld text reaches a locked page's markup: no body sentinel, no neighbour summaries, no learner state", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      orientationTrack.mockResolvedValue({
         id: "track.systems",
         slug: "systems",
         title: "Public Track Title",
         summary: "Synthetic track",
         modules: [
            {
               key: "m1",
               title: "Public Module Title",
               position: 1,
               items: [
                  { id: "lesson.dynamic-batching", type: "lesson", slug: "dynamic-batching", title: "Synthetic Lesson", access: "premium", primary: false },
                  { id: "lesson.after", type: "lesson", slug: "after", title: "The Lesson After", summary: "NEIGHBOUR-SUMMARY-SENTINEL", access: "free", primary: false },
               ],
            },
         ],
      });
      const { container } = render(await CatalogItemPage({ type: "lesson", slug: "dynamic-batching" }));
      const html = container.innerHTML;
      expect(html).not.toContain("Synthetic premium prose.");
      expect(html).not.toContain("NEIGHBOUR-SUMMARY-SENTINEL");
      expect(html).not.toContain("sections_withheld");
      // No completion or learner state, and no reading controls.
      expect(screen.queryByRole("radiogroup", { name: "Reading mode" })).not.toBeInTheDocument();
      expect(screen.queryByText(/completed|bookmark/i)).not.toBeInTheDocument();
   });

   it.each(["problem", "knowledge"] as const)("a locked %s never starts the orientation lookup, which is Lessons only", async (type) => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      orientationTrack.mockResolvedValue(null);
      await show(type, "dynamic-batching");
      expect(orientationTrack).not.toHaveBeenCalled();
   });

   it("a locked Lesson in no Track, or a failed lookup, is the access notice alone", async () => {
      getCatalogItem.mockResolvedValue({ status: "unentitled" });
      orientationTrack.mockResolvedValue(null);
      await show("lesson", "dynamic-batching");
      expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
      expect(screen.queryByRole("link", { name: /Next lesson:/ })).not.toBeInTheDocument();
      expect(screen.getByRole("status")).toBeInTheDocument();
   });

   it("shows the not-found page for an unknown item", async () => {
      getCatalogItem.mockResolvedValue({ status: "notFound" });
      await expect(CatalogItemPage({ type: "lesson", slug: "nope" })).rejects.toThrow("NEXT_NOT_FOUND");
   });

   it("says a retired item was retired rather than not found", async () => {
      getCatalogItem.mockResolvedValue({ status: "retired" });
      await show("problem", "old");
      expect(screen.getByRole("status")).toHaveTextContent("retired");
      expect(getCatalogItemMeta).not.toHaveBeenCalled();
   });

   it.each(["transport", "upstream", "malformed"] as const)(
      "says unavailable, not not-found, for an unavailable/%s result, with no detail",
      async (cause) => {
         getCatalogItem.mockResolvedValue({ status: "unavailable", cause });
         await show("lesson", "x");
         expect(screen.getByRole("status")).toHaveTextContent("temporarily unavailable");
         expect(screen.getByRole("status")).not.toHaveTextContent(cause);
      }
   );
});

describe("catalogItemMetadata", () => {
   it("uses public metadata for the title and description", async () => {
      getCatalogItemMeta.mockResolvedValue({ status: "ok", data: { ...META, access: "free" as const } });
      expect(await catalogItemMetadata("lesson", "dynamic-batching")).toEqual({
         title: "Synthetic Lesson | InterviewNotes",
         description: "Synthetic summary",
         alternates: { canonical: `https://interviewnotes.io/lessons/dynamic-batching` },
         openGraph: { title: "Synthetic Lesson | InterviewNotes", description: "Synthetic summary", url: `https://interviewnotes.io/lessons/dynamic-batching`, siteName: "InterviewNotes", type: "website", images: [itemImage("lesson", "dynamic-batching", "Synthetic Lesson")] },
         twitter: { card: "summary_large_image", title: "Synthetic Lesson | InterviewNotes", description: "Synthetic summary", images: [itemImage("lesson", "dynamic-batching", "Synthetic Lesson").url] },
      });
      expect(getCatalogItem).not.toHaveBeenCalled();
   });

   it("keeps a premium item out of the index, since a crawler reads only the locked teaser", async () => {
      const metadata = await catalogItemMetadata("lesson", "dynamic-batching");
      expect(metadata.robots).toEqual({ index: false, follow: true });
      expect(metadata.alternates).toEqual({ canonical: "https://interviewnotes.io/lessons/dynamic-batching" });
   });

   it("never offers an indexable notice when no read answers", async () => {
      // Same premise repair as the preview/production pins: the gate reversal makes the retry experience
      // itself the crawler-facing page, so a failed lookup answers noindex rather than nothing. A missing
      // entry is the definitive negative and never even reaches for the copy.
      getCatalogItemMeta.mockResolvedValue({ status: "notFound" });
      expect(await catalogItemMetadata("lesson", "x")).toEqual({ robots: { index: false, follow: false } });
      getCatalogItemMeta.mockResolvedValue({ status: "unavailable", cause: "upstream" });
      getCatalogItem.mockResolvedValue({ status: "unavailable", cause: "transport" });
      expect(await catalogItemMetadata("lesson", "x")).toEqual({ robots: { index: false, follow: false } });
   });

   it("a page that renders from a saved copy keeps its title, description and canonical — never noindex", async () => {
      // The meta read is not snapshot-covered; the read the page renders is. With the backend asleep the
      // copy answers the body read, and the page is real content: the metadata derives from that same read.
      getCatalogItemMeta.mockResolvedValue({ status: "unavailable", cause: "transport" });
      getCatalogItem.mockResolvedValue({ status: "ok", data: { ...LESSON, access: "free" } });
      const metadata = await catalogItemMetadata("lesson", "dynamic-batching");
      expect(getCatalogItem).toHaveBeenCalledWith("lesson", "dynamic-batching", { includeRelated: true });
      expect(metadata.robots).toBeUndefined();
      expect(metadata.title).toBe("Synthetic Lesson | InterviewNotes");
      expect(metadata.description).toBe("Synthetic summary");
      expect(metadata.alternates).toEqual({ canonical: "https://interviewnotes.io/lessons/dynamic-batching" });
   });
});
