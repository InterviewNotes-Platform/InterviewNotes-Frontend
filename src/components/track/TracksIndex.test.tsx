import type { ComponentProps } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { IndexTrack } from "@/lib/catalog/trackIndex";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) =>
         createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import { TracksIndex } from "./TracksIndex";

const TRACK_A: IndexTrack = {
   id: "track.applied-ml",
   title: "Applied ML System Design",
   summary: "Frame, design and evaluate ML systems for interviews.",
   href: "/tracks/applied-ml",
   outline: {
      modules: [
         { key: "m1", number: 1, title: "Framing", lessons: 3, problems: 1 },
         { key: "m2", number: 2, title: "Ranking", lessons: 2, problems: 2 },
      ],
      lessons: 5,
      problems: 3,
      access: { free: 5, premium: 3 },
      start: { title: "First Lesson", href: "/lessons/first", access: "free" },
   },
};

const TRACK_FREE: IndexTrack = {
   id: "track.behavioral",
   title: "Behavioral Interview Preparation",
   summary: "Prepare structured stories for behavioral rounds.",
   href: "/tracks/behavioral",
   outline: {
      modules: [{ key: "m1", number: 1, title: "Stories", lessons: 4, problems: 0 }],
      lessons: 4,
      problems: 0,
      access: { free: 4, premium: 0 },
      start: null,
   },
};

describe("TracksIndex", () => {
   it("renders compact clickable Track cards without per-module walls of text", () => {
      render(<TracksIndex index={{ status: "ok", tracks: [TRACK_A, TRACK_FREE] }} />);

      const linkA = screen.getByRole("link", { name: "Open Applied ML System Design" });
      expect(linkA).toHaveAttribute("href", "/tracks/applied-ml");
      expect(linkA).toHaveAttribute("data-prefetch", "false");
      expect(screen.getByText("2 modules · 8 items")).toBeInTheDocument();
      expect(screen.getByText("5 free · 3 Premium")).toBeInTheDocument();
      expect(screen.getByText(TRACK_A.summary)).toBeInTheDocument();

      const linkFree = screen.getByRole("link", { name: "Open Behavioral Interview Preparation" });
      expect(linkFree).toHaveAttribute("href", "/tracks/behavioral");
      expect(screen.getByText("1 module · 4 items")).toBeInTheDocument();
      expect(screen.getByText("4 free")).toBeInTheDocument();

      // Module lists and start-lesson links stay on the Track detail page, not the index.
      expect(screen.queryByRole("list", { name: /modules/i })).not.toBeInTheDocument();
      expect(screen.queryByText("Starts with")).not.toBeInTheDocument();
      expect(screen.getAllByRole("link")).toHaveLength(2);
   });

   it("handles empty and unavailable outlines truthfully", () => {
      render(
         <TracksIndex
            index={{
               status: "ok",
               tracks: [
                  {
                     id: "track.empty",
                     title: "Empty Track",
                     summary: "",
                     href: "/tracks/empty",
                     outline: { modules: [], lessons: 0, problems: 0, access: { free: 0, premium: 0 }, start: null },
                  },
                  {
                     id: "track.unavailable",
                     title: "Unavailable Outline Track",
                     summary: "Summary still shows.",
                     href: "/tracks/unavailable",
                     outline: null,
                  },
               ],
            }}
         />
      );

      expect(screen.getByText("Nothing published yet")).toBeInTheDocument();
      expect(screen.getByText("Outline temporarily unavailable")).toBeInTheDocument();
      expect(screen.getByText("Summary still shows.")).toBeInTheDocument();
   });

   it("renders truthful status messages when the index is empty or unavailable", () => {
      const { rerender } = render(<TracksIndex index={{ status: "empty" }} />);
      expect(screen.getByRole("status")).toHaveTextContent("No Tracks are published yet.");

      rerender(<TracksIndex index={{ status: "unavailable" }} />);
      expect(screen.getByRole("status")).toHaveTextContent("The Tracks are temporarily unavailable. Please try again later.");
   });
});
