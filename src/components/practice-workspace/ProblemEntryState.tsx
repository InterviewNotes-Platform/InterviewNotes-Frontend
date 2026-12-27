"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useKeyedSession } from "@/components/practice-workspace/practiceSession";

/**
 * The one per-Problem practice-entry state the reader page shares (RD-1 §6): the Practice-first line and the summary
 * place must answer from the same capability and attempt reads as the Practice card, and no surface may add a request
 * of its own. The card stays the one reader; as its reads answer it publishes here, and the sibling surfaces derive.
 */
export interface PracticeEntryReport {
   /** Where the card's capability read stands. */
   availability: "checking" | "ready" | "not-ready" | "service-unavailable" | "check-failed" | "signed-out";
   /** A submitted, evaluating, evaluated, failed-evaluation or revealed attempt exists on this Problem. */
   terminalAttempt: boolean;
   /** The card's open-attempt read — its own or the outline's batched one, whichever the card itself uses — has answered. */
   activeResolved: boolean;
   /** The open attempt on this Problem when the read found one, null when it found none. Meaningless until activeResolved. */
   activeAttemptId: string | null;
}

interface ProblemEntryState {
   report: PracticeEntryReport | null;
   publish: (patch: Partial<PracticeEntryReport>) => void;
}

const ProblemEntryContext = createContext<ProblemEntryState | null>(null);

export function ProblemPracticeEntryProvider({ children, owner: givenOwner }: { children: ReactNode; owner?: string | null }) {
   // The report belongs to the session that made the reads: another account in the same open page starts again
   // from nothing — a finished attempt of reader A never opens reader B's box, and B's line waits for B's own check.
   const { generation } = useKeyedSession(givenOwner);
   const [state, setState] = useState<{ generation: number; report: PracticeEntryReport } | null>(null);
   const publish = useCallback(
      (patch: Partial<PracticeEntryReport>) => {
         setState((current) => ({
            generation,
            report: { availability: "checking", terminalAttempt: false, activeResolved: false, activeAttemptId: null, ...(current?.generation === generation ? current.report : null), ...patch },
         }));
      },
      [generation]
   );
   const report = state?.generation === generation ? state.report : null;
   const value = useMemo(() => ({ report, publish }), [report, publish]);
   return <ProblemEntryContext.Provider value={value}>{children}</ProblemEntryContext.Provider>;
}

/** The shared per-Problem report; null outside a Problem reader page. */
export function useProblemEntryState(): ProblemEntryState | null {
   return useContext(ProblemEntryContext);
}
