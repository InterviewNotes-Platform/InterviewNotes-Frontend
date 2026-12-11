"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { EvaluationBudgetOut } from "@/lib/practice-workspace/types";
import { usePracticeSession } from "./practiceSession";

export type EvaluationBudgetState =
   | { kind: "idle" }
   | { kind: "waiting" }
   | { kind: "loading" }
   | { kind: "ready"; budget: EvaluationBudgetOut }
   | { kind: "unavailable" };

type Fetched = Extract<EvaluationBudgetState, { kind: "ready" }> | Extract<EvaluationBudgetState, { kind: "unavailable" }>;

/**
 * The additive Decision 5 pre-submit read. It is fetched only for an active AI attempt while its submit confirmation is open,
 * and only after the workspace has no unsaved writes whose absence would make the answer stale. Any refusal or transport problem
 * is unavailable: the server remains the only authority at submit. The caller remounts this hook when `saved` changes, so a stale
 * answer is never reused after unsaved work.
 */
export function useEvaluationBudget(attemptId: string, saved: boolean) {
   const { client, signal } = usePracticeSession();
   const [fetched, setFetched] = useState<Fetched | null>(null);
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (!saved) return;
      let current = true;
      void client.getEvaluationBudget(attemptId, { signal }).then((result) => {
         if (!current || signal.aborted) return;
         setFetched(result.status === "ok" ? { kind: "ready", budget: result.data } : { kind: "unavailable" });
      });
      return () => {
         current = false;
      };
   }, [client, signal, attemptId, saved, attempt]);

   const refresh = useCallback(() => {
      setFetched(null);
      setAttempt((value) => value + 1);
   }, []);
   const state: EvaluationBudgetState = useMemo(() => (!saved ? { kind: "waiting" } : (fetched ?? { kind: "loading" })), [saved, fetched]);
   return { state, refresh };
}
