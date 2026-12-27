"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

/**
 * The one per-Problem practice-entry state the reader page shares (RD-1 §6): the Practise-first line and the summary
 * place must answer from the same capability and attempt reads as the Practise card, and no surface may add a request
 * of its own. The card stays the one reader; as its reads answer it publishes here, and the sibling surfaces derive.
 */
export interface PracticeEntryReport {
   /** Where the card's capability read stands. */
   availability: "checking" | "ready" | "not-ready" | "service-unavailable" | "check-failed" | "signed-out";
   /** A submitted, evaluating, evaluated, failed-evaluation or revealed attempt exists on this Problem. */
   terminalAttempt: boolean;
}

interface ProblemEntryState {
   report: PracticeEntryReport | null;
   publish: (patch: Partial<PracticeEntryReport>) => void;
}

const ProblemEntryContext = createContext<ProblemEntryState | null>(null);

export function ProblemPracticeEntryProvider({ children }: { children: ReactNode }) {
   const [report, setReport] = useState<PracticeEntryReport | null>(null);
   const publish = useCallback((patch: Partial<PracticeEntryReport>) => {
      setReport((current) => ({ availability: "checking", terminalAttempt: false, ...current, ...patch }));
   }, []);
   const value = useMemo(() => ({ report, publish }), [report, publish]);
   return <ProblemEntryContext.Provider value={value}>{children}</ProblemEntryContext.Provider>;
}

/** The shared per-Problem report; null outside a Problem reader page. */
export function useProblemEntryState(): ProblemEntryState | null {
   return useContext(ProblemEntryContext);
}
