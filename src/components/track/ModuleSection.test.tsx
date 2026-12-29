import type { ComponentProps } from "react";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ModuleSection } from "./ModuleSection";

vi.mock("next/link", async () => {
   const { createElement } = await import("react");
   return { useLinkStatus: () => ({ pending: false }), default: ({ prefetch, ...props }: ComponentProps<"a"> & { prefetch?: boolean }) => createElement("a", { "data-prefetch": String(prefetch), ...props }) };
});

const scrollIntoView = vi.fn();

const view = (id: string | null = "depth", first = false) =>
   render(
      <ModuleSection id={id} number={2} title="Part depth" counts="1 Lesson" href="/tracks/home/modules/depth" first={first} steps={[]} trackSteps={[]}>
         <p>Steps</p>
      </ModuleSection>
   );
const section = () => screen.getByRole("group", { name: "Part depth" });

beforeEach(() => {
   Element.prototype.scrollIntoView = scrollIntoView;
});
afterEach(() => {
   scrollIntoView.mockReset();
   window.location.hash = "";
});

describe("ModuleSection", () => {
   it("carries its fragment id on the section wrapper, below the sticky header", () => {
      const { container } = view();
      expect(container.firstElementChild).toHaveAttribute("id", "depth");
      expect(container.firstElementChild).toHaveClass("scroll-mt-32");
   });

   it("has no id when the Module has no fragment", () => {
      const { container } = view(null);
      expect(container.firstElementChild).not.toHaveAttribute("id");
   });

   it("is closed below 768 px, and unscrolled, with no fragment or a fragment for another Module", () => {
      window.location.hash = "#elsewhere";
      view();
      expect(section()).not.toHaveAttribute("data-expanded");
      expect(scrollIntoView).not.toHaveBeenCalled();
   });

   it("is the open one when it is the first", () => {
      view("depth", true);
      expect(section()).toHaveAttribute("data-expanded");
   });

   it("opens and scrolls into view when the page loads on its fragment, without moving focus", async () => {
      window.location.hash = "#depth";
      view();
      // Arrival is deferred one macrotask, like every fragment follower, so the router's own writes never race it.
      await waitFor(() => expect(section()).toHaveAttribute("data-expanded"));
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledWith({ block: "start", behavior: "instant" }));
      expect(document.body).toHaveFocus();
   });

   it("follows hashchange, and a later non-matching fragment scrolls nothing", async () => {
      view();
      act(() => {
         window.location.hash = "#depth";
         fireEvent(window, new HashChangeEvent("hashchange"));
      });
      await waitFor(() => expect(section()).toHaveAttribute("data-expanded"));
      await waitFor(() => expect(scrollIntoView).toHaveBeenCalledTimes(1));
      act(() => {
         window.location.hash = "#nothing";
         fireEvent(window, new HashChangeEvent("hashchange"));
      });
      expect(section()).toHaveAttribute("data-expanded");
      expect(scrollIntoView).toHaveBeenCalledTimes(1);
   });

   it("survives a malformed fragment", () => {
      window.location.hash = "#%E0%A4%A";
      expect(() => view()).not.toThrow();
      expect(section()).not.toHaveAttribute("data-expanded");
   });

   it("ignores a fragment for a Module that has none", () => {
      window.location.hash = "#depth";
      view(null);
      expect(section()).not.toHaveAttribute("data-expanded");
      expect(scrollIntoView).not.toHaveBeenCalled();
   });
});
