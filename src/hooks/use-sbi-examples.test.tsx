import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { useSbiExamples } from "./use-sbi-examples";

const example = (year: number) => ({
    year,
    dimension: "Leadership",
    situation: "Situation",
    behavior: "Behavior",
    impact: "Impact",
});

beforeEach(() => localStorage.clear());

describe("useSbiExamples", () => {
    it("loads, adds, edits and deletes examples in localStorage", () => {
        const { result } = renderHook(() => useSbiExamples());
        expect(result.current.isLoaded).toBe(true);
        expect(result.current.examples).toEqual([]);

        act(() => result.current.addExample(example(2020)));
        act(() => result.current.addExample(example(2024)));
        expect(result.current.examples.map((entry) => entry.year)).toEqual([2024, 2020]);
        expect(JSON.parse(localStorage.getItem("sbi_examples") ?? "[]")).toHaveLength(2);

        const edited = result.current.examples[1];
        act(() => result.current.editExample(edited.id, { situation: "Edited" }));
        expect(result.current.examples.find((entry) => entry.id === edited.id)?.situation).toBe("Edited");

        act(() => result.current.deleteExample(edited.id));
        expect(result.current.examples.map((entry) => entry.id)).not.toContain(edited.id);
        expect(JSON.parse(localStorage.getItem("sbi_examples") ?? "[]")).toHaveLength(1);
    });

    it("treats malformed stored JSON as empty", () => {
        localStorage.setItem("sbi_examples", "not json");
        const { result } = renderHook(() => useSbiExamples());
        expect(result.current.examples).toEqual([]);
    });
});
