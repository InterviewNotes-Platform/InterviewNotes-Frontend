import type { ExperienceGraph } from "./types";

/**
 * Prototype-only persistence of the synthetic lab graph in this browser. It is not the product contract: the product
 * stores the graph server-side with durable claim revisions (specs `behavioral-v2/spec.md` §2). Undo history is kept
 * in memory only and is lost on reload.
 */
export const STORAGE_KEY = "behavioral-lab:v1";
export const STORAGE_SCHEMA = 2;

const ARRAYS = ["experiences", "claims", "stories", "mappings", "competencies", "questions", "missions", "ladder"] as const;

function isGraph(value: unknown): value is ExperienceGraph {
    if (!value || typeof value !== "object") return false;
    const g = value as Record<string, unknown>;
    if (!ARRAYS.every((k) => Array.isArray(g[k]))) return false;
    const claimsOk = (g.claims as unknown[]).every((c) => {
        const r = c as Record<string, unknown>;
        return typeof r?.id === "string" && typeof r.text === "string" && ["suggested", "confirmed", "rejected"].includes(r.status as string);
    });
    const storiesOk = (g.stories as unknown[]).every((s) => {
        const r = s as Record<string, unknown>;
        return typeof r?.id === "string" && Array.isArray(r.claimIds) && Array.isArray(r.experienceIds);
    });
    return claimsOk && storiesOk;
}

/** The saved graph, or null when nothing valid is saved; an old schema or a corrupt payload is discarded. */
export function readSaved(store?: Pick<Storage, "getItem" | "removeItem">): ExperienceGraph | null {
    let storage: Pick<Storage, "getItem" | "removeItem"> | undefined;
    try {
        // Reading `window.localStorage` itself throws when the browser blocks storage.
        storage = store ?? window.localStorage;
        const raw = storage.getItem(STORAGE_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as { schema?: unknown; graph?: unknown };
        if (parsed?.schema === STORAGE_SCHEMA && isGraph(parsed.graph)) return parsed.graph;
        storage.removeItem(STORAGE_KEY);
        return null;
    } catch {
        try {
            storage?.removeItem(STORAGE_KEY);
        } catch {
            // Storage is blocked; the lab runs in memory.
        }
        return null;
    }
}

export function writeSaved(graph: ExperienceGraph, store?: Pick<Storage, "setItem">) {
    try {
        (store ?? window.localStorage).setItem(STORAGE_KEY, JSON.stringify({ schema: STORAGE_SCHEMA, graph }));
    } catch {
        // Not persisted (blocked or full); the in-memory graph still works.
    }
}
