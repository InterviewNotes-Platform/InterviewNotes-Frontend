import "@testing-library/jest-dom/vitest";

// jsdom is 1024 px wide; the practice workspace's margin starts folded in the strip range of 768 to 1279 px (contract §5.1),
// which would fold it in every component test. Tests of the margin run at a desktop width unless they say otherwise.
if (typeof window !== "undefined" && window.innerWidth < 1280) {
   Object.defineProperty(window, "innerWidth", { value: 1440, writable: true, configurable: true });
}
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { forgetCompletions } from "@/components/track/completionCache";

// Radix FocusScope (and similar libraries) schedule their unmount work on a zero-delay timer rather than running it
// inside the unmount itself. Plain `afterEach(cleanup)` can therefore end the last test of a file with that timer
// still pending: it then fires after the jsdom environment is torn down, where dispatching its CustomEvent throws
// outside any test and fails the whole run. Draining one macrotask after every cleanup lets the timer fire while
// the environment is still alive; the timer is scheduled during the unmount above, so it is always ahead of ours.
afterEach(async () => {
   cleanup();
   // A test that leaves fake timers installed would make the drain itself a fake timer that never fires, so restore
   // real timers first. Unmount work scheduled under fake timers is discarded with the environment and cannot race.
   vi.useRealTimers();
   await new Promise((resolve) => setTimeout(resolve, 0));
});
// The completion cache is module memory for the tab; a test is its own tab.
afterEach(forgetCompletions);

// The last good public copies are module memory for the instance; a test is its own instance, or a failure test
// would be answered by an earlier test's success. Imported lazily inside the hook: a static import here would
// evaluate the catalog client before a test file's own module mocks are installed, and the real module would win.
afterEach(async () => {
   try {
      // A file that mocks the client wholesale may not define the seam; nothing is stored there anyway.
      const mod: unknown = await import("@/lib/catalog/client");
      if (mod && typeof (mod as Record<string, unknown>).forgetLastGoodPublicCopies === "function") {
         // Awaited inside the try: the seam reads the snapshot store, and a file that mocks the snapshot module
         // partially lets the import above succeed — the seam exists — while the store underneath it does not.
         // Unawaited, that rejection lands outside every test and fails the run for nothing stored.
         await ((mod as Record<string, unknown>).forgetLastGoodPublicCopies as () => Promise<void>)();
      }
   } catch {
      // No seam, nothing to forget.
   }
});

// The full suite runs many jsdom workers at once; on a loaded machine a correct render can need longer than the
// one-second default before waitFor/findBy give up. Only the deadline moves: every assertion is unchanged.
configure({ asyncUtilTimeout: 4000 });

// jsdom has no layout engine, so observers never fire unless a test drives them.
class NoopResizeObserver implements ResizeObserver {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver ??= NoopResizeObserver;

// jsdom implements scrollIntoView on no element: the depth control's hash-reveal scroll is a no-op in unit tests.
if (typeof Element !== "undefined" && !Element.prototype.scrollIntoView) {
   Element.prototype.scrollIntoView = () => {};
}

// jsdom has no canvas: the completion confetti is a no-op spy in unit tests.
vi.mock("canvas-confetti", () => ({ default: vi.fn(async () => undefined) }));
