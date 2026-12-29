import type { ComponentProps } from "react";
import { render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { forgetItemStateAvailability } from "@/components/prepare/reader/itemStateAvailable";
import { CompletionMarksProvider } from "@/components/track/CompletionMarks";
import { curriculumOf } from "@/lib/catalog/track";
import type { CatalogModule, CatalogOutlineEntry, CatalogTrack } from "@/lib/catalog/types";
import { createPrepClient } from "@/lib/prep/client";
import { createFakePrepApi } from "@/lib/prep/fakeApi";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
      useLinkStatus: () => ({ pending: false }),
   };
});

import { TrackCurriculum, TrackHeader } from "./TrackCurriculum";

const BASE = "https://api.example.test";
const entry = (id: string, over: Partial<CatalogOutlineEntry> = {}): CatalogOutlineEntry => {
   const [type, slug] = id.split(".");
   return { id, type: type as CatalogOutlineEntry["type"], slug, title: `Title ${slug}`, access: "free", primary: true, ...over };
};
const mod = (key: string, items: CatalogOutlineEntry[]): CatalogModule => ({ key, title: `Part ${key}`, position: 0, items });
const track: CatalogTrack = {
   id: "track.genai-system-design",
   slug: "genai-system-design",
   title: "GenAI System Design",
   summary: "",
   modules: [mod("retrieval", [entry("lesson.support"), entry("problem.first"), entry("problem.second")]), mod("operations", [entry("problem.third"), entry("lesson.operations")])],
};

async function setup(done: string[] = []) {
   const api = createFakePrepApi({ completedList: true });
   const token = api.signIn("ada");
   const getAccessToken = async () => token;
   const seed = createPrepClient({ baseUrl: BASE, getAccessToken, fetch: api.fetch });
   for (const id of done) await seed.updateItemState(id, { version: 0, completed: true });
   api.requests.length = 0;
   const curriculum = curriculumOf(track);
   render(
      <CompletionMarksProvider apiUrl={BASE} getAccessToken={getAccessToken} fetch={api.fetch}>
         <TrackHeader track={track} curriculum={curriculum} />
         <TrackCurriculum track={track} curriculum={curriculum} />
      </CompletionMarksProvider>
   );
   return api;
}

const card = (title: string) => screen.getByRole("heading", { level: 3, name: title }).closest("article") as HTMLElement;

beforeEach(() => forgetItemStateAvailability());

describe("design path completion", () => {
   it("moves Start here to the first unfinished worked design and marks the studied one", async () => {
      await setup(["problem.first"]);
      await waitFor(() => expect(within(card("Title first")).getByText("Studied")).toBeInTheDocument());
      expect(within(card("Title first")).queryByText("Start here")).not.toBeInTheDocument();
      expect(within(card("Title second")).getByText("Not started")).toBeInTheDocument();
      expect(screen.getByText("Start here")).toBeInTheDocument();
      expect(screen.getByText("Start here").compareDocumentPosition(card("Title second")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("moves Start here across a subdomain boundary rather than marking every subdomain's first design", async () => {
      await setup(["problem.first", "problem.second"]);
      await waitFor(() => expect(within(card("Title third")).getByText("Not started")).toBeInTheDocument());
      expect(screen.getAllByText("Start here")).toHaveLength(1);
      expect(screen.getByText("Start here").compareDocumentPosition(card("Title third")) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
   });

   it("counts only worked designs in the jump chip and subdomain progress", async () => {
      await setup(["problem.first", "lesson.support"]);
      await waitFor(() => expect(screen.getByText("1 of 2 designs")).toBeInTheDocument());
      const jump = screen.getByRole("navigation", { name: "Jump to a subdomain" });
      const chip = within(jump).getByRole("link", { name: /Part retrieval 1 of 2 designs complete/ });
      expect(chip.textContent).toContain("1/2");
      const retrieval = screen.getByRole("group", { name: "Part retrieval" });
      expect(within(retrieval).getByRole("progressbar", { name: "Subdomain design progress" })).toHaveAttribute("aria-valuetext", "1 of 2 designs completed");
   });

   it("uses the first unfinished worked design for the header Continue action", async () => {
      await setup(["problem.first"]);
      await waitFor(() => expect(screen.getByRole("link", { name: "Continue" })).toHaveAttribute("href", "/problems/second"));
      expect(screen.getByText("1 of 3 designs studied")).toBeInTheDocument();
   });
});
