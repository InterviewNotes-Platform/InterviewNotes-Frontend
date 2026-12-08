"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { newIdempotencyKey, type PracticeResult } from "@/lib/practice-workspace/client";
import { AI_BUSY_MESSAGE, quotaMessage } from "@/lib/practice-workspace/aiRefusalCopy";
import type { CheckOut, NudgeOut, Position, TurnOut } from "@/lib/practice-workspace/types";
import { usePracticeSession } from "./practiceSession";

type Speaker = "learner" | "interviewer" | "check";
interface Entry {
   id: string;
   speaker: Speaker;
   text: string;
   detail?: string[];
}

type Action = "turn" | "nudge" | "check";
type Failure = { action: Action; message: string; retryable: boolean; unknown: boolean };

/** Learner-readable M2 failures. `ai_busy` never earns an upgrade prompt: capacity is not entitlement. */
function messageFor(result: PracticeResult<unknown>): { message: string; retryable: boolean } {
   if (result.status === "unavailable") return { message: "We could not confirm that the AI received your request. Try again; nothing is sent twice.", retryable: true };
   if (result.status === "unauthenticated") return { message: "Your session has ended. Sign in again to continue.", retryable: false };
   if (result.status === "failed" && result.code === "ai_consent_required") return { message: "AI-guided practice needs your current consent before the interviewer can continue.", retryable: false };
   if (result.status === "failed" && result.code === "ai_quota_exhausted") return { message: quotaMessage(result), retryable: false };
   if (result.status === "failed" && result.code === "ai_busy") return { message: AI_BUSY_MESSAGE, retryable: true };
   if (result.status === "failed" && result.code === "ai_unavailable") return { message: "AI-guided practice is unavailable right now. Your written work is unaffected.", retryable: true };
   if (result.status === "failed" && result.code === "idempotency_conflict") return { message: "That request was already started with different content. Change it, then send it again.", retryable: false };
   return { message: "The AI interviewer could not answer just now. Your written work is unaffected.", retryable: true };
}

/**
 * The active AI attempt's interviewer panel: learner turns, stage checks and model nudges beside the stage editor. Responses are
 * shown only after the server accepts them. This panel intentionally holds only the current visit's transcript; the frozen M1
 * history does not expose M2 transcript events for reload reconstruction.
 */
export function AiPracticePanel({ attemptId, position, readOnly }: { attemptId: string; position: Position; readOnly: boolean }) {
   const { client, signal } = usePracticeSession();
   const [entries, setEntries] = useState<Entry[]>([]);
   const [draft, setDraft] = useState("");
   const [busy, setBusy] = useState<Action | null>(null);
   const [failure, setFailure] = useState<Failure | null>(null);
   const operations = useRef<Partial<Record<Action, { key: string; body?: string }>>>({});

   async function perform(action: Action) {
      if (busy || readOnly) return;
      if (action === "turn" && draft.trim() === "") return;
      setBusy(action);
      setFailure(null);
      // An operation whose outcome is unknown keeps its key and original body no matter which button asks again.
      const previous = operations.current[action];
      const body = action === "turn" ? { text: previous?.body ?? draft.trim() } : undefined;
      const operation = previous ?? { key: newIdempotencyKey(), body: body?.text };
      operations.current[action] = operation;
      const result =
         action === "turn"
            ? await client.stageTurn(attemptId, position, { text: operation.body ?? "" }, operation.key, { signal })
            : action === "nudge"
              ? await client.modelNudge(attemptId, position, operation.key, { signal })
              : await client.stageCheck(attemptId, position, operation.key, { signal });
      setBusy(null);
      if (signal.aborted) return;
      if (result.status !== "ok") {
         const refusal = messageFor(result);
         // Only an indeterminate outcome may reuse the operation. A settled refusal is over: the next attempt needs a new key.
         if (result.status !== "unavailable") delete operations.current[action];
         setFailure({ action, ...refusal, unknown: result.status === "unavailable" });
         return;
      }
      delete operations.current[action];
      if (action === "turn") {
         const accepted = result.data as TurnOut;
         const next: Entry[] = [{ id: accepted.event_ids[0] ?? `local-${Date.now()}`, speaker: "learner", text: operation.body ?? "" }];
         if (accepted.interviewer) next.push({ id: accepted.event_ids[1] ?? `${next[0].id}-reply`, speaker: "interviewer", text: accepted.interviewer.message });
         setEntries((current) => [...current, ...next]);
         setDraft("");
      } else if (action === "nudge") {
         const nudge = result.data as NudgeOut;
         setEntries((current) => [...current, { id: nudge.event_id, speaker: "interviewer", text: nudge.text }]);
      } else {
         const check = result.data as CheckOut;
         setEntries((current) => [
            ...current,
            {
               id: check.feedback_id,
               speaker: "check",
               text: check.summary,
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
            <p className="m-0 mt-1 text-supporting text-muted-foreground">Ask a question aloud in writing, request a nudge, or check this stage.</p>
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

         <div className="grid gap-2">
            <label htmlFor="ai-turn" className="text-supporting font-semibold text-foreground">
               Your answer or question
            </label>
            <textarea
               id="ai-turn"
               value={draft}
               disabled={readOnly || busy !== null || (failure?.action === "turn" && failure.unknown)}
               onChange={(event) => setDraft(event.target.value)}
               rows={4}
               maxLength={4000}
               className="min-h-24 w-full rounded-md border border-border bg-background px-3 py-2 text-body text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary disabled:opacity-60"
            />
            <div className="flex flex-wrap gap-2">
               <Button type="button" className="min-h-11" disabled={readOnly || busy !== null || draft.trim() === "" || (failure?.action === "turn" && failure.unknown)} onClick={() => void perform("turn")}>
                  {busy === "turn" ? "Sending…" : "Send"}
               </Button>
               <Button type="button" variant="outline" className="min-h-11" disabled={readOnly || busy !== null} onClick={() => void perform("check")}>
                  {busy === "check" ? "Checking…" : "Check this stage"}
               </Button>
               <Button type="button" variant="outline" className="min-h-11" disabled={readOnly || busy !== null} onClick={() => void perform("nudge")}>
                  {busy === "nudge" ? "Asking…" : "Nudge me"}
               </Button>
            </div>
         </div>

         {failure ? (
            <div role="alert" className="grid gap-2 rounded-md border border-border bg-background p-3">
               <p className="m-0 text-body text-foreground">{failure.message}</p>
               {failure.retryable ? (
                  <Button type="button" variant="outline" className="min-h-11 justify-self-start" onClick={() => void perform(failure.action)}>
                     Try again
                  </Button>
               ) : null}
            </div>
         ) : null}
         {readOnly ? <p className="m-0 text-supporting text-muted-foreground">The interview is closed because this attempt is no longer active.</p> : null}
      </section>
   );
}
