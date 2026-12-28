import { describe, expect, it, vi, beforeEach } from "vitest";
import { act, render } from "@testing-library/react";
import { transitionStarted, transitionDone } from "@/lib/navigation/transitionStore";

let path = "/one";
vi.mock("next/navigation", () => ({
   usePathname: () => path,
   useSearchParams: () => new URLSearchParams(),
}));

import { MainEnter } from "./MainEnter";

describe("the page-change settle", () => {
   beforeEach(() => {
      transitionDone();
      path = "/one";
   });

   it("a descendant's animationend never ends the settle early; the node's own does", () => {
      const { container, rerender } = render(
         <MainEnter id="main">
            <div data-descendant="">child</div>
         </MainEnter>,
      );
      expect(container.querySelector("[data-main-enter]")).toBeNull();
      // A client push navigation to a new page: the settle attribute lands with the commit.
      transitionStarted("/two", "push");
      path = "/two";
      rerender(
         <MainEnter id="main">
            <div data-descendant="">child</div>
         </MainEnter>,
      );
      const node = container.querySelector("[data-main-enter]");
      expect(node).not.toBeNull();
      // The descendant's own animation finishing first — the bubbling case — must not clear the settle.
      const descendant = container.querySelector("[data-descendant]")!;
      act(() => {
         descendant.dispatchEvent(new Event("animationend", { bubbles: true }));
      });
      expect(container.querySelector("[data-main-enter]"), "the settle survives a descendant's animationend").not.toBeNull();
      // The node's own finish ends it.
      act(() => {
         node!.dispatchEvent(new Event("animationend", { bubbles: true }));
      });
      expect(container.querySelector("[data-main-enter]")).toBeNull();
   });

   it("a traversal never plays the settle", () => {
      const { container, rerender } = render(
         <MainEnter id="main">
            <div />
         </MainEnter>,
      );
      transitionStarted("/two", "traverse");
      path = "/two";
      rerender(
         <MainEnter id="main">
            <div />
         </MainEnter>,
      );
      expect(container.querySelector("[data-main-enter]")).toBeNull();
   });

   it("the first load never carries the settle", () => {
      const { container } = render(
         <MainEnter id="main">
            <div />
         </MainEnter>,
      );
      expect(container.querySelector("[data-main-enter]")).toBeNull();
   });
});
