"use client";

import * as Dialog from "@radix-ui/react-dialog";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { PRACTICE_AI_NOTICE, PRACTICE_AI_TERMS_HREF, PRACTICE_DATA_NOTICE, PRACTICE_TERMS_HREF } from "@/lib/practice-terms";
import type { PracticeClient } from "@/lib/practice-workspace/client";
import type { Seniority } from "@/lib/practice-workspace/types";
import { useStartPractice } from "./useStartPractice";
import { SENIORITY_NAME } from "./HistoryRoute";

interface Props {
   contentId: string;
   seniorities: readonly Seniority[];
   /** Whether the backend offers AI-guided practice for this signed-in learner and Problem. */
   aiAvailable?: boolean;
   client: PracticeClient;
   signal: AbortSignal;
   /** The control that opens the dialog; focus returns to it when the dialog closes. */
   trigger: ReactNode;
   /** Mount with the dialog already open, as when a capability check ran before the dialog existed (a card's direct entry). */
   initialOpen?: boolean;
   /** Called after a close that was not caused by navigation, so a capability-checking caller can make the next click read fresh state. */
   onClosed?: () => void;
   /** Mock-round activation: interview format with the round's minutes and the wrapper the create transaction activates.
    * When set, the mode choice is not offered — a mock round is a self-run interview. */
   mockActivation?: { mockSessionId: string; timeLimitMinutes: number };
}

/**
 * Start a self-guided or AI-guided attempt: choose a seniority the Problem targets, read the practice-data acknowledgement when the server says one is needed,
 * create the attempt, open the workspace. Declining the acknowledgement closes the dialog and leaves the reader as it was.
 *
 * The consent and create operation itself lives in exactly one place — `useStartPractice`, shared with the practice
 * card: one idempotency key per operation across retries, no second click while a request is in the air, fail closed
 * on a missing or unknown required notice version, and the learner's default seniority written back best-effort only
 * from a read version. The dialog is the operation's modal presentation: the level and style choice, the notices as
 * dialog text, and focus returning to the trigger. The notice wording is T17's (`src/lib/practice-terms.ts`).
 */
export function StartPracticeDialog({ contentId, seniorities, aiAvailable = false, client, signal, trigger, initialOpen = false, onClosed, mockActivation }: Props) {
   const [open, setOpen] = useState(initialOpen);
   const [chosen, setChosen] = useState<Seniority | null>(seniorities.length === 1 ? seniorities[0] : null);
   const [mode, setMode] = useState<"self" | "ai">("self");
   const start = useStartPractice({ contentId, client, signal });
   const step = start.step;
   const busy = start.busy;

   // The saved default preselects a choice when this Problem targets it; read once per open, never blocking the dialog.
   async function readPreference() {
      const saved = await start.readPreference(seniorities);
      if (saved) setChosen((current) => current ?? saved);
   }

   // Mounted already open (initialOpen): the open path never runs, so the preference read is made up once here.
   const madeUp = useRef(false);
   useEffect(() => {
      if (!initialOpen || madeUp.current) return;
      madeUp.current = true;
      void readPreference();
      // readPreference reads the hook's stable inputs; the makeup runs once at mount only.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   const onOpenChange = (next: boolean) => {
      if (next) {
         setOpen(true);
         void readPreference();
         return;
      }
      if (busy) return; // a request is being made: the dialog stays until it is answered
      setOpen(false);
      start.reset();
      onClosed?.();
   };

   return (
      <Dialog.Root open={open} onOpenChange={onOpenChange}>
         <Dialog.Trigger asChild>{trigger}</Dialog.Trigger>
         <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/50" />
            <Dialog.Content
               onInteractOutside={(event) => busy && event.preventDefault()}
               className="bg-background fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 gap-4 overflow-auto rounded-lg border p-6 shadow-lg"
            >
               {step.kind === "acknowledge" ? (
                  <>
                     <Dialog.Title className="m-0 text-subsection text-foreground">{step.document === "practice-ai" ? PRACTICE_AI_NOTICE.title : PRACTICE_DATA_NOTICE.title}</Dialog.Title>
                     <Dialog.Description className="m-0 text-body text-muted-foreground">{step.document === "practice-ai" ? PRACTICE_AI_NOTICE.intro : PRACTICE_DATA_NOTICE.intro}</Dialog.Description>
                     <ul className="m-0 list-disc space-y-2 pl-5 text-body text-foreground">
                        {(step.document === "practice-ai" ? PRACTICE_AI_NOTICE.points : PRACTICE_DATA_NOTICE.points).map((point) => (
                           <li key={point}>{point}</li>
                        ))}
                     </ul>
                     <p className="m-0 text-supporting text-muted-foreground">
                        {step.document === "practice-ai" ? PRACTICE_AI_NOTICE.declineNote : `${PRACTICE_DATA_NOTICE.readingNote} ${PRACTICE_DATA_NOTICE.declineNote}`}
                     </p>
                     <a href={step.document === "practice-ai" ? PRACTICE_AI_TERMS_HREF : PRACTICE_TERMS_HREF} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center text-body text-foreground underline underline-offset-4">
                        {(step.document === "practice-ai" ? PRACTICE_AI_NOTICE.termsLinkLabel : PRACTICE_DATA_NOTICE.termsLinkLabel) + ` (version ${step.version}), opens in a new tab`}
                     </a>
                     {step.busy ? (
                        <p role="status" className="m-0 text-supporting text-muted-foreground">
                           Saving your choice…
                        </p>
                     ) : null}
                     {step.note ? (
                        <p role="alert" className="m-0 text-body text-foreground">
                           {step.note}
                        </p>
                     ) : null}
                     <div className="flex flex-wrap justify-end gap-3">
                        <Button type="button" variant="outline" className="min-h-11" aria-disabled={step.busy || undefined} onClick={() => !step.busy && onOpenChange(false)}>
                           Decline
                        </Button>
                        <Button type="button" className="min-h-11" aria-disabled={step.busy || undefined} onClick={() => void start.accept()}>
                           Accept and start
                        </Button>
                     </div>
                  </>
               ) : (
                  <>
                     <Dialog.Title className="m-0 text-subsection text-foreground">Practice this Problem</Dialog.Title>
                     <Dialog.Description className="m-0 text-body text-muted-foreground">
                        Work through it in your own time, stage by stage. Choose the level you are preparing for.
                     </Dialog.Description>
                     {aiAvailable ? (
                        <div className="grid gap-2">
                           <p className="m-0 text-body font-semibold">Practice style</p>
                           <div className="grid gap-2 sm:grid-cols-2" role="group" aria-label="Choose self-guided or AI-guided practice">
                              {(
                                 [
                                    ["self", "Self-guided", "Work by yourself with the stage guide."],
                                    ["ai", "AI-guided", "An interviewer asks follow-up questions and checks your work."],
                                 ] as const
                              ).map(([value, label, help]) => (
                                 <button
                                    key={value}
                                    type="button"
                                    aria-pressed={mode === value}
                                    disabled={busy}
                                    onClick={() => setMode(value)}
                                    className="min-h-11 rounded-md border border-border px-3 py-2 text-left text-body transition-micro hover:bg-muted aria-pressed:border-primary aria-pressed:bg-muted"
                                 >
                                    <span className="block font-semibold">{label}</span>
                                    <span className="mt-1 block text-supporting text-muted-foreground">{help}</span>
                                 </button>
                              ))}
                           </div>
                        </div>
                     ) : null}
                     <fieldset disabled={busy} className="m-0 grid gap-2 border-0 p-0">
                        <legend className="mb-1 p-0 text-body font-semibold">Practice against the bar for</legend>
                        {seniorities.map((seniority) => (
                           <label key={seniority} className="flex min-h-11 cursor-pointer items-center gap-3 rounded-md border border-border px-3 text-body has-[:checked]:border-primary has-[:checked]:bg-muted">
                              <input type="radio" name="practice-seniority" value={seniority} checked={chosen === seniority} onChange={() => setChosen(seniority)} className="size-4 accent-[var(--primary)]" />
                              {SENIORITY_NAME[seniority]}
                           </label>
                        ))}
                     </fieldset>
                     {step.kind === "checking" || step.kind === "starting" ? (
                        <p role="status" className="m-0 text-supporting text-muted-foreground">
                           {step.kind === "checking" ? "Checking…" : "Starting your attempt…"}
                        </p>
                     ) : null}
                     {step.kind === "failed" ? (
                        <div role="alert" className="grid gap-2">
                           <p className="m-0 text-body text-foreground">{step.message}</p>
                           {step.historyLink ? (
                              <Link href="/practice/history" prefetch={false} className="inline-flex min-h-11 items-center text-body underline underline-offset-4">
                                 Your attempts
                              </Link>
                           ) : null}
                        </div>
                     ) : null}
                     <div className="flex flex-wrap justify-end gap-3">
                        <Dialog.Close asChild>
                           <Button type="button" variant="outline" className="min-h-11" aria-disabled={busy || undefined}>
                              Not now
                           </Button>
                        </Dialog.Close>
                        <Button
                           type="button"
                           className="min-h-11"
                           aria-disabled={busy || chosen === null || undefined}
                           onClick={() => {
                              if (!busy && chosen !== null) void start.begin(chosen, mockActivation ? "self" : mode, mockActivation ? "interview" : "guided", mockActivation?.timeLimitMinutes ?? null, mockActivation?.mockSessionId ?? null);
                           }}
                        >
                           {step.kind === "failed" && step.retry === "start" ? "Try again" : "Start practice"}
                        </Button>
                     </div>
                  </>
               )}
            </Dialog.Content>
         </Dialog.Portal>
      </Dialog.Root>
   );
}
