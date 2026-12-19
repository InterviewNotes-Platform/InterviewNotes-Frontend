import "@testing-library/jest-dom/vitest";
import { cleanup, configure } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { forgetCompletions } from "@/components/track/completionCache";

afterEach(cleanup);
// The completion cache is module memory for the tab; a test is its own tab.
afterEach(forgetCompletions);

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

// jsdom has no canvas: the completion confetti is a no-op spy in unit tests.
vi.mock("canvas-confetti", () => ({ default: vi.fn(async () => undefined) }));
