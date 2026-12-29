import type { ComponentProps } from "react";
import { render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return {
      useLinkStatus: () => ({ pending: false }),
      default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }),
   };
});

import { trackTabs } from "./tabList";
import { TrackTabsBar } from "./TrackTabsBar";

const track = (slug: string, title: string) => ({ id: `track.${slug}`, slug, title, summary: "" });
const LIST = { status: "ok" as const, data: { tracks: [track("genai-system-design", "GenAI System Design"), track("a-new-track", "A New Track")] } };

describe("Track tab bar (FE-3R §6.1)", () => {
   it("is a named list of links in the API's order, each named by its full title and never prefetched", () => {
      render(<TrackTabsBar tabs={trackTabs(LIST)} />);
      const links = within(screen.getByRole("navigation", { name: "Tracks" })).getAllByRole("link");
      expect(links.map((link) => link.getAttribute("aria-label"))).toEqual(["GenAI System Design", "A New Track"]);
      expect(links.map((link) => link.textContent)).toEqual(["GenAI", "A New Track"]);
      expect(links.map((link) => link.querySelector("[data-slot=track-icon]")?.getAttribute("aria-hidden"))).toEqual(["true", "true"]);
      expect(links.map((link) => link.getAttribute("href"))).toEqual(["/tracks/genai-system-design", "/tracks/a-new-track"]);
      for (const link of links) {
         expect(link).not.toHaveAttribute("aria-current");
         expect(link).toHaveAttribute("data-prefetch", "false");
      }
      expect(links[0].closest("[data-track]")).toHaveAttribute("data-track", "violet");
      expect(links[1].closest("[data-track]")).toHaveAttribute("data-track", "neutral");
   });

   it.each(["page", "true"] as const)("marks the current Track with aria-current=%s", (level) => {
      render(<TrackTabsBar tabs={trackTabs(LIST)} current="/tracks/a-new-track" level={level} />);
      expect(screen.getByRole("link", { name: "A New Track" })).toHaveAttribute("aria-current", level);
      expect(screen.getByRole("link", { name: "GenAI System Design" })).not.toHaveAttribute("aria-current");
   });

   it("is omitted when the list could not be read or holds nothing", () => {
      expect(trackTabs({ status: "unavailable", cause: "upstream" })).toEqual([]);
      const { container } = render(<TrackTabsBar tabs={[]} />);
      expect(container).toBeEmptyDOMElement();
   });
});
