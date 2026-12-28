import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AUTO_RETRY_DELAYS, useAutoRetry } from "./useAutoRetry";

// The S2 machine, pinned directly: the starting page's own delays, firing only while visible, the count
// surviving the loading phases a retry passes through, a success resetting it, and a stop after the last delay.
describe("the card's automatic retry (S2)", () => {
   beforeEach(() => {
      vi.useFakeTimers();
   });
   afterEach(() => {
      vi.useRealTimers();
   });

   it("fires the retry after the first delay and advances through the sequence across loading phases", () => {
      const retry = vi.fn();
      const view = renderHook(({ phase }) => useAutoRetry(phase, retry), { initialProps: { phase: "failed" as "failed" | "ok" | "other" } });
      expect(view.result.current).toBe(`Trying again automatically in ${AUTO_RETRY_DELAYS[0]} seconds.`);
      act(() => void vi.advanceTimersByTime(AUTO_RETRY_DELAYS[0] * 1000 + 1));
      expect(retry).toHaveBeenCalledTimes(1);
      // the retry passes through loading: no new timer, no reset
      view.rerender({ phase: "other" });
      act(() => void vi.advanceTimersByTime(60_000));
      expect(retry).toHaveBeenCalledTimes(1);
      // the failure returns: the SECOND delay now, never the first again
      view.rerender({ phase: "failed" });
      expect(view.result.current).toBe(`Trying again automatically in ${AUTO_RETRY_DELAYS[1]} seconds.`);
   });

   it("stops after the last delay with the honest line", () => {
      const retry = vi.fn();
      const view = renderHook(({ phase }) => useAutoRetry(phase, retry), { initialProps: { phase: "failed" as "failed" | "ok" | "other" } });
      for (const wait of AUTO_RETRY_DELAYS) {
         act(() => void vi.advanceTimersByTime(wait * 1000 + 1));
         view.rerender({ phase: "other" });
         view.rerender({ phase: "failed" });
      }
      expect(retry).toHaveBeenCalledTimes(AUTO_RETRY_DELAYS.length);
      expect(view.result.current).toContain("taking longer than usual");
      act(() => void vi.advanceTimersByTime(120_000));
      expect(retry).toHaveBeenCalledTimes(AUTO_RETRY_DELAYS.length);
   });

   it("a success resets the count and clears the line", () => {
      const retry = vi.fn();
      const view = renderHook(({ phase }) => useAutoRetry(phase, retry), { initialProps: { phase: "failed" as "failed" | "ok" | "other" } });
      act(() => void vi.advanceTimersByTime(AUTO_RETRY_DELAYS[0] * 1000 + 1));
      expect(retry).toHaveBeenCalledTimes(1);
      view.rerender({ phase: "ok" });
      expect(view.result.current).toBeNull();
      // a later failure starts the sequence from the top again
      view.rerender({ phase: "failed" });
      expect(view.result.current).toBe(`Trying again automatically in ${AUTO_RETRY_DELAYS[0]} seconds.`);
   });

   it("never fires while the tab is hidden, but fires when it returns", () => {
      const retry = vi.fn();
      renderHook(() => useAutoRetry("failed", retry));
      Object.defineProperty(document, "hidden", { value: true, configurable: true });
      act(() => void vi.advanceTimersByTime(AUTO_RETRY_DELAYS[0] * 1000 + 1));
      expect(retry).not.toHaveBeenCalled();
      Object.defineProperty(document, "hidden", { value: false, configurable: true });
      act(() => {
         document.dispatchEvent(new Event("visibilitychange"));
      });
      expect(retry).toHaveBeenCalledTimes(1);
   });
});
