import { describe, expect, it, vi } from "vitest";
import { SAMPLE_GRAPH } from "./fixture";
import { readSaved, STORAGE_KEY, STORAGE_SCHEMA, writeSaved } from "./storage";

function memory() {
    const map = new Map<string, string>();
    return {
        map,
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
    };
}

describe("lab storage", () => {
    it("round-trips the graph under a schema version", () => {
        const s = memory();
        writeSaved(SAMPLE_GRAPH, s);
        expect(JSON.parse(s.map.get(STORAGE_KEY)!).schema).toBe(STORAGE_SCHEMA);
        expect(readSaved(s)).toEqual(SAMPLE_GRAPH);
    });

    it.each([
        ["corrupt JSON", "{not json"],
        ["an unversioned graph from an earlier build", JSON.stringify(SAMPLE_GRAPH)],
        ["another schema version", JSON.stringify({ schema: STORAGE_SCHEMA + 1, graph: SAMPLE_GRAPH })],
        ["a payload of the wrong shape", JSON.stringify({ schema: STORAGE_SCHEMA, graph: { ...SAMPLE_GRAPH, claims: [{ id: 1 }] } })],
    ])("discards %s", (_, raw) => {
        const s = memory();
        s.map.set(STORAGE_KEY, raw);
        expect(readSaved(s)).toBeNull();
        expect(s.map.has(STORAGE_KEY)).toBe(false);
    });

    it("runs without persistence when storage is blocked or full", () => {
        const blocked = {
            getItem: () => {
                throw new Error("SecurityError");
            },
            removeItem: () => {
                throw new Error("SecurityError");
            },
            setItem: () => {
                throw new Error("QuotaExceededError");
            },
        };
        expect(readSaved(blocked)).toBeNull();
        expect(() => writeSaved(SAMPLE_GRAPH, blocked)).not.toThrow();
    });

    it("runs without persistence when the browser blocks localStorage itself", () => {
        const spy = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
            throw new Error("SecurityError");
        });
        try {
            expect(readSaved()).toBeNull();
            expect(() => writeSaved(SAMPLE_GRAPH)).not.toThrow();
        } finally {
            spy.mockRestore();
        }
    });
});
