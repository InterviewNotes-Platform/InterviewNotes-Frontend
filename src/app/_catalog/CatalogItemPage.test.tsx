import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { getCatalogItem, getCatalogItemMeta, getCatalogRelated, listCatalogTracks } = vi.hoisted(() => ({
   getCatalogItem: vi.fn(),
   listCatalogTracks: vi.fn(),
   getCatalogItemMeta: vi.fn(),
   getCatalogRelated: vi.fn(),
}));
vi.mock("@/lib/catalog/client", () => ({ getCatalogItem, getCatalogItemMeta, getCatalogRelated, getCatalogTrack: vi.fn(), listCatalogTracks }));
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
      await show("lesson", "dynamic-batching");
      expect(getCatalogItemMeta).toHaveBeenCalledWith("lesson", "dynamic-batching");
      // No Track bar on a locked page, so the Track list is not even read (S-LSN-18).
      expect(listCatalogTracks).not.toHaveBeenCalled();
      expect(screen.queryByRole("navigation", { name: "Tracks" })).not.toBeInTheDocument();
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

   it("falls back to the site default when metadata is unavailable", async () => {
      getCatalogItemMeta.mockResolvedValue({ status: "notFound" });
      expect(await catalogItemMetadata("lesson", "x")).toEqual({});
   });
});
