"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { assembleCopyPrompt, COPY_PROMPT_VERSION, PROMPT_CAP_UNITS, SHARING_DISCLOSURE_ITEMS, type AssembleInput } from "@/lib/practice/pasteback/assemblePrompt";
import { deriveLessonToken, deriveStageTag } from "@/lib/practice/pasteback/deriveLinks";
import { checkLessonFreeAccess } from "@/lib/practice/pasteback/lessonAccess";
import { parsePastebackEvaluation, PASTE_INPUT_CAP_UNITS } from "@/lib/practice/pasteback/parseEvaluation";
import { pastebackEnabled } from "@/lib/practice/pasteback/pastebackEnabled";
import { clearPastebackRecord, loadPastebackRecord, savePastebackRecord, togglePastebackStep, type PastebackStorageRecord } from "@/lib/practice/pasteback/pastebackStorage";
import { PASTEBACK_STORAGE_VERSION } from "@/lib/practice/pasteback/pastebackStorage";
import type { Position } from "@/lib/practice-workspace/types";

/**
 * The paste-back showcase card (design v2.1, specs#283 comments 7964792250/7965446292; contract
 * `interviewnotes.system-design.copy-prompt.v1` / `…evaluation.v1`). It presents the reply the
 * learner pasted back from their own AI chat: always labelled unchecked, never a platform score,
 * never progress, browser-local only. Untrusted content renders as text nodes only — no HTML,
 * no markdown evaluation, no linkification beyond the platform-built stage/Lesson affordances.
 * Behind default-off NEXT_PUBLIC_PRACTICE_PASTEBACK_ENABLED; the component renders nothing otherwise.
 */

export interface PastebackLessonLink {
   code: string;
   title: string;
   href: string;
}

export interface PastebackShowcaseProps {
   userId: string;
   attemptId: string;
   category: "system_design" | "ml_system_design" | "low_level_design";
   /** Everything the copy-prompt assembler needs, already learner-visible. */
   assemble: Omit<AssembleInput, "freeLessons" | "category">;
   /** The reviewed free-Lesson allowlist with platform-owned routes; empty until reviewed. */
   lessons: readonly PastebackLessonLink[];
   /** Jump to the learner's own answer for a stage (the review's compare step). */
   onGoToStage?: (position: Position) => void;
   /** Contract §2.2: when the diagram or transcript could not be loaded, copying is unavailable
       with an explanatory state and a retry — [none] would tell the chat the work does not exist. */
   copyBlocker?: { onRetry: () => void } | null;
   /** The pasted-draft text, controlled by the caller so a load retry (which remounts this card) does not drop it. */
   paste: string;
   onPasteChange: (value: string) => void;
}

type View =
   | { kind: "loading" }
   | { kind: "compose" }
   | { kind: "result"; record: PastebackStorageRecord; unsaved?: boolean };

type CopyState = { kind: "idle" } | { kind: "copied" } | { kind: "failed" } | { kind: "over_cap"; units: number };

const SERIF = "font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif]";

function countUnits(text: string): number {
   return text.length;
}

/** The local, advisory, non-blocking format check (contract §3.2): which sections the paste appears to have. Never sends the paste anywhere. */
function formatCheck(paste: string): { strengths: boolean; gaps: boolean; nextSteps: boolean } {
   const parsed = parsePastebackEvaluation(paste);
   if (parsed.status === "rejected-prompt" || parsed.status === "rejected-too-large") return { strengths: false, gaps: false, nextSteps: false };
   return { strengths: parsed.strengths.length > 0, gaps: parsed.gaps.length > 0, nextSteps: parsed.next_steps.length > 0 };
}

/** One next-step entry, with the platform-built Lesson token linked and everything else plain text.
    A token links only once its Lesson's free access has been re-verified against the live catalog;
    unverified, stale or no-longer-free codes fail closed as plain text (contract §3.5). */
function NextStepText({ entry, lessons, verifiedFree }: { entry: string; lessons: readonly PastebackLessonLink[]; verifiedFree: ReadonlySet<string> }) {
   const ref = deriveLessonToken(entry, lessons);
   if (!ref) return <>{entry}</>;
   const tokens = entry.trim().split(/\s+/);
   const href = lessons.find((lesson) => lesson.code === ref.code)?.href;
   if (!href || !verifiedFree.has(ref.code)) return <>{entry}</>;
   const parts: React.ReactNode[] = [];
   tokens.forEach((token, index) => {
      if (index > 0) parts.push(" ");
      if (index === ref.tokenIndex) {
         parts.push(
            <a key={index} href={href} className="text-primary underline">
               Lesson: {lessons.find((lesson) => lesson.code === ref.code)?.title ?? token}
            </a>,
         );
      } else {
         parts.push(<span key={index}>{token}</span>);
      }
   });
   return <>{parts}</>;
}

/** One gap entry, with a recognized final `[stage N]` tag rendered as a jump to the learner's own stage answer. */
function GapText({ entry, category, onGoToStage }: { entry: string; category: "system_design" | "ml_system_design" | "low_level_design"; onGoToStage?: (position: Position) => void }) {
   const tag = deriveStageTag(entry, category);
   if (!tag || !onGoToStage) return <>{entry}</>;
   const before = entry.trim().slice(0, entry.trim().length - `[stage ${tag.stageNumber}]`.length);
   return (
      <>
         {before}
         <span className="block">
            <button type="button" onClick={() => onGoToStage(tag.position)} className="min-h-11 text-primary underline">
               Your stage {tag.stageNumber} answer
            </button>
         </span>
      </>
   );
}

export function PastebackShowcase({ userId, attemptId, category, assemble, lessons, onGoToStage, copyBlocker, paste, onPasteChange }: PastebackShowcaseProps) {
   const enabled = pastebackEnabled();
   const [view, setView] = useState<View>({ kind: "loading" });
   const [copy, setCopy] = useState<CopyState>({ kind: "idle" });
   const setPaste = onPasteChange;
   const [pasteError, setPasteError] = useState<string | null>(null);
   const [busy, setBusy] = useState(false);
   const [confirming, setConfirming] = useState<"replace" | "remove" | null>(null);
   const [announce, setAnnounce] = useState("");
   const [completion, setCompletion] = useState<string | null>(null);
   const [ticks, setTicks] = useState<readonly number[]>([]);
   // Lesson codes whose free access the live catalog has re-verified this mount (contract §3.5: fail closed).
   const [verifiedFree, setVerifiedFree] = useState<ReadonlySet<string>>(new Set());
   const promptRef = useRef<HTMLTextAreaElement>(null);
   const confirmFirstRef = useRef<HTMLButtonElement>(null);

   useEffect(() => {
      if (confirming) confirmFirstRef.current?.focus();
   }, [confirming]);

   useEffect(() => {
      if (!completion) return;
      const timer = window.setTimeout(() => setCompletion(null), 4000);
      return () => window.clearTimeout(timer);
   }, [completion]);

   useEffect(() => {
      if (!enabled) return;
      let current = true;
      void loadPastebackRecord(userId, attemptId).then((record) => {
         if (!current) return;
         if (record) {
            setView({ kind: "result", record });
            setTicks(record.next_steps_done ?? []);
         } else {
            setView({ kind: "compose" });
         }
      });
      return () => {
         current = false;
      };
   }, [enabled, userId, attemptId]);

   const resultRecord = view.kind === "result" ? view.record : null;
   useEffect(() => {
      if (!resultRecord) return;
      // Re-verify the free access of every allowlisted code the pasted next steps actually reference,
      // once per mount; nothing links before its check settles, and a failure verifies nothing.
      const referenced = new Set<string>();
      for (const entry of resultRecord.next_steps) {
         const ref = deriveLessonToken(entry, lessons);
         if (ref) referenced.add(ref.code);
      }
      if (referenced.size === 0) return;
      let current = true;
      for (const code of referenced) {
         void checkLessonFreeAccess(code).then((answer) => {
            if (!current) return;
            if (answer === "free") {
               setVerifiedFree((previous) => (previous.has(code) ? previous : new Set([...previous, code])));
            }
         });
      }
      return () => {
         current = false;
      };
   }, [resultRecord, lessons]);

   const assembled = useMemo(() => {
      if (!enabled) return null;
      return assembleCopyPrompt({ ...assemble, category, freeLessons: lessons.map(({ code, title }) => ({ code, title })) });
   }, [enabled, assemble, category, lessons]);

   const copyPrompt = useCallback(async () => {
      // Contract §2.2: while any submitted-work load has failed, no path may copy — the prompt would
      // carry [none] for work that exists. This refuses even if a caller renders a copy control anyway.
      if (copyBlocker) return;
      if (!assembled || assembled.kind !== "ok") return;
      try {
         await navigator.clipboard.writeText(assembled.prompt);
         setCopy({ kind: "copied" });
         setAnnounce("Copied");
      } catch {
         setCopy({ kind: "failed" });
         setAnnounce("Copying was blocked. The full prompt is open and selected below.");
         requestAnimationFrame(() => promptRef.current?.select());
      }
   }, [assembled, copyBlocker]);

   const check = useMemo(() => (paste.trim() === "" ? null : formatCheck(paste)), [paste]);

   const resetCompose = useCallback(() => {
      setPasteError(null);
      setView({ kind: "compose" });
      setConfirming(null);
   }, []);

   const showReview = useCallback(async () => {
      const parsed = parsePastebackEvaluation(paste);
      if (parsed.status === "rejected-prompt") {
         setPasteError("This looks like the prompt, not the reply. Paste the answer your chat gave you.");
         return;
      }
      if (parsed.status === "rejected-too-large") {
         setPasteError(`This reply is too long to keep. The most we can hold is ${PASTE_INPUT_CAP_UNITS.toLocaleString()} characters.`);
         return;
      }
      setBusy(true);
      const now = new Date().toISOString();
      const record: PastebackStorageRecord = {
         storage_version: PASTEBACK_STORAGE_VERSION,
         prompt_version: COPY_PROMPT_VERSION,
         reply_format_version: parsed.status === "strict" ? "interviewnotes.system-design.evaluation.v1" : null,
         parse_status: parsed.status,
         summary: parsed.summary,
         strengths: parsed.strengths,
         gaps: parsed.gaps,
         next_steps: parsed.next_steps,
         remaining_text: parsed.remaining_text,
         source_character_count: countUnits(paste),
         created_at: now,
         updated_at: now,
      };
      const saved = await savePastebackRecord(userId, attemptId, record);
      setBusy(false);
      setTicks([]);
      // Storage failure never loses the review the learner just pasted: it is shown unsaved, with the
      // limitation named in words (approved design's storage-unavailable state).
      setView({ kind: "result", record, unsaved: !saved });
      // The paste is fully captured in the record now: clearing it here (not when compose opens) is
      // what lets an unsubmitted draft survive a retry remount while a shown review never reappears.
      setPaste("");
      if (saved) {
         setAnnounce("Your review is shown below. It is kept only in this browser.");
         setCompletion("Review added. Saved in this browser.");
      } else {
         setAnnounce("Your review is shown below. This browser is not saving reviews right now, so it will be gone when you leave.");
      }
   }, [paste, setPaste, userId, attemptId]);

   const removeRecord = useCallback(async () => {
      await clearPastebackRecord(userId, attemptId);
      setConfirming(null);
      resetCompose();
      setAnnounce("The pasted review was removed from this browser.");
   }, [userId, attemptId, resetCompose]);

   const toggleStep = useCallback(
      (index: number) => {
         void togglePastebackStep(userId, attemptId, index).then((next) => {
            if (next) setTicks(next);
         });
      },
      [userId, attemptId],
   );

   if (!enabled || view.kind === "loading") return null;

   const record = view.kind === "result" ? view.record : null;
   // Ticks persist through the saved record: an unsaved review cannot hold them, so the boxes are
   // disabled rather than snapping back untouched — the unsaved limitation is already named in words.
   const ticksUnavailable = view.kind === "result" && view.unsaved;
   const startHere = record && record.next_steps.length > 0 ? record.next_steps[0] : null;
   const doneCount = ticks.filter((index) => record && index < record.next_steps.length).length;
   const stageLinkCount = record ? record.gaps.filter((entry) => deriveStageTag(entry, category)).length : 0;

   return (
      <section aria-label="Review from your own AI chat" data-pasteback-showcase="" className="rounded-xl border border-border bg-card p-4 sm:p-6">
         <h2 className={`m-0 ${SERIF} text-body font-semibold`}>Review from your own AI chat</h2>
         <p className="m-0 mt-1 text-supporting text-muted-foreground">Optional. You copy a prompt into a chat you use, then paste its reply back here.</p>
         <div aria-live="polite" className="sr-only">
            {announce}
         </div>

         {view.kind === "compose" ? (
            <div className="mt-4 grid gap-5">
               <div className="grid gap-2">
                  <h3 className="m-0 text-body font-semibold">1 · Copy the review prompt</h3>
                  {/* The sharing preview sits before the only action that moves anything and cannot be
                      skipped (approved final-evaluation design): visible, never collapsed. */}
                  <div className="rounded-md border border-border bg-background p-3" data-sharing-preview="">
                     <p className="m-0 text-body font-semibold text-foreground">What you&apos;re sharing with your chat</p>
                     <div className="mt-2 grid gap-3 sm:grid-cols-2">
                        <div>
                           <p className="m-0 text-supporting font-semibold text-foreground">Included</p>
                           <ul className="m-0 mt-1 grid gap-1 pl-5 text-supporting text-muted-foreground">
                              {SHARING_DISCLOSURE_ITEMS.map((item) => (
                                 <li key={item}>{item}</li>
                              ))}
                           </ul>
                        </div>
                        <div>
                           <p className="m-0 text-supporting font-semibold text-foreground">Not included</p>
                           <ul className="m-0 mt-1 grid gap-1 pl-5 text-supporting text-muted-foreground">
                              <li>Reference answers</li>
                              <li>Rubrics, or anything you weren&apos;t shown</li>
                              <li>Your name or email</li>
                           </ul>
                        </div>
                     </div>
                     <p className="m-0 mt-2 text-supporting text-foreground">You send this yourself, to a chat you choose. InterviewNotes doesn&apos;t send it anywhere. That chat&apos;s own terms decide what happens to it.</p>
                  </div>
                  {!copyBlocker ? (
                  <details className="text-body">
                     <summary className="min-h-11 cursor-pointer content-center text-primary sm:min-h-0">Preview the full prompt</summary>
                     {assembled?.kind === "ok" ? (
                        <>
                           <pre className="mt-2 max-h-64 overflow-auto rounded-md border border-border bg-background p-3 text-supporting whitespace-pre-wrap">{assembled.prompt}</pre>
                           <div className="mt-2 flex flex-wrap items-center gap-3">
                              <Button type="button" onClick={() => void copyPrompt()} className="min-h-11">
                                 Copy the review prompt
                              </Button>
                           </div>
                        </>
                     ) : null}
                  </details>
                  ) : null}
                  {assembled?.kind === "ok" && !copyBlocker ? (
                     <p className="m-0 text-supporting text-muted-foreground">
                        {assembled.units.toLocaleString()} / {PROMPT_CAP_UNITS.toLocaleString()} characters
                     </p>
                  ) : null}
                  {copyBlocker ? (
                     <div className="flex flex-wrap items-center gap-3">
                        <p role="status" className="m-0 text-body text-muted-foreground">
                           Your submitted work could not be loaded just now, so copying is unavailable — the prompt would say your work does not exist.
                        </p>
                        <Button type="button" variant="outline" onClick={copyBlocker.onRetry} className="min-h-11">
                           Try loading it again
                        </Button>
                     </div>
                  ) : assembled?.kind === "over_cap" ? (
                     <p role="status" className="m-0 text-body text-muted-foreground">
                        This attempt is too large to fit one review prompt, so copying is unavailable.
                     </p>
                  ) : (
                     <div className="flex flex-wrap items-center gap-3">
                        <Button type="button" onClick={() => void copyPrompt()} className="min-h-11">
                           Copy the review prompt
                        </Button>
                        {copy.kind === "copied" ? (
                           <span role="status" className="text-supporting text-muted-foreground">
                              Copied
                           </span>
                        ) : null}
                     </div>
                  )}
                  {copy.kind === "failed" && assembled?.kind === "ok" ? (
                     <textarea ref={promptRef} readOnly aria-label="The full review prompt" className="min-h-32 w-full rounded-md border border-border bg-background p-3 text-supporting" value={assembled.prompt} onFocus={(event) => event.currentTarget.select()} />
                  ) : null}
                  <h3 className="m-0 text-body font-semibold">2 · Send it in your chat. <span className="font-normal text-supporting text-muted-foreground">Tip: start a new conversation so the reply stays focused.</span></h3>
               </div>

               <div className="grid gap-2">
                  <h3 className="m-0 text-body font-semibold">3 · Paste the reply here</h3>
                  <textarea
                     aria-label="Paste the reply from your chat"
                     value={paste}
                     onChange={(event) => {
                        setPaste(event.target.value);
                        setPasteError(null);
                     }}
                     onDrop={(event) => {
                        if (event.dataTransfer?.files?.length) {
                           event.preventDefault();
                           setPasteError("Files can't be added. Paste the reply as text.");
                        }
                     }}
                     className="min-h-40 w-full rounded-md border border-border bg-background p-3 text-body"
                  />
                  <p className="m-0 text-supporting text-muted-foreground">
                     {countUnits(paste).toLocaleString()} / {PASTE_INPUT_CAP_UNITS.toLocaleString()} characters
                  </p>
                  {pasteError ? (
                     <p role="alert" className="m-0 rounded-md border-2 border-destructive/60 p-3 text-body text-destructive">
                        {pasteError}
                     </p>
                  ) : null}
                  {check ? (
                     <div className="rounded-md border border-border p-3">
                        <p className="m-0 mb-1 text-supporting font-semibold">What we found</p>
                        <ul className="m-0 grid gap-1 p-0 text-supporting text-muted-foreground">
                           <li className="list-none">{check.strengths ? "✓" : "–"} Strengths {check.strengths ? "found" : "not found"}</li>
                           <li className="list-none">{check.gaps ? "✓" : "–"} Gaps {check.gaps ? "found" : "not found"}</li>
                           <li className="list-none">{check.nextSteps ? "✓" : "–"} Next steps {check.nextSteps ? "found" : "not found"}</li>
                        </ul>
                        <p className="m-0 mt-1 text-supporting text-muted-foreground">Anything missing still shows as plain text — the check never blocks you.</p>
                     </div>
                  ) : null}
                  <div className="flex flex-wrap items-center gap-3">
                     <Button type="button" disabled={paste.trim() === "" || busy} onClick={() => void showReview()} className="min-h-11">
                        Show my review
                     </Button>
                  </div>
               </div>
            </div>
         ) : null}

         {record ? (
            <div className="mt-4 grid gap-4">
               {completion ? (
                  <p role="status" className="m-0 rounded-md border border-border bg-surface px-3 py-2 text-body text-foreground">
                     {completion}
                  </p>
               ) : null}
               {view.kind === "result" && view.unsaved ? (
                  <p role="status" className="m-0 rounded-md border border-border bg-surface px-3 py-2 text-body text-foreground">
                     This browser isn&apos;t saving reviews right now. You can read this review, but it&apos;ll be gone when you leave. This can happen in private windows.
                  </p>
               ) : null}
               <p className="m-0 border-l-2 border-border pl-3 text-supporting text-foreground">
                  From your own AI chat. Not checked by InterviewNotes. Only you can see it. It&apos;s kept in this browser, and it doesn&apos;t change your progress.
               </p>
               <p className="m-0 text-supporting text-muted-foreground">
                  Pasted {new Date(record.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short" })}
                  {record.next_steps.length > 0 ? ` · ${doneCount} of ${record.next_steps.length} next steps done` : ""}
               </p>
               {record.summary ? (
                  <p className="m-0 text-body text-foreground whitespace-pre-wrap" data-reply-summary="">
                     {record.summary}
                  </p>
               ) : null}
               {/* The counts summary is built only from the reply's own counts — nothing extra is generated (approved design). */}
               <dl className="m-0 flex flex-wrap gap-x-5 gap-y-1 text-supporting" data-reply-counts="">
                  <div className="flex items-baseline gap-1.5">
                     <dd className="m-0 text-body font-semibold text-foreground">{record.strengths.length}</dd>
                     <dt className="text-muted-foreground">strengths</dt>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                     <dd className="m-0 text-body font-semibold text-foreground">{record.gaps.length}</dd>
                     <dt className="text-muted-foreground">gaps</dt>
                  </div>
                  <div className="flex items-baseline gap-1.5">
                     <dd className="m-0 text-body font-semibold text-foreground">{record.next_steps.length}</dd>
                     <dt className="text-muted-foreground">next steps, in order</dt>
                  </div>
                  {stageLinkCount > 0 ? (
                     <div className="flex items-baseline gap-1.5">
                        <dd className="m-0 text-body font-semibold text-foreground">{stageLinkCount}</dd>
                        <dt className="text-muted-foreground">linked to your stages</dt>
                     </div>
                  ) : null}
               </dl>

               {startHere ? (
                  <div className="rounded-md border border-primary/40 bg-primary/5 p-3">
                     <p className="m-0 mb-1 text-supporting font-semibold">Start here</p>
                     <p className="m-0 text-body whitespace-pre-wrap">
                        <NextStepText entry={startHere} lessons={lessons} verifiedFree={verifiedFree} />
                     </p>
                  </div>
               ) : null}

               <ResultSection title="Strengths" entries={record.strengths} missing="No strengths section in this reply" renderEntry={(entry, key) => <span key={key} className="whitespace-pre-wrap">{entry}</span>} />
               <ResultSection
                  title="Gaps"
                  entries={record.gaps}
                  missing="No gaps section in this reply"
                  renderEntry={(entry, key) => (
                     <span key={key} className="whitespace-pre-wrap">
                        <GapText entry={entry} category={category} onGoToStage={onGoToStage} />
                     </span>
                  )}
               />
               <div>
                  <h3 className="m-0 text-body font-semibold">Next steps</h3>
                  {record.next_steps.length === 0 ? (
                     <p className="m-0 mt-1 text-supporting text-muted-foreground">No next steps section in this reply</p>
                  ) : (
                     <ol className="m-0 mt-2 grid gap-2 p-0">
                        {record.next_steps.map((entry, index) => (
                           <li key={index} className="list-none">
                              <label className={`flex min-h-11 items-start gap-2 ${ticksUnavailable ? "" : "cursor-pointer"}`}>
                                 <input
                                    type="checkbox"
                                    checked={ticks.includes(index)}
                                    disabled={ticksUnavailable}
                                    onChange={() => toggleStep(index)}
                                    className="mt-1 h-5 w-5 shrink-0"
                                 />
                                 <span className={`text-body whitespace-pre-wrap ${ticks.includes(index) ? "text-muted-foreground line-through" : ""}`}>
                                    <NextStepText entry={entry} lessons={lessons} verifiedFree={verifiedFree} />
                                 </span>
                              </label>
                           </li>
                        ))}
                     </ol>
                  )}
                  {record.next_steps.length > 0 && !ticksUnavailable ? <p className="m-0 mt-1 text-supporting text-muted-foreground">Ticks stay in this browser and never count as progress.</p> : null}
                  {record.next_steps.length > 0 && ticksUnavailable ? <p className="m-0 mt-1 text-supporting text-muted-foreground">You can’t tick steps while this browser isn’t saving reviews.</p> : null}
               </div>

               {record.remaining_text.trim() !== "" ? (
                  <details className="text-body">
                     <summary className="min-h-11 cursor-pointer content-center text-primary sm:min-h-0">Other text from the reply</summary>
                     <pre className="mt-2 whitespace-pre-wrap rounded-md border border-border bg-background p-3 text-supporting">{record.remaining_text}</pre>
                  </details>
               ) : null}

               {record.parse_status === "fallback" ? (
                  <p className="m-0 text-supporting text-muted-foreground">This reply wasn&apos;t in the exact format, so parts are shown as plain text. Next time, copying the prompt fresh usually gives the full layout.</p>
               ) : null}

               <div className="flex flex-wrap gap-3 border-t border-border pt-4">
                  {confirming === "replace" ? (
                     <div role="group" aria-label="Replace the pasted review" className="grid w-full gap-2 rounded-md border border-border p-3">
                        <p className="m-0 text-body">Replace the review kept in this browser? The new paste takes its place.</p>
                        <div className="flex flex-wrap gap-3">
                           <Button ref={confirmFirstRef} type="button" variant="outline" className="min-h-11" onClick={() => setConfirming(null)}>
                              Keep the current one
                           </Button>
                           <Button
                              type="button"
                              className="min-h-11"
                              onClick={() => {
                                 setConfirming(null);
                                 resetCompose();
                              }}
                           >
                              Yes, paste a different reply
                           </Button>
                        </div>
                     </div>
                  ) : confirming === "remove" ? (
                     <div role="group" aria-label="Remove the pasted review" className="grid w-full gap-2 rounded-md border border-border p-3">
                        <p className="m-0 text-body">Remove this review from this browser? Your ticks go too. Your attempt and answers stay.</p>
                        <div className="flex flex-wrap gap-3">
                           <Button ref={confirmFirstRef} type="button" variant="outline" className="min-h-11" onClick={() => setConfirming(null)}>
                              Keep it
                           </Button>
                           <Button type="button" variant="destructive" className="min-h-11" onClick={() => void removeRecord()}>
                              Remove from this browser
                           </Button>
                        </div>
                     </div>
                  ) : (
                     <>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirming("replace")}>
                           Paste a different reply
                        </Button>
                        <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirming("remove")}>
                           Remove from this browser
                        </Button>
                        <CopyAsText record={record} />
                     </>
                  )}
               </div>
            </div>
         ) : null}
      </section>
   );
}

function ResultSection({
   title,
   entries,
   missing,
   renderEntry,
}: {
   title: string;
   entries: string[];
   missing: string;
   renderEntry: (entry: string, key: number) => React.ReactNode;
}) {
   return (
      <div>
         <h3 className="m-0 text-body font-semibold">{title}</h3>
         {entries.length === 0 ? (
            <p className="m-0 mt-1 text-supporting text-muted-foreground">{missing}</p>
         ) : (
            <ul className="m-0 mt-2 grid gap-2 pl-5">
               {entries.map((entry, index) => (
                  <li key={index} className="text-body">
                     {renderEntry(entry, index)}
                  </li>
               ))}
            </ul>
         )}
      </div>
   );
}

/** "Copy as text" keeps the unchecked source line (design v1 item 6). */
function CopyAsText({ record }: { record: PastebackStorageRecord }) {
   const [done, setDone] = useState(false);
   const copyAll = useCallback(async () => {
      const lines = ["From your own AI chat. Not checked by InterviewNotes.", ""];
      if (record.strengths.length > 0) lines.push("Strengths", ...record.strengths.map((entry) => `- ${entry}`), "");
      if (record.gaps.length > 0) lines.push("Gaps", ...record.gaps.map((entry) => `- ${entry}`), "");
      if (record.next_steps.length > 0) lines.push("Next steps", ...record.next_steps.map((entry) => `- ${entry}`), "");
      if (record.remaining_text.trim() !== "") lines.push("Other text from the reply", record.remaining_text);
      try {
         await navigator.clipboard.writeText(lines.join("\n"));
         setDone(true);
      } catch {
         setDone(false);
      }
   }, [record]);
   return (
      <Button type="button" variant="ghost" className="min-h-11" onClick={() => void copyAll()}>
         {done ? "Copied" : "Copy as text"}
      </Button>
   );
}
