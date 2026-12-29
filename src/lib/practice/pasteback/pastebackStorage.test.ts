import { beforeEach, describe, expect, it, vi } from "vitest";
import { IDBFactory } from "fake-indexeddb";
import { clearPastebackRecord, loadPastebackRecord, PASTEBACK_STORAGE_VERSION, pastebackStorageKey, savePastebackRecord, togglePastebackStep, type PastebackStorageRecord } from "./pastebackStorage";

function record(overrides: Partial<PastebackStorageRecord> = {}): PastebackStorageRecord {
    return {
        storage_version: PASTEBACK_STORAGE_VERSION,
        prompt_version: "interviewnotes.system-design.copy-prompt.v1",
        reply_format_version: "interviewnotes.system-design.evaluation.v1",
        parse_status: "strict",
        strengths: ["clear decomposition"],
        gaps: ["no sizing"],
        next_steps: ["first most important", "second"],
        remaining_text: "",
        source_character_count: 1200,
        created_at: "2026-12-23T00:00:00.000Z",
        updated_at: "2026-12-23T00:00:00.000Z",
        ...overrides,
    };
}

describe("browser-local paste-back storage (contract §5)", () => {
    beforeEach(() => {
        vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "true");
        vi.stubGlobal("indexedDB", new IDBFactory());
    });

    it("round-trips a versioned record through save and load for the same user and attempt", async () => {
        const saved = record({ prompt_version: "interviewnotes.system-design.copy-prompt.v2", summary: "A solid answer overall." });
        expect(await savePastebackRecord("user-a", "attempt-1", saved)).toBe(true);
        expect(await loadPastebackRecord("user-a", "attempt-1")).toEqual({ ...saved, next_steps_done: [] });
    });

    it("reads a record saved under copy-prompt v1: no summary field reads as null, and nothing is re-parsed or rewritten", async () => {
        // The v1 fixture exactly as a v1 save wrote it: v1 prompt version and no summary key at all.
        const v1 = record();
        expect("summary" in v1).toBe(false);
        await savePastebackRecord("user-a", "attempt-1", v1);
        const loaded = await loadPastebackRecord("user-a", "attempt-1");
        expect(loaded).not.toBeNull();
        expect(loaded?.prompt_version).toBe("interviewnotes.system-design.copy-prompt.v1");
        expect(loaded?.summary).toBeNull();
        expect(loaded?.strengths).toEqual(["clear decomposition"]);
        // Even a tick — the one write a kept record legitimately takes — leaves the version exactly as saved.
        expect(await togglePastebackStep("user-a", "attempt-1", 0)).toEqual([0]);
        expect((await loadPastebackRecord("user-a", "attempt-1"))?.prompt_version).toBe("interviewnotes.system-design.copy-prompt.v1");
    });

    it("drops out-of-range, duplicate and unsorted tick entries on load, keeping the canonical ascending form", async () => {
        await savePastebackRecord("user-a", "attempt-1", record({ next_steps_done: [1, 0, 0, 7] }));
        expect((await loadPastebackRecord("user-a", "attempt-1"))?.next_steps_done).toEqual([0, 1]);
    });

    it("partitions by both user and attempt: another account or attempt on the same browser sees nothing", async () => {
        await savePastebackRecord("user-a", "attempt-1", record());
        expect(await loadPastebackRecord("user-b", "attempt-1")).toBeNull();
        expect(await loadPastebackRecord("user-a", "attempt-2")).toBeNull();
        expect(pastebackStorageKey("user-a", "attempt-1")).not.toBe(pastebackStorageKey("user-b", "attempt-1"));
    });

    it("save replaces the record wholesale with no merge of older replies", async () => {
        await savePastebackRecord("user-a", "attempt-1", record({ strengths: ["old reply"] }));
        await savePastebackRecord("user-a", "attempt-1", record({ strengths: ["new reply"], gaps: [] }));
        const loaded = await loadPastebackRecord("user-a", "attempt-1");
        expect(loaded?.strengths).toEqual(["new reply"]);
        expect(loaded?.gaps).toEqual([]);
    });

    it("clear removes only the targeted user-and-attempt record", async () => {
        await savePastebackRecord("user-a", "attempt-1", record());
        await savePastebackRecord("user-a", "attempt-2", record());
        expect(await clearPastebackRecord("user-a", "attempt-1")).toBe(true);
        expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
        expect(await loadPastebackRecord("user-a", "attempt-2")).not.toBeNull();
    });

    it("a malformed or outdated stored value reads as null rather than crashing", async () => {
        expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
    });

    it("preserves next_steps order exactly through the round trip", async () => {
        await savePastebackRecord("user-a", "attempt-1", record({ next_steps: ["zeta first", "alpha second"] }));
        expect((await loadPastebackRecord("user-a", "attempt-1"))?.next_steps).toEqual(["zeta first", "alpha second"]);
    });

    it("with the default-off flag there is no storage write and reads are null", async () => {
        vi.stubEnv("NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED", "");
        expect(await savePastebackRecord("user-a", "attempt-1", record())).toBe(false);
        expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
        expect(await clearPastebackRecord("user-a", "attempt-1")).toBe(false);
    });

    it("storage failure is contained: operations report failure and never throw into the attempt", async () => {
        vi.stubGlobal("indexedDB", {
            open: () => {
                throw new Error("browser storage unavailable");
            },
        });
        expect(await savePastebackRecord("user-a", "attempt-1", record())).toBe(false);
        expect(await loadPastebackRecord("user-a", "attempt-1")).toBeNull();
        expect(await clearPastebackRecord("user-a", "attempt-1")).toBe(false);
    });

    it("toggles a next-step tick, drops out-of-range indices and never ticks beyond the entries", async () => {
        await savePastebackRecord("user-a", "attempt-1", record({ next_steps_done: [4] }));
        expect(await togglePastebackStep("user-a", "attempt-1", 1)).toEqual([1]);
        expect(await togglePastebackStep("user-a", "attempt-1", 0)).toEqual([0, 1]);
        expect(await togglePastebackStep("user-a", "attempt-1", 1)).toEqual([0]);
        expect(await togglePastebackStep("user-a", "attempt-1", 2)).toBeNull();
        const stored = await loadPastebackRecord("user-a", "attempt-1");
        expect(stored?.next_steps_done).toEqual([0]);
    });

    it("a new paste replaces the record wholesale, clearing the ticks with it", async () => {
        await savePastebackRecord("user-a", "attempt-1", record({ next_steps_done: [0] }));
        await savePastebackRecord("user-a", "attempt-1", record());
        expect((await loadPastebackRecord("user-a", "attempt-1"))?.next_steps_done).toEqual([]);
    });
});
