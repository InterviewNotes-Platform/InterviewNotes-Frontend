import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useSettled } from "./use-settled";

describe("useSettled", () => {
    it("returns a plain value as already settled", () => {
        const { result } = renderHook(() => useSettled(7));
        expect(result.current).toEqual({ settled: true, value: 7 });
    });

    it("stays pending until the promise resolves, then returns its value", async () => {
        let resolve!: (v: string) => void;
        const promise = new Promise<string>((r) => (resolve = r));
        const { result } = renderHook(() => useSettled(promise));
        expect(result.current).toEqual({ settled: false });
        await act(async () => resolve("done"));
        expect(result.current).toEqual({ settled: true, value: "done" });
    });

    it("never returns an earlier promise's value for a newer promise", async () => {
        const first = Promise.resolve("first");
        let resolve!: (v: string) => void;
        const second = new Promise<string>((r) => (resolve = r));
        const { result, rerender } = renderHook(({ p }) => useSettled(p), { initialProps: { p: first } });
        await act(async () => {});
        expect(result.current).toEqual({ settled: true, value: "first" });
        rerender({ p: second });
        expect(result.current).toEqual({ settled: false });
        await act(async () => resolve("second"));
        expect(result.current).toEqual({ settled: true, value: "second" });
    });
});
