"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { practiceEnabled } from "@/lib/practice-flag";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useBoundPractice, useKeyedSession, type PracticeSession } from "@/components/practice-workspace/practiceSession";
import { StartPracticeDialog } from "@/components/practice-workspace/StartPracticeDialog";
import { cn } from "@/lib/utils";

const KNOWN_SENIORITIES: readonly Seniority[] = ["junior", "mid", "senior", "staff", "principal"];

type Check =
   | { kind: "idle" }
   | { kind: "checking" }
   | { kind: "ready"; seniorities: readonly Seniority[]; aiAvailable: boolean }
   | { kind: "opening"; attemptId: string }
   | { kind: "not-ready" }
   | { kind: "unavailable" }
   | { kind: "session-ended" }
   | { kind: "failed" };

export type StartPracticeControlProps = {
   contentId: string;
   title: string;
   /** Filled primary or outlined secondary action; `large` is only the first Home Next-up action's mobile-full size. */
   prominence?: "primary" | "secondary";
   large?: boolean;
   className?: string;
   /** Test/harness injection. Production callers omit it and the control binds the signed-in session itself. */
   session?: PracticeSession | null;
   apiUrl?: string | null;
   getAccessToken?: () => Promise<string | null>;
   fetch?: typeof fetch;
   owner?: string | null;
};

/**
 * The S7 start/resume sequence. A click first reads this exact Problem's capability, then this exact
 * Problem's active attempts with a limit of one; only when neither fails does it resume an open attempt or
 * enter the shared explicit practice-start dialog. It never creates an attempt directly.
 */
export function StartPracticeControl(props: StartPracticeControlProps) {
   if (!practiceEnabled()) return <StartPracticeInner {...props} session={null} forceUnavailable />;
   if (props.session !== undefined) return <StartPracticeInner {...props} session={props.session} />;
   return <BoundStartPractice {...props} />;
}

function BoundStartPractice(props: StartPracticeControlProps) {
   const { generation, owner } = useKeyedSession(props.owner);
   return <BoundStartPracticeSession key={generation} {...props} owner={owner ?? null} ownerPending={owner === undefined} />;
}

function BoundStartPracticeSession({ ownerPending = false, ...props }: StartPracticeControlProps & { ownerPending?: boolean }) {
   const session = useBoundPractice({ apiUrl: props.apiUrl ?? process.env.NEXT_PUBLIC_API_URL?.trim() ?? null, owner: props.owner ?? null, getAccessToken: props.getAccessToken, fetch: props.fetch });
   if (ownerPending || !session) return null;
   return <StartPracticeInner {...props} session={session} />;
}

function StartPracticeInner({ contentId, title, prominence = "secondary", large = false, className, session, forceUnavailable = false }: StartPracticeControlProps & { session: PracticeSession | null; forceUnavailable?: boolean }) {
   const router = useRouter();
   const [check, setCheck] = useState<Check>(forceUnavailable ? { kind: "unavailable" } : { kind: "idle" });
   const buttonRef = useRef<HTMLButtonElement>(null);
   const restoreFocus = useRef(false);

   useEffect(() => {
      if (check.kind !== "idle" || !restoreFocus.current) return;
      restoreFocus.current = false;
      buttonRef.current?.focus();
   }, [check.kind]);
   if (!session && !forceUnavailable) return null;

   async function run() {
      if (!session || (check.kind !== "idle" && check.kind !== "failed")) return;
      setCheck({ kind: "checking" });
      const client = session.client;
      const capability = await client.capability(contentId, { signal: session.signal });
      if (session.signal.aborted) return;
      if (capability.status !== "ok") {
         setCheck(capability.status === "unauthenticated" ? { kind: "session-ended" } : capability.status === "disabled" || capability.status === "notFound" ? { kind: "unavailable" } : { kind: "failed" });
         return;
      }
      const seniorities = (Array.isArray(capability.data.seniorities) ? capability.data.seniorities : []).filter((value): value is Seniority => KNOWN_SENIORITIES.includes(value));

      const active = await client.listAttempts({ contentId, status: "active", limit: 1 }, { signal: session.signal });
      if (session.signal.aborted) return;
      if (active.status !== "ok") {
         setCheck(active.status === "unauthenticated" ? { kind: "session-ended" } : { kind: "failed" });
         return;
      }
      const open = active.data.items[0];
      if (open) {
         setCheck({ kind: "opening", attemptId: open.id });
         router.push(`/practice/attempts/${encodeURIComponent(open.id)}`);
         return;
      }
      if (!capability.data.practice_available || !capability.data.practice_ready) {
         setCheck(capability.data.practice_available ? { kind: "not-ready" } : { kind: "unavailable" });
         return;
      }
      if (seniorities.length === 0) {
         setCheck({ kind: "not-ready" });
         return;
      }
      setCheck({ kind: "ready", seniorities, aiAvailable: capability.data.ai_available });
   }

   const label = check.kind === "opening" ? "Opening" : check.kind === "checking" ? "Checking…" : check.kind === "failed" ? "Try again" : "Start";
   const aria =
      check.kind === "opening"
         ? `Opening attempt: ${title}`
         : check.kind === "checking"
           ? `Checking practice state: ${title}`
           : check.kind === "failed"
             ? `Try again: start practice for ${title}`
             : `Start practice: ${title}`;
   const message =
      check.kind === "opening"
         ? "Opening your existing attempt…"
         : check.kind === "not-ready"
           ? "Practice opens when this Problem is released."
           : check.kind === "unavailable"
             ? "Practice is not available right now."
             : check.kind === "session-ended"
               ? "Your session has ended. Sign in again to start practice."
               : check.kind === "failed"
                 ? "The practice state could not be checked. Try again."
                 : null;

   const button = (
      <Button
         type="button"
         variant={prominence === "primary" ? "default" : "outline"}
         className={cn("min-h-11", prominence === "primary" && "px-5 hover:bg-primary", large && "min-h-13 px-6 text-base max-md:w-full", className)}
         aria-label={aria}
         aria-disabled={check.kind === "checking" || check.kind === "opening" || check.kind === "not-ready" || check.kind === "unavailable" || check.kind === "session-ended" || undefined}
         ref={buttonRef}
         onClick={() => void run()}
      >
         <span className="inline-flex items-center gap-2">{label}{check.kind === "idle" ? <ArrowRight aria-hidden="true" className="size-4" /> : null}</span>
      </Button>
   );

   return (
      <span className={cn("inline-flex max-w-full flex-wrap items-center gap-x-3 gap-y-1", large && "max-md:w-full")}>
         {check.kind === "ready" && session ? (
            <StartPracticeDialog contentId={contentId} seniorities={check.seniorities} aiAvailable={check.aiAvailable} client={session.client} signal={session.signal} initialOpen trigger={button} onClosed={() => {
               restoreFocus.current = true;
               setCheck({ kind: "idle" });
            }} />
         ) : (
            button
         )}
         {check.kind === "checking" ? (
            <span role="status" className="sr-only">
               Checking practice for {title}…
            </span>
         ) : null}
         {message ? (
            <span role="status" className="text-supporting text-muted-foreground">
               {message}
            </span>
         ) : null}
      </span>
   );
}
