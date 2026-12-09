import { fireEvent, render } from "@testing-library/react";
import { useEffect, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const route = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => route.pathname }));

interface Instance {
   destroy: ReturnType<typeof vi.fn>;
   options: Record<string, unknown>;
}
const instances = vi.hoisted(() => [] as Instance[]);
const lenis = vi.hoisted(() => ({ isScrolling: "smooth" as "smooth" | false, stop: vi.fn(), start: vi.fn() }));
const scrollTo = vi.hoisted(() => vi.fn());
// A stand-in for the React adapter that records one "instance" per distinct options object, as the real one does per distinct options.
vi.mock("lenis/react", () => ({
   ReactLenis: ({ options, children }: { options: Instance["options"]; children?: ReactNode }) => {
      useEffect(() => {
         const instance = { destroy: vi.fn(), options };
         instances.push(instance);
         return () => instance.destroy();
      }, [options]);
      return children;
   },
   useLenis: () => lenis,
}));

import { SmoothScroll } from "./SmoothScroll";

const query = (reduce: boolean) => (q: string) => ({ matches: q.includes("no-preference") ? !reduce : reduce, addEventListener() {}, removeEventListener() {} });

beforeEach(() => {
   instances.length = 0;
   lenis.isScrolling = "smooth";
   lenis.stop.mockClear();
   lenis.start.mockClear();
   scrollTo.mockClear();
   route.pathname = "/";
   vi.stubGlobal("matchMedia", query(false));
   vi.stubGlobal("scrollTo", scrollTo);
});
afterEach(() => vi.unstubAllGlobals());

describe("SmoothScroll", () => {
   it("mounts one instance with the prototype's settings and destroys it on unmount", () => {
      const { unmount, rerender } = render(<SmoothScroll />);
      rerender(<SmoothScroll />);
      expect(instances).toHaveLength(1);
      expect(instances[0].options).toMatchObject({ autoRaf: true, lerp: 0.09 });
      unmount();
      expect(instances[0].destroy).toHaveBeenCalledTimes(1);
   });

   it("creates no instance when the reader prefers reduced motion", () => {
      vi.stubGlobal("matchMedia", query(true));
      render(<SmoothScroll />);
      expect(instances).toHaveLength(0);
   });

   it("lets Lenis animate in-page anchors on the homepage", () => {
      render(<SmoothScroll />);
      expect(instances[0].options.anchors).toBe(true);
   });

   it("creates no instance on any other route, and destroys the homepage's when the reader leaves it", () => {
      const { rerender } = render(<SmoothScroll />);
      for (const pathname of ["/knowledge", "/lessons/anatomy-of-a-model-request", "/problems/some-problem", "/prepare", "/practice", "/dashboard", "/pricing"]) {
         route.pathname = pathname;
         rerender(<SmoothScroll />);
         expect(instances, pathname).toHaveLength(1);
      }
      expect(instances[0].destroy).toHaveBeenCalledTimes(1);
      route.pathname = "/";
      rerender(<SmoothScroll />);
      expect(instances).toHaveLength(2);
   });

   it("leaves nested scrolling regions, a running glide at navigation and overlays to the browser", () => {
      render(<SmoothScroll />);
      const { options } = instances[0];
      expect(options).toMatchObject({ allowNestedScroll: true, stopInertiaOnNavigate: true });
      const prevent = options.prevent as (node: HTMLElement) => boolean;
      const el = (html: string) => {
         const host = document.createElement("div");
         host.innerHTML = html;
         return host.firstElementChild as HTMLElement;
      };
      expect(prevent(el('<div role="dialog"></div>'))).toBe(true);
      expect(prevent(el('<div role="menu"></div>'))).toBe(true);
      expect(prevent(el('<ul role="listbox"></ul>'))).toBe(true);
      expect(prevent(el('<div data-scroll-locked="1"></div>')), "the body while a modal holds its scroll lock").toBe(true);
      expect(prevent(el("<div></div>"))).toBe(false);
   });

   it("stops a running glide when a page-scroll key is pressed", () => {
      render(<SmoothScroll />);
      for (const key of ["Home", "End", "PageUp", "ArrowDown"]) {
         fireEvent.keyDown(document.body, { key });
         expect(lenis.stop, key).toHaveBeenCalledTimes(1);
         expect(lenis.start, key).toHaveBeenCalledTimes(1);
         lenis.stop.mockClear();
         lenis.start.mockClear();
      }
      for (const key of ["KeyA", "ArrowLeft", "ArrowRight"]) {
         fireEvent.keyDown(document.body, { key });
         expect(lenis.stop, key).not.toHaveBeenCalled();
         expect(lenis.start, key).not.toHaveBeenCalled();
      }
   });

   it("makes plain Home and End deterministic instant scrolls", () => {
      render(<SmoothScroll />);
      const home = new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true });
      document.body.dispatchEvent(home);
      expect(home.defaultPrevented).toBe(true);
      expect(scrollTo).toHaveBeenCalledWith({ top: 0, left: window.scrollX, behavior: "instant" });

      scrollTo.mockClear();
      const end = new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true });
      document.body.dispatchEvent(end);
      expect(end.defaultPrevented).toBe(true);
      expect(scrollTo).toHaveBeenCalledWith({ top: expect.any(Number), left: window.scrollX, behavior: "instant" });
   });

   it("does not take keys owned by editable controls, widgets or overlay scrolling", () => {
      render(<SmoothScroll />);
      for (const html of [
         "<input type='text'>",
         "<textarea></textarea>",
         "<div contenteditable='true'></div>",
         "<div role='listbox'></div>",
         "<div role='dialog'><div id='nested'></div></div>",
      ]) {
         const host = document.createElement("div");
         host.innerHTML = html;
         document.body.append(host);
         fireEvent.keyDown(host.firstElementChild?.firstElementChild ?? host.firstElementChild!, { key: "Home" });
      }
      expect(lenis.stop).not.toHaveBeenCalled();
      expect(lenis.start).not.toHaveBeenCalled();
      expect(scrollTo).not.toHaveBeenCalled();
   });

   it("leaves Home and End inside a vertical scroll region to that region", () => {
      render(<SmoothScroll />);
      const region = document.createElement("div");
      region.style.overflowY = "auto";
      const button = document.createElement("button");
      region.append(button);
      Object.defineProperty(region, "scrollHeight", { value: 900, configurable: true });
      Object.defineProperty(region, "clientHeight", { value: 200, configurable: true });
      document.body.append(region);
      for (const key of ["Home", "End"]) fireEvent.keyDown(button, { key });
      expect(lenis.stop).not.toHaveBeenCalled();
      expect(lenis.start).not.toHaveBeenCalled();
      expect(scrollTo).not.toHaveBeenCalled();
   });

   it("does not restart Lenis when no glide is running", () => {
      lenis.isScrolling = false;
      render(<SmoothScroll />);
      fireEvent.keyDown(document.body, { key: "PageUp" });
      expect(lenis.stop).not.toHaveBeenCalled();
      expect(lenis.start).not.toHaveBeenCalled();
   });
});
