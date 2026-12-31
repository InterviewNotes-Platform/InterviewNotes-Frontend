"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { newIdempotencyKey, type PracticeResult } from "@/lib/practice-workspace/client";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import { readAiResume, writeAiResume, type ResumeAction, type StoredAiOperation } from "@/lib/practice-workspace/aiResume";
import { STAGE_COPY } from "@/lib/practice-workspace/stages";
import type { CheckOut, NudgeOut, Position, TranscriptEventOut, TranscriptPendingOut, TurnOut } from "@/lib/practice-workspace/types";
import { usePracticeSession } from "./practiceSession";

type Speaker = "learner" | "interviewer" | "check";
interface Entry {
   id: string;
   speaker: Speaker;
   text: string;
   position: Position | null;
   detail?: string[];
}

type Action = ResumeAction;
type Failure = { action: Action; position: Position; message: string; retryable: boolean; unknown: boolean };
type Operation = { key: string; position: Position; body?: string; startedAt: string; baselineCount?: number };

/** Learner-readable M2 failures. `ai_busy` never earns an upgrade prompt: capacity is not entitlement. */
function messageFor(result: PracticeResult<unknown>): { message: string; retryable: boolean } {
   if (result.status === "unavailable") return { message: "We could not confirm that the AI received your request. Try again; nothing is sent twice.", retryable: true };
   if (result.status === "unauthenticated") return { message: "Your session has ended. Sign in again to continue.", retryable: false };
   if (result.status === "failed" && result.code === "ai_consent_required") return { message: "AI-guided practice needs your current consent before the interviewer can continue.", retryable: false };
   if (result.status === "failed" && result.code === "ai_quota_exhausted") return { message: quotaMessage(result), retryable: false };
   if (result.status === "failed" && result.code === "ai_busy") return { message: AI_BUSY_MESSAGE, retryable: true };
   if (result.status === "failed" && result.code === "ai_unavailable") return { message: "AI-guided practice is unavailable right now. Your written work is unaffected.", retryable: true };
   if (result.status === "failed" && result.code === "request_in_progress") return { message: "That request is still being processed. Try again in a moment; the same request is not duplicated.", retryable: true };
   if (result.status === "failed" && result.code === "idempotency_conflict") return { message: "That request was already started with different content. Change it, then send it again.", retryable: false };
   return { message: "The AI interviewer could not answer just now. Your written work is unaffected.", retryable: true };
}

function entryOf(event: TranscriptEventOut): Entry | null {
   // A posed follow-up is already represented by its interviewer event; showing both duplicates one server-side action.
   if (event.kind === "followup_posed") return null;
   if (event.kind === "learner") return { id: event.event_id, speaker: "learner", text: event.text, position: event.position };
   if (event.kind === "stage_check") {
      return {
         id: event.event_id,
         speaker: "check",
         text: event.check?.summary ?? event.text,
         position: event.position,
         detail: event.check?.questions.map((question) => question.text) ?? [],
      };
   }
   return { id: event.event_id, speaker: "interviewer", text: event.interviewer?.message ?? event.text, position: event.position };
}

function mergeEntries(server: Entry[], local: Entry[]): Entry[] {
   const seen = new Set(server.map((entry) => entry.id));
   return [...server, ...local.filter((entry) => !seen.has(entry.id))];
}

function internalOperations(stored: Partial<Record<Action, StoredAiOperation>>): Partial<Record<Action, Operation>> {
   const operations: Partial<Record<Action, Operation>> = {};
   for (const [action, operation] of Object.entries(stored) as [Action, StoredAiOperation][]) {
      operations[action] = { key: operation.idempotency_key, position: operation.position, body: operation.body?.text, startedAt: operation.started_at, baselineCount: operation.baseline_count };
   }
   return operations;
}

function storedOperations(operations: Partial<Record<Action, Operation>>): Partial<Record<Action, StoredAiOperation>> {
   const stored: Partial<Record<Action, StoredAiOperation>> = {};
   for (const [action, operation] of Object.entries(operations) as [Action, Operation][]) {
      stored[action] = {
         idempotency_key: operation.key,
         position: operation.position,
         body: operation.body === undefined ? undefined : { text: operation.body },
         started_at: operation.startedAt,
         baseline_count: operation.baselineCount,
      };
   }
   return stored;
}

function operationMatches(action: Action, operation: Operation, event: TranscriptEventOut): boolean {
   if (event.position !== operation.position) return false;
   if (action === "turn") return event.kind === "learner" && event.text === operation.body;
   if (action === "nudge") return event.kind === "interviewer";
   return event.kind === "stage_check";
}

function operationBaseline(action: Action, operation: Pick<Operation, "position" | "body">, entries: Entry[]): number {
   return entries.filter((entry) => {
      if (entry.position !== operation.position) return false;
      if (action === "turn") return entry.speaker === "learner" && entry.text === operation.body;
      if (action === "nudge") return entry.speaker === "interviewer";
      return entry.speaker === "check";
   }).length;
}

function operationResolved(action: Action, operation: Operation, events: TranscriptEventOut[]): boolean {
   const matches = events.filter((event) => operationMatches(action, operation, event));
   if (operation.baselineCount !== undefined) return matches.length > operation.baselineCount;
   // Operations written before the baseline existed fall back to their original timestamp comparison.
   const started = Date.parse(operation.startedAt);
   return matches.some((event) => Date.parse(event.created_at) >= started);
}

function unknownFailure(action: Action, operation: Operation): Failure {
   return {
      action,
      position: operation.position,
      message: "We could not confirm that the AI received your request. Try again; nothing is sent twice.",
      retryable: true,
      unknown: true,
   };
}

function pendingMessage(pending: TranscriptPendingOut[]): string | null {
   if (pending.some((item) => item.kind !== "interrupted")) return "An AI request is still being processed. It will appear here when it finishes; the same request is not duplicated.";
   if (pending.some((item) => item.kind === "interrupted")) return "A previous AI request was interrupted before it finished. It is not shown as answered; retype and send it if needed.";
   return null;
}

/**
 * The active AI attempt's interviewer panel: learner turns, stage checks and model nudges beside the stage editor. The panel
 * rehydrates from the server's additive M2 transcript, then keeps unresolved keyed operations and unsent drafts in tab-local
 * `sessionStorage` only until they succeed, are deleted, or the session ends. Browser closure therefore falls back to the
 * server transcript as the truth.
 *
 * An operation whose outcome is unknown is pinned to the stage and original body that created it. While it remains unresolved,
 * every new AI action is locked; the explicit retry reuses that operation rather than risking a duplicate or sending it to another stage.
 */
export function AiPracticePanel({
   attemptId,
   position,
   readOnly,
   interview = false,
   timeUp = false,
   onSettled,
}: {
   attemptId: string;
   position: Position;
   readOnly: boolean;
   /** Interview format: the server refuses nudges there, and the interviewer stops when the time is up. */
   interview?: boolean;
   /** The server-derived interview time is up: turns and checks are refused there, so the panel closes them plainly. */
   timeUp?: boolean | null;
   /** Every AI action re-reads the interview timer when it settles (the server pauses the clock while it works). */
   onSettled?: () => void;
}) {
   const { client, signal, owner } = usePracticeSession();
   const initialResume = useMemo(() => readAiResume(owner, attemptId), [owner, attemptId]);
   const [entries, setEntries] = useState<Entry[]>([]);
   const [drafts, setDrafts] = useState<Partial<Record<Position, string>>>(initialResume.drafts);
   const [busy, setBusy] = useState<Action | null>(null);
   const [failure, setFailure] = useState<Failure | null>(null);
   const [serverPending, setServerPending] = useState<TranscriptPendingOut[]>([]);
   const [hydrationError, setHydrationError] = useState<string | null>(null);
   const [hydrationLocked, setHydrationLocked] = useState(() => Object.keys(initialResume.operations).length > 0);
   const [refresh, setRefresh] = useState(0);
   const operations = useRef<Partial<Record<Action, Operation>>>(internalOperations(initialResume.operations));
   const draftsRef = useRef(drafts);
   const entriesRef = useRef<Entry[]>([]);
   const hydrationReady = useRef<Promise<void>>(Promise.resolve());
   const transcriptReady = useRef(false);
   const draft = drafts[position] ?? "";
   const unknown = failure?.unknown === true;
   const liveServerPending = serverPending.some((item) => item.kind !== "interrupted");

   function persist(nextOperations = operations.current, nextDrafts = draftsRef.current) {
      writeAiResume(owner, attemptId, { drafts: nextDrafts, operations: storedOperations(nextOperations) });
   }

   useEffect(() => {
      draftsRef.current = drafts;
      persist();
      // `persist` reads the latest operation ref; owner and attempt identify the storage key.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [drafts, owner, attemptId]);

   useEffect(() => {
      let current = true;
      let releaseHydration!: () => void;
      hydrationReady.current = new Promise<void>((resolve) => {
         releaseHydration = resolve;
      });
      transcriptReady.current = false;
      async function load() {
         const events: TranscriptEventOut[] = [];
         let pending: TranscriptPendingOut[] = [];
         let afterSeq = 0;
         for (;;) {
            const result = await client.getTranscript(attemptId, { afterSeq, limit: 200 }, { signal });
            if (!current || signal.aborted) return;
            if (result.status !== "ok") {
               setHydrationError(result.status === "unauthenticated" ? "Your session has ended. Sign in again to continue." : "The saved interview transcript could not be loaded just now. New written work is unaffected.");
               return;
            }
            const page = result.data.events;
            events.push(...page);
            pending = result.data.pending;
            const last = page.at(-1);
            if (page.length < 200 || !last || last.seq <= afterSeq) break;
            afterSeq = last.seq;
         }
         transcriptReady.current = true;
         setHydrationError(null);
         setHydrationLocked(false);
         const serverEntries = events.map(entryOf).filter((entry): entry is Entry => entry !== null);
         const mergedEntries = mergeEntries(serverEntries, entriesRef.current);
         entriesRef.current = mergedEntries;
         setEntries(mergedEntries);
         setServerPending(pending);

         const remaining = { ...operations.current };
         const nextDrafts = { ...draftsRef.current };
         let changed = false;
         let draftsChanged = false;
         for (const [action, operation] of Object.entries(remaining) as [Action, Operation][]) {
            if (operationResolved(action, operation, events)) {
               delete remaining[action];
               if (action === "turn" && operation.body !== undefined && nextDrafts[operation.position]?.trim() === operation.body) {
                  delete nextDrafts[operation.position];
                  draftsChanged = true;
               }
               changed = true;
            }
         }
         if (changed) {
            operations.current = remaining;
            if (draftsChanged) {
               draftsRef.current = nextDrafts;
               setDrafts(nextDrafts);
            }
            persist(remaining, nextDrafts);
         }
         setFailure((currentFailure) => {
            if (!currentFailure?.unknown) return currentFailure;
            return remaining[currentFailure.action] ? currentFailure : null;
         });
         const restored = Object.entries(remaining)[0] as [Action, Operation] | undefined;
         if (restored) setFailure((currentFailure) => currentFailure ?? unknownFailure(restored[0], restored[1]));
      }
      void load().finally(releaseHydration);
      return () => {
         current = false;
      };
      // `operations` and `persist` are refs/helpers for this attempt-bound panel.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [client, attemptId, signal, refresh]);

   useEffect(() => {
      if (!liveServerPending) return;
      const timer = setTimeout(() => setRefresh((value) => value + 1), 3000);
      return () => clearTimeout(timer);
   }, [liveServerPending, serverPending]);

   // A settled refusal belongs to the stage that produced it and needs no cross-stage banner. An unknown outcome stays visible everywhere:
   // its original operation may still be in flight, so it must not be forgotten or replaced.
   const visibleFailure = failure && (failure.unknown || failure.position === position) ? failure : null;
   const serverMessage = pendingMessage(serverPending);

   async function perform(action: Action, retry = false) {
      if (busy || readOnly || liveServerPending || hydrationLocked) return;
      // The server refuses turns and checks on an expired interview, and nudges in every interview; the panel closes both rather than offering a retry of a refusal.
      if (timeUp) return;
      if (interview && action === "nudge") return;
      const currentFailure = failure;
      if (currentFailure?.unknown && (!retry || currentFailure.action !== action || currentFailure.position !== position)) return;
      if (action === "turn" && draft.trim() === "" && !(retry && currentFailure?.unknown)) return;
      setBusy(action);
      await hydrationReady.current;
      if (signal.aborted || !transcriptReady.current) {
         setBusy(null);
         return;
      }
      setFailure(null);
      const previous = operations.current[action];
      const operation: Operation =
         retry && currentFailure?.unknown && previous
            ? previous
            : {
                 key: newIdempotencyKey(),
                 position,
                 body: action === "turn" ? draft.trim() : undefined,
                 startedAt: new Date().toISOString(),
                 baselineCount: operationBaseline(action, { position, body: action === "turn" ? draft.trim() : undefined }, entriesRef.current),
              };
      operations.current = { ...operations.current, [action]: operation };
      persist(operations.current);
      const result =
         action === "turn"
            ? await client.stageTurn(attemptId, operation.position, { text: operation.body ?? "" }, operation.key, { signal })
            : action === "nudge"
              ? await client.modelNudge(attemptId, operation.position, operation.key, { signal })
              : await client.stageCheck(attemptId, operation.position, operation.key, { signal });
      setBusy(null);
      // The server pauses the interview clock while this action is in flight; only now that it has settled —
      // refused or answered — does the timer read tell the truth about what the pause cost or saved.
      onSettled?.();
      if (signal.aborted) return;
      if (result.status !== "ok") {
         const refusal = messageFor(result);
         // A lost reply or a definite in-progress reply may still become the original operation, so its key, stage and body survive.
         // Every settled refusal is over: the next learner action uses a new key.
         const pending = result.status === "unavailable" || (result.status === "failed" && result.code === "request_in_progress");
         const nextOperations = { ...operations.current };
         if (!pending) delete nextOperations[action];
         operations.current = nextOperations;
         persist(nextOperations);
         setFailure({ action, position: operation.position, ...refusal, unknown: pending });
         return;
      }
      const nextOperations = { ...operations.current };
      delete nextOperations[action];
      operations.current = nextOperations;
      persist(nextOperations);
      const append = (next: Entry[]) =>
         setEntries((current) => {
            const seen = new Set(current.map((entry) => entry.id));
            const merged = [...current, ...next.filter((entry) => !seen.has(entry.id))];
            entriesRef.current = merged;
            return merged;
         });
      if (action === "turn") {
         const accepted = result.data as TurnOut;
         const next: Entry[] = [{ id: accepted.event_ids[0] ?? `local-${Date.now()}`, speaker: "learner", text: operation.body ?? "", position: operation.position }];
         if (accepted.interviewer) next.push({ id: accepted.event_ids[1] ?? `${next[0].id}-reply`, speaker: "interviewer", text: accepted.interviewer.message, position: operation.position });
         append(next);
         setDrafts((current) => {
            const nextDrafts = { ...current };
            delete nextDrafts[operation.position];
            return nextDrafts;
         });
      } else if (action === "nudge") {
         const nudge = result.data as NudgeOut;
         append([{ id: nudge.event_id, speaker: "interviewer", text: nudge.text, position: operation.position }]);
      } else {
         const check = result.data as CheckOut;
         append([
            {
               id: check.feedback_id,
               speaker: "check",
               text: check.summary,
               position: operation.position,
               detail: check.questions.map((question) => question.text),
            },
         ]);
      }
   }

   return (
      <section aria-labelledby="ai-interviewer-heading" className="grid gap-4 rounded-lg border border-border bg-surface p-4">
         <div>
            <h2 id="ai-interviewer-heading" className="m-0 text-body font-semibold text-foreground">
               AI interviewer
            </h2>
            <p className="m-0 mt-1 text-supporting text-muted-foreground">{interview ? "Ask a question aloud in writing, or check this stage." : "Ask a question aloud in writing, request a nudge, or check this stage."}</p>
         </div>

         <div role="log" aria-label="Interview conversation" tabIndex={0} className="grid max-h-96 gap-3 overflow-y-auto pr-1" data-ai-transcript="">
            {entries.length === 0 ? <p className="m-0 text-supporting text-muted-foreground">The interviewer&apos;s questions and stage checks appear here.</p> : null}
            {entries.map((entry) => (
               <article key={entry.id} className={entry.speaker === "learner" ? "ml-6 rounded-lg bg-background p-3" : "mr-6 rounded-lg border border-border bg-background p-3"}>
                  <p className="m-0 text-supporting font-semibold text-muted-foreground">{entry.speaker === "learner" ? "You" : entry.speaker === "check" ? "Stage check" : "Interviewer"}</p>
                  <p className="m-0 mt-1 whitespace-pre-wrap text-body text-foreground">{entry.text}</p>
                  {entry.detail?.length ? (
                     <ul className="m-0 mt-2 list-disc space-y-1 pl-5 text-body text-foreground">
                        {entry.detail.map((question) => (
                           <li key={question}>{question}</li>
                        ))}
                     </ul>
                  ) : null}
               </article>
            ))}
         </div>

         {serverMessage ? (
            <p role="status" className="m-0 rounded-md border border-border bg-background px-3 py-2 text-supporting text-muted-foreground">
               {serverMessage}
            </p>
         ) : null}
         {hydrationError ? (
            <div role="alert" className="grid gap-2 rounded-md border border-border bg-background px-3 py-2">
               <p className="m-0 text-body text-foreground">{hydrationError}</p>
               <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={() => setRefresh((value) => value + 1)}>
                  Try again
               </Button>
            </div>
         ) : null}

         {timeUp && !readOnly ? (
            <p role="note" className="m-0 rounded-md border border-border bg-background px-3 py-2 text-supporting text-muted-foreground">
               Time is up, so the interviewer has stopped. Your writing is untouched — you can keep working and submit when you are ready.
            </p>
         ) : null}

         <div className="grid gap-2">
            <label htmlFor="ai-turn" className="text-supporting font-semibold text-foreground">
               Your answer or question
            </label>
            <textarea
               id="ai-turn"
               value={draft}
               disabled={readOnly || busy !== null || unknown || liveServerPending || hydrationLocked || timeUp === true}
               onChange={(event) => setDrafts((current) => ({ ...current, [position]: event.target.value }))}
               rows={4}
               maxLength={4000}
               className="min-h-24 w-full rounded-md border border-border bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <div className="flex flex-wrap gap-2">
               <Button type="button" className="min-h-11" disabled={readOnly || busy !== null || draft.trim() === "" || unknown || liveServerPending || hydrationLocked || timeUp === true} onClick={() => void perform("turn")}>
                  {busy === "turn" ? "Sending…" : "Send"}
               </Button>
               <Button type="button" variant="outline" className="min-h-11" disabled={readOnly || busy !== null || unknown || liveServerPending || hydrationLocked || timeUp === true} onClick={() => void perform("check")}>
                  {busy === "check" ? "Checking…" : "Check this stage"}
               </Button>
               {interview ? null : (
                  <Button type="button" variant="outline" className="min-h-11" disabled={readOnly || busy !== null || unknown || liveServerPending || hydrationLocked} onClick={() => void perform("nudge")}>
                     {busy === "nudge" ? "Asking…" : "Nudge me"}
                  </Button>
               )}
            </div>
         </div>

         {visibleFailure ? (
            <div role="alert" className="grid gap-2 rounded-md border border-border bg-background p-3">
               <p className="m-0 text-body text-foreground">{visibleFailure.message}</p>
               {visibleFailure.position !== position && visibleFailure.unknown ? (
                  <p className="m-0 text-supporting text-muted-foreground">This request started in {STAGE_COPY[visibleFailure.position].label}. Return to that stage to try it again without duplicating it.</p>
               ) : null}
               {visibleFailure.retryable && visibleFailure.position === position && timeUp !== true ? (
                  <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={() => void perform(visibleFailure.action, true)}>
                     Try again
                  </Button>
               ) : null}
            </div>
         ) : null}
         {readOnly ? <p className="m-0 text-supporting text-muted-foreground">The interview is closed because this attempt is no longer active.</p> : null}
      </section>
   );
}
