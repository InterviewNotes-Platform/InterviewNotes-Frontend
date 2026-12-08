"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";
import type { SbiExample } from "@/lib/types";

const STORAGE_KEY = "sbi_examples";
const listeners = new Set<() => void>();

function parseExamples(raw: string | null): SbiExample[] {
    if (!raw) return [];
    try {
        return JSON.parse(raw) as SbiExample[];
    } catch {
        return [];
    }
}

function readRaw() {
    return localStorage.getItem(STORAGE_KEY);
}

function subscribe(onChange: () => void) {
    listeners.add(onChange);
    window.addEventListener("storage", onChange);
    return () => {
        listeners.delete(onChange);
        window.removeEventListener("storage", onChange);
    };
}

function notify() {
    for (const listener of listeners) listener();
}

function saveExamples(examples: SbiExample[]) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(examples));
    notify();
}

function writeExamples(update: (examples: SbiExample[]) => SbiExample[]) {
    saveExamples(update(parseExamples(readRaw())));
}

const noSubscription = () => () => undefined;

export function useSbiExamples() {
    const raw = useSyncExternalStore(subscribe, readRaw, () => null);
    const isLoaded = useSyncExternalStore(noSubscription, () => true, () => false);
    const examples = useMemo(() => parseExamples(raw), [raw]);

    const addExample = useCallback((example: Omit<SbiExample, "id" | "createdAt">) => {
        const newExample: SbiExample = {
            ...example,
            id: crypto.randomUUID(),
            createdAt: new Date().toISOString(),
        };
        writeExamples((previous) => [...previous, newExample].sort((a, b) => b.year - a.year));
    }, []);

    const deleteExample = useCallback((id: string) => {
        writeExamples((previous) => previous.filter((example) => example.id !== id));
    }, []);

    const editExample = useCallback((id: string, updates: Partial<Omit<SbiExample, "id" | "createdAt">>) => {
        writeExamples((previous) =>
            previous
                .map((example) => (example.id === id ? { ...example, ...updates } : example))
                .sort((a, b) => b.year - a.year)
        );
    }, []);

    return { examples, isLoaded, addExample, deleteExample, editExample };
}
