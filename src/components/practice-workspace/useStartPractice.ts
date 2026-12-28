"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { PRACTICE_AI_NOTICE, PRACTICE_AI_TERMS_VERSION, PRACTICE_DATA_NOTICE, PRACTICE_TERMS_VERSION } from "@/lib/practice-terms";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import { newIdempotencyKey, type PracticeClient, type PracticeFailure } from "@/lib/practice-workspace/client";
import type { ConsentDocumentStatus, Seniority } from "@/lib/practice-workspace/types";
import { markPracticed } from "@/lib/practice/practiced";

export type StartStep =
   | { kind: "idle" }
   | { kind: "checking" }
   | { kind: "starting" }
   | { kind: "acknowledge"; document: "practice-data" | "practice-ai"; version: string; note?: string; busy?: boolean }
   | { kind: "failed"; message: string; retry: "start" | "choose"; historyLink?: boolean }
   | { kind: "closed" };

const FAILURE: Partial<Record<NonNullable<PracticeFailure["code"]>, string>> = {
   practice_not_ready: "This Problem is not ready for practice yet.",
   practice_disabled: "Practice is not available right now.",
   content_withdrawn: "This Problem is no longer available for practice.",
   ai_disabled: "AI-guided practice is not available right now. You can still practice self-guided.",
   ai_unavailable: "AI-guided practice is not available right now. You can still practice self-guided.",
};

export const START_COPY = { PRACTICE_AI_NOTICE, PRACTICE_DATA_NOTICE };

/**
 * The start-attempt operation StartPracticeDialog has always run, as a headless state machine the practice card can
 * drive without the dialog (N4): choose a seniority, read the practice-data acknowledgement when the server says one
 * is needed, create the attempt, open the workspace. Same rules: one idempotency key per operation across retries, no
 * second click while one request is in the air, fail closed on a missing or unknown required notice version, and the
 * learner's default seniority written back best-effort only from a read version.
 */
export function useStartPractice({ contentId, client, signal }: { contentId: string; client: PracticeClient | null; signal: AbortSignal | null }) {
   // The card calls this hook before the session binds (hooks may not be conditional); every operation is inert
   // until both exist, and the controls that fire them only render once they do.
   const router = useRouter();
   const [step, setStep] = useState<StartStep>({ kind: "idle" });
   const inflight = useRef(false);
   const operation = useRef<{ seniority: Seniority; mode: "self" | "ai"; key: string } | null>(null);
   const preference = useRef<{ seniority: Seniority | null; version: number } | null>(null);
   const choice = useRef<{ seniority: Seniority; mode: "self" | "ai" } | null>(null);

   async function readPreference(seniorities: readonly Seniority[]): Promise<Seniority | null> {
      if (!client || !signal) return null;
      const result = await client.getPreference();
      if (signal.aborted || result.status !== "ok") return null;
      const { default_seniority: saved, version }: { default_seniority?: unknown; version?: unknown } = result.data ?? {};
      if (typeof version !== "number" || !Number.isInteger(version) || version < 0) return null;
      preference.current = { seniority: typeof saved === "string" ? (saved as Seniority) : null, version };
      return typeof saved === "string" && (seniorities as readonly string[]).includes(saved) ? (saved as Seniority) : null;
   }

   function rememberPreference(seniority: Seniority) {
      if (!client) return;
      const read = preference.current;
      if (read === null || read.seniority === seniority) return;
      preference.current = null;
      void client.putPreference({ default_seniority: seniority, version: read.version === 0 ? null : read.version });
   }

   async function create(seniority: Seniority, mode: "self" | "ai") {
      if (!client || !signal || inflight.current) return;
      inflight.current = true;
      setStep({ kind: "starting" });
      if (operation.current?.seniority !== seniority || operation.current.mode !== mode) operation.current = { seniority, mode, key: newIdempotencyKey() };
      const result = await client.createAttempt({ content_id: contentId, mode, target_seniority: seniority }, operation.current.key, { signal });
      inflight.current = false;
      if (signal.aborted) return;
      if (result.status === "ok") {
         operation.current = null;
         // The reader has practiced now and for good (MO-1 v1.1 §4): the flag is written at creation exactly as
         // the attempts read writes it — the compact view itself waits for the next visit, never moving this one.
         markPracticed();
         rememberPreference(seniority);
         setStep({ kind: "closed" });
         router.push(`/practice/attempts/${encodeURIComponent(result.data.id)}`);
         return;
      }
      if (result.status === "unavailable") {
         setStep({ kind: "failed", retry: "start", message: "We could not confirm that your attempt started. Nothing was lost; try again and we will not start a second one." });
         return;
      }
      const keep = result.status === "failed" && result.code === "request_in_progress";
      if (!keep) operation.current = null;
      if (result.status === "unauthenticated") return setStep({ kind: "failed", retry: "choose", message: "Your session has ended. Sign in again to start practice." });
      if (result.status === "disabled" || result.status === "notFound") return setStep({ kind: "failed", retry: "choose", message: "Practice is not available right now." });
      if (result.code === "consent_version_stale" || result.code === "ai_consent_required") return void begin(seniority, mode);
      if (result.code === "validation_error") return setStep({ kind: "failed", retry: "choose", message: "That bar is not available for this Problem. Choose another." });
      if (result.code === "attempt_limit_reached") return setStep({ kind: "failed", retry: "choose", historyLink: true, message: "You have reached the limit of active attempts. Resume or end one from your attempts, then start again." });
      if (result.code === "request_in_progress") return setStep({ kind: "failed", retry: "start", message: "Your attempt is still being started. Give it a moment, then try again." });
      if (result.status === "failed" && result.code === "ai_quota_exhausted") return setStep({ kind: "failed", retry: "choose", message: quotaMessage(result) });
      if (result.status === "failed" && result.code === "ai_busy") return setStep({ kind: "failed", retry: "start", message: AI_BUSY_MESSAGE });
      setStep({ kind: "failed", retry: "start", message: (result.code && FAILURE[result.code]) || "We could not start your attempt. Nothing was lost." });
   }

   /** Read the consent status first: an accepted notice goes straight on; a missing version fails closed. */
   async function begin(seniority: Seniority, mode: "self" | "ai") {
      if (!client || !signal || inflight.current) return;
      inflight.current = true;
      choice.current = { seniority, mode };
      setStep({ kind: "checking" });
      const result = await client.getConsent({ signal });
      inflight.current = false;
      if (signal.aborted) return;
      if (result.status !== "ok") {
         return setStep({ kind: "failed", retry: "start", message: result.status === "unauthenticated" ? "Your session has ended. Sign in again to start practice." : "We could not check the practice notice, so nothing was started. Try again." });
      }
      const document: ConsentDocumentStatus = result.data.practice_data;
      if (!(document.state === "accepted" && document.accepted_version !== null && document.accepted_version === document.required_version)) {
         if (document.required_version === null || document.required_version !== PRACTICE_TERMS_VERSION) {
            return setStep({ kind: "failed", retry: "choose", message: "Practice is not available right now." });
         }
         return setStep({ kind: "acknowledge", document: "practice-data", version: document.required_version, note: document.state === "outdated" ? PRACTICE_DATA_NOTICE.changedNote : undefined });
      }
      if (mode === "ai") {
         const ai: ConsentDocumentStatus = result.data.practice_ai;
         if (!(ai.state === "accepted" && ai.accepted_version !== null && ai.accepted_version === ai.required_version)) {
            if (ai.required_version === null || ai.required_version !== PRACTICE_AI_TERMS_VERSION) {
               return setStep({ kind: "failed", retry: "choose", message: "AI-guided practice is not available right now. You can still practice self-guided." });
            }
            return setStep({ kind: "acknowledge", document: "practice-ai", version: ai.required_version, note: ai.state === "outdated" ? PRACTICE_AI_NOTICE.changedNote : undefined });
         }
      }
      return void create(seniority, mode);
   }

   async function accept() {
      if (!client || !signal || step.kind !== "acknowledge" || step.busy || choice.current === null || inflight.current) return;
      inflight.current = true;
      const version = step.version;
      const { seniority, mode } = choice.current;
      setStep({ ...step, busy: true, note: undefined });
      const result = await client.postConsent({ document_id: step.document, document_version: version }, { signal });
      inflight.current = false;
      if (signal.aborted) return;
      if (result.status === "ok") {
         if (step.document === "practice-data" && mode === "ai") return void begin(seniority, mode);
         return void create(seniority, mode);
      }
      if (result.status === "failed" && (result.code === "consent_version_stale" || result.code === "ai_consent_required")) return void begin(seniority, mode);
      setStep({ kind: "acknowledge", document: step.document, version, note: result.status === "unauthenticated" ? "Your session has ended. Sign in again to continue." : "We could not record your choice. Nothing was started; try again." });
   }

   function reset() {
      if (step.kind === "acknowledge" && step.busy) return;
      if (step.kind === "checking" || step.kind === "starting") return;
      operation.current = null;
      setStep({ kind: "idle" });
   }

   return { step, begin, accept, reset, readPreference, busy: step.kind === "checking" || step.kind === "starting" || (step.kind === "acknowledge" && step.busy === true) };
}
