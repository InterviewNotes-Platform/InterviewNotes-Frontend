// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { HISTORY_PATCH } from "./history-patch";

function install() {
   // The layout inlines this verbatim before hydration; evaluating it installs the same patch.
   new Function(HISTORY_PATCH)();
   return () => {
      delete (history as { replaceState?: unknown }).replaceState;
   };
}

afterEach(() => {
   window.history.replaceState(null, "", "/");
});

describe("the pre-hydration history patch", () => {
   it("reattaches a live fragment to a same-path replaceState write, the hydration strip", () => {
      window.history.replaceState(null, "", "/#faq");
      install();
      window.history.replaceState(null, "", "/");
      expect(window.location.hash).toBe("#faq");
   });

   it("leaves pushState untouched: a navigation to a fragment-free address clears the fragment", () => {
      window.history.pushState(null, "", "/#faq");
      install();
      window.history.pushState(null, "", "/");
      expect(window.location.hash).toBe("");
   });

   it("never reattaches across paths or rewrites a write that carries its own fragment", () => {
      window.history.replaceState(null, "", "/#faq");
      install();
      window.history.replaceState(null, "", "/tracks");
      expect(window.location.hash).toBe("");
      window.history.replaceState(null, "", "/#roles");
      expect(window.location.hash).toBe("#roles");
   });
});
