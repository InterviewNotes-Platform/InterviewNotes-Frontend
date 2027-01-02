"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { draftFromServer } from "@/lib/practice-graph/model";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { newPreparationWriteKey } from "@/lib/preparation/real-client";
import type { MockRoundDrawingRead } from "@/lib/preparation/types";
import { StaticLearnerGraph } from "@/components/memory-diagrams/StaticLearnerGraph";

/**
 * The stopped-drawing surface of an ended design round (mock-rounds contract amendment §12): the capture
 * exactly as it was when the round stopped, read-only, never reference material, never the evaluation.
 * Continuation is a separate new practice attempt that copies the drawing in — nothing else carries over.
 * No capture means the honest "no drawing was saved" sentence; there is never a substitute drawing.
 */

type LoadState =
   | { phase: "idle" }
   | { phase: "loading" }
   | { phase: "failed" }
   | { phase: "absent" }
   | { phase: "ready"; drawing: MockRoundDrawingRead; attemptId: string };

export function MockRoundDrawing({ repository, mockSessionId }: { repository: PreparationRepository; mockSessionId: string }) {
   const router = useRouter();
   const [load, setLoad] = useState<LoadState>({ phase: "idle" });
   const [continuing, setContinuing] = useState(false);
   const [confirming, setConfirming] = useState(false);
   const [continueError, setContinueError] = useState<string | null>(null);

   const open = () => {
      setLoad({ phase: "loading" });
      repository.readMockSession(mockSessionId).then(
         (detail) => {
            const link = detail.link;
            if (!link || !link.available || link.kind !== "technical_practice_attempt") {
               setLoad({ phase: "absent" });
               return;
            }
            repository.readMockRoundDrawing(link.id).then(
               (drawing) => setLoad({ phase: "ready", drawing, attemptId: link.id }),
               (failure: { status?: number }) => {
                  if (failure?.status === 404) {
                     setLoad({ phase: "absent" });
                  } else {
                     setLoad({ phase: "failed" });
                  }
               }
            );
         },
         () => setLoad({ phase: "failed" })
      );
   };

   // One key per confirmed action, minted once and reused on every retry: the route is idempotent per
   // key, so a retry after a lost answer cannot create a second attempt.
   const keyRef = useRef<string | null>(null);

   const continuePractice = (attemptId: string) => {
      keyRef.current ??= newPreparationWriteKey("mrd");
      setContinuing(true);
      setContinueError(null);
      repository.continueMockRoundDrawing(attemptId, { idempotencyKey: keyRef.current }).then(
         (result) => router.push(`/practice/attempts/${encodeURIComponent(result.attempt.id)}`),
         (failure: { code?: string }) => {
            setContinuing(false);
            setConfirming(false);
            if (failure?.code === "attempt_limit_reached") {
               setContinueError("You have too many practice attempts open. Retire one first — nothing was created.");
            } else if (failure?.code === "practice_not_ready" || failure?.code === "practice_disabled") {
               setContinueError("Practice is not open for you right now. Nothing was created.");
            } else {
               setContinueError(
                  "The answer did not come back, so the new attempt may already exist — check your practice attempts before trying again. Trying again here is safe: it cannot create a duplicate."
               );
            }
         }
      );
   };

   if (load.phase === "idle") {
      return (
         <button type="button" className="mt-2 min-h-11 text-sm text-muted-foreground underline underline-offset-4" onClick={open}>
            The drawing you stopped with
         </button>
      );
   }
   if (load.phase === "loading") {
      return <p className="mt-2 text-sm text-muted-foreground">Loading the saved drawing…</p>;
   }
   if (load.phase === "failed") {
      return (
         <p className="mt-2 text-sm text-muted-foreground">
            The saved drawing could not be read.{" "}
            <button type="button" className="min-h-11 underline underline-offset-4" onClick={open}>
               Try again
            </button>
         </p>
      );
   }
   if (load.phase === "absent") {
      return <p className="mt-2 text-sm text-muted-foreground">No drawing was saved for this round.</p>;
   }

   const { drawing, attemptId } = load;
   const draft = draftFromServer(drawing.graph, drawing.layout);
   const captured = new Date(drawing.captured_at);
   return (
      <div className="mt-3" data-testid="mock-round-drawing">
         <p className="text-sm text-muted-foreground">
            The drawing exactly as it was when the round stopped on{" "}
            {captured.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}. It cannot be edited here, and it is not
            the answer.
         </p>
         <StaticLearnerGraph draft={draft} ariaLabel="Your drawing when the round stopped" className="mt-2 max-w-2xl" />
         {confirming ? (
            <div className="mt-3 flex flex-wrap items-center gap-2">
               <p className="text-sm text-muted-foreground">
                  Start a new practice attempt with this drawing copied in? The original stays exactly as it is — nothing about the mock or its
                  evaluation carries over.
               </p>
               <button
                  type="button"
                  disabled={continuing}
                  className="min-h-11 rounded-md border border-border px-3 text-sm disabled:opacity-50"
                  onClick={() => continuePractice(attemptId)}
               >
                  {continuing ? "Starting…" : "Start the new attempt"}
               </button>
               <button type="button" disabled={continuing} className="min-h-11 px-2 text-sm underline underline-offset-4 disabled:opacity-50" onClick={() => setConfirming(false)}>
                  Cancel
               </button>
            </div>
         ) : (
            <button type="button" className="mt-3 min-h-11 rounded-md border border-border px-3 text-sm" onClick={() => setConfirming(true)}>
               Continue as new practice
            </button>
         )}
         {continueError ? <p className="mt-2 text-sm text-muted-foreground">{continueError}</p> : null}
      </div>
   );
}
