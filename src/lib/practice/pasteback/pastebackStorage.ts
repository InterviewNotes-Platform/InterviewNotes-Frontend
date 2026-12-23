/**
 * Browser-local paste-back storage interface (specs free-paste-back-contract §5). Provisional and
 * non-visual: records stay in this browser on this device; there is no server write, export row,
 * deletion dependency or cross-device sync. The interface exists so browser storage can later be
 * replaced by owner-approved account storage without changing the parser. Uses IndexedDB only —
 * localStorage, sessionStorage, cookies, the URL and the fragment remain prohibited for this content.
 * Storage failure never corrupts the attempt and never sends the content anywhere.
 */

import { pastebackEnabled } from "./pastebackEnabled";

export const PASTEBACK_STORAGE_VERSION = "interviewnotes.practice.pasteback-storage.v1";

export interface PastebackStorageRecord {
    storage_version: typeof PASTEBACK_STORAGE_VERSION;
    prompt_version: string;
    reply_format_version: string | null;
    parse_status: "strict" | "fallback";
    strengths: string[];
    gaps: string[];
    next_steps: string[];
    remaining_text: string;
    /** Untrimmed pasted input length in JavaScript UTF-16 code units. */
    source_character_count: number;
    created_at: string;
    updated_at: string;
    /**
     * Additive next-step checklist state (paste-back showcase design v2 item 5): the indices of
     * `next_steps` the learner ticked on this browser. Ticks are private to this browser and never
     * count as progress. Absent in records written before the checklist existed; reads default to
     * empty. Out-of-range indices (the record was replaced by a new paste) are dropped on read.
     */
    next_steps_done?: number[];
}

const DATABASE_NAME = "interviewnotes-pasteback";
const STORE_NAME = "records";

function database(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        const request = indexedDB.open(DATABASE_NAME, 1);
        request.onupgradeneeded = () => {
            if (!request.result.objectStoreNames.contains(STORE_NAME)) request.result.createObjectStore(STORE_NAME);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
    });
}

/** Storage keys partition by both user and attempt (contract §5): a different signed-in account on
    the same browser must never be shown the record. */
export function pastebackStorageKey(userId: string, attemptId: string): string {
    return `${userId}/${attemptId}`;
}

function transact<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
    return database().then(
        (db) =>
            new Promise<T>((resolve, reject) => {
                const transaction = db.transaction(STORE_NAME, mode);
                const request = run(transaction.objectStore(STORE_NAME));
                request.onsuccess = () => resolve(request.result);
                request.onerror = () => reject(request.error);
                transaction.oncomplete = () => db.close();
            }),
    );
}

function validRecord(value: unknown): value is PastebackStorageRecord {
    if (typeof value !== "object" || value === null) return false;
    const record = value as Record<string, unknown>;
    return (
        record.storage_version === PASTEBACK_STORAGE_VERSION &&
        typeof record.prompt_version === "string" &&
        (typeof record.reply_format_version === "string" || record.reply_format_version === null) &&
        (record.parse_status === "strict" || record.parse_status === "fallback") &&
        Array.isArray(record.strengths) &&
        Array.isArray(record.gaps) &&
        Array.isArray(record.next_steps) &&
        typeof record.remaining_text === "string" &&
        typeof record.source_character_count === "number" &&
        typeof record.created_at === "string" &&
        typeof record.updated_at === "string" &&
        (record.next_steps_done === undefined || (Array.isArray(record.next_steps_done) && record.next_steps_done.every((index) => Number.isSafeInteger(index) && (index as number) >= 0)))
    );
}

/** The record for that signed-in learner and attempt on this browser, or null — including when the
    feature flag is off, storage is unavailable, or the stored value is not a current-version record. */
export async function loadPastebackRecord(userId: string, attemptId: string): Promise<PastebackStorageRecord | null> {
    if (!pastebackEnabled()) return null;
    try {
        const value = await transact<unknown>("readonly", (store) => store.get(pastebackStorageKey(userId, attemptId)) as IDBRequest<unknown>);
        return validRecord(value) ? value : null;
    } catch {
        return null;
    }
}

/** Replace the record for that learner and attempt after a new explicit paste action — never an
    automatic merge with older replies (contract §5). Returns false when the flag is off or storage
    fails; failure never sends the content anywhere. */
export async function savePastebackRecord(userId: string, attemptId: string, record: PastebackStorageRecord): Promise<boolean> {
    if (!pastebackEnabled()) return false;
    try {
        await transact("readwrite", (store) => store.put(record, pastebackStorageKey(userId, attemptId)));
        return true;
    } catch {
        return false;
    }
}

/** Remove the browser-local record for that learner and attempt. Returns false when the flag is off
    or storage fails. */
export async function clearPastebackRecord(userId: string, attemptId: string): Promise<boolean> {
    if (!pastebackEnabled()) return false;
    try {
        await transact("readwrite", (store) => store.delete(pastebackStorageKey(userId, attemptId)));
        return true;
    } catch {
        return false;
    }
}

/**
 * Tick or untick one next step of the stored record (design v2 item 5). Loads the record, flips the
 * index, drops indices that no longer point at a `next_steps` entry, and writes it back with a fresh
 * `updated_at`. Returns the updated indices, or null when there is no record, the flag is off or
 * storage fails. Never a merge with the paste itself: a new paste replaces the whole record through
 * `savePastebackRecord`, which clears the ticks with it.
 */
export async function togglePastebackStep(userId: string, attemptId: string, stepIndex: number): Promise<number[] | null> {
    if (!pastebackEnabled()) return null;
    const record = await loadPastebackRecord(userId, attemptId);
    if (!record || stepIndex < 0 || stepIndex >= record.next_steps.length) return null;
    const current = new Set((record.next_steps_done ?? []).filter((index) => index < record.next_steps.length));
    if (current.has(stepIndex)) current.delete(stepIndex);
    else current.add(stepIndex);
    const next_steps_done = [...current].sort((a, b) => a - b);
    const saved = await savePastebackRecord(userId, attemptId, { ...record, next_steps_done, updated_at: new Date().toISOString() });
    return saved ? next_steps_done : null;
}
