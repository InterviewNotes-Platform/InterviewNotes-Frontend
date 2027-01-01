"use client";

/**
 * One conversation plan open in the pane: the muted-blue kick of a conversation ahead, the core writing
 * parts, the rest opening on demand, and beside the writing the "What you learned" aside — the first
 * lines of lessons from the learner's own journal entries, each with "Add to my points". The button only
 * copies words into the plan's main points (design rule); entries and plans are never linked.
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { ConversationPlan, InterviewJournalEntry, PlanKind, PlanStatus } from "@/lib/preparation/types";
import { PLAN_KINDS, PLAN_STATUSES } from "@/lib/preparation/types";
import { useLeaveGuard } from "@/components/prepare/editor/useLeaveGuard";
import { useAutosave } from "./autosave";
import { KIND_WORDS, PLAN_PARTS, SENSITIVITY_NOTE, STATUS_WORDS } from "./copy";
import { planAsText, planFactLine } from "./shared";
import { SaveLine } from "./SaveLine";

export function PlanEditor({
   plan,
   entries,
   repository,
   onSaved,
   onDeleted,
   focusFirstEmpty,
}: {
   plan: ConversationPlan;
   entries: InterviewJournalEntry[];
   repository: PreparationRepository;
   onSaved: (row: ConversationPlan) => void;
   onDeleted: (id: string) => void;
   /** Set when the learner arrived through "Write it": the first unwritten core part takes focus. */
   focusFirstEmpty?: boolean;
}) {
   const reportRef = useRef(onSaved);
   useEffect(() => {
      reportRef.current = onSaved;
   }, [onSaved]);
   const autosave = useAutosave<ConversationPlan>(
      useMemo(
         () => ({
            repository,
            row: plan,
            draftKey: `conversation-plan:${plan.id}`,
            schemaVersion: "in.prep-conversation-plan-draft/1",
            patch: (dirty, version, sourceDraftVersion) => ({ ...dirty, version, ...(sourceDraftVersion ? { source_draft_version: sourceDraftVersion } : {}) }),
            save: (row, body) => repository.patchConversationPlan(row.id, body as never),
            reload: (row) => repository.readConversationPlan(row.id),
            onSaved: (row) => reportRef.current(row),
         }),
         [repository, plan]
      )
   );

   return <PlanForm autosave={autosave} entries={entries} repository={repository} onDeleted={onDeleted} focusFirstEmpty={focusFirstEmpty === true} />;
}

function PlanForm({
   autosave,
   entries,
   repository,
   onDeleted,
   focusFirstEmpty,
}: {
   autosave: ReturnType<typeof useAutosave<ConversationPlan>>;
   entries: InterviewJournalEntry[];
   repository: PreparationRepository;
   onDeleted: (id: string) => void;
   focusFirstEmpty: boolean;
}) {
   const [detailsOpen, setDetailsOpen] = useState(false);
   const [confirmingDelete, setConfirmingDelete] = useState(false);
   const [deleting, setDeleting] = useState(false);
   const [copied, setCopied] = useState(false);
   const [reading, setReading] = useState<ConversationPlan | null>(null);
   const [openExtra, setOpenExtra] = useState<Set<string>>(new Set());
   const { saveState, edit, retry, restored, draftSettled, draftNotice, current } = autosave;

   const value = (field: keyof ConversationPlan): string => {
      if (field in restored) return String(restored[field] ?? "");
      const v = current[field];
      return typeof v === "string" ? v : "";
   };

   const lessons = useMemo(
      () =>
         entries
            .filter((entry) => entry.lessons.trim().length > 0)
            .map((entry) => ({ id: entry.id, firstLine: entry.lessons.split("\n")[0].trim() }))
            .filter((row) => row.firstLine.length > 0)
            .slice(0, 6),
      [entries]
   );

   const coreParts = PLAN_PARTS.filter((part) => part.core);
   /* Commit-time focus, not a passive effect: the field is focused as part of the same commit that mounts
      it, so the focus can never lag the input's appearance by a frame or more. */
   const focusKey = focusFirstEmpty ? (coreParts.find((part) => value(part.key).trim().length === 0) ?? coreParts[0]).key : null;
   const extraParts = PLAN_PARTS.filter((part) => !part.core && (openExtra.has(part.key) || value(part.key).trim().length > 0));
   const closedParts = PLAN_PARTS.filter((part) => !part.core && !openExtra.has(part.key) && value(part.key).trim().length === 0);

   /* "Add to my points" copies the words — nothing else. No link is recorded anywhere. */
   const addToPoints = (words: string) => {
      /* Append to what the field holds right now — words typed since the last save landed are part of it. */
      const input = document.getElementById("pp-key_points");
      const existing = input instanceof HTMLTextAreaElement ? input.value : value("key_points");
      const next = existing.trim().length > 0 ? `${existing.replace(/\n+$/, "")}\n${words}` : words;
      edit("key_points", next);
      /* The field is controlled by defaultValue, so the appended words need the input itself updated. */
      if (input instanceof HTMLTextAreaElement) input.value = next;
   };

   /* Signing out or leaving the page with unconfirmed words settles first: the server must hold them
      before the page lets go, the same contract the preparation editors follow. */
   useLeaveGuard({ active: autosave.hasPendingWork, settle: autosave.settle });
   useEffect(() => {
      if (!autosave.hasPendingWork) return;
      const ask = (event: BeforeUnloadEvent) => event.preventDefault();
      window.addEventListener("beforeunload", ask);
      return () => window.removeEventListener("beforeunload", ask);
   }, [autosave.hasPendingWork]);

   const doDelete = async () => {
      setDeleting(true);
      /* Cancel before the request, not after: a timer fired mid-delete would otherwise write the deleted
         row's words into a draft. The pending words come back if the delete fails. */
      const pending = autosave.cancel();
      try {
         await repository.deleteConversationPlan(current.id, current.version);
         onDeleted(current.id);
      } catch {
         autosave.restore(pending);
         setDeleting(false);
         setConfirmingDelete(false);
      }
   };

   /* Copy and the reading view must show exactly what is on screen, including the words typed since the
      last save landed — so both read the fields' live values, not only the server row. */
   const liveValues = (): Record<string, unknown> => {
      const live: Record<string, unknown> = {};
      for (const part of PLAN_PARTS) {
         const input = document.getElementById(`pp-${part.key}`);
         if (input instanceof HTMLTextAreaElement) live[part.key] = input.value;
      }
      return live;
   };

   const copyText = async () => {
      try {
         await navigator.clipboard.writeText(planAsText({ ...current, ...liveValues() }));
         setCopied(true);
         setTimeout(() => setCopied(false), 2000);
      } catch {
         /* Clipboard can be denied; nothing to repair. */
      }
   };

   return (
      <div className="min-w-0" data-plan-editor>
         <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-[var(--link,#35597d)]">
               <span aria-hidden className="inline-block h-[9px] w-[9px] rounded-[3px] bg-current" />
               {KIND_WORDS[current.kind]}
               {current.sensitivity === "confidential" ? (
                  <span className="rounded-md border border-border px-[7px] text-[13px] font-semibold leading-[21px] text-muted-foreground">Confidential</span>
               ) : null}
            </p>
            <div className="flex items-center gap-1">
               <SaveLine state={saveState} onRetry={retry} />
               <button type="button" onClick={() => setReading({ ...current, ...liveValues() })} className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[14px] font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground">
                  Read it through
               </button>
               <button type="button" onClick={copyText} className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[14px] font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground">
                  {copied ? "Copied" : "Copy as text"}
               </button>
               {!confirmingDelete ? (
                  <button
                     type="button"
                     onClick={() => setConfirmingDelete(true)}
                     className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[14px] font-medium text-muted-foreground transition-micro hover:bg-muted hover:text-foreground"
                  >
                     Delete
                  </button>
               ) : (
                  <span className="inline-flex flex-wrap items-center gap-2 rounded-xl border border-border bg-background px-3 py-1.5">
                     <span className="text-[13.5px] text-muted-foreground">Delete this plan? There is no undo.</span>
                     <button type="button" onClick={() => setConfirmingDelete(false)} className="inline-flex min-h-11 cursor-pointer items-center px-1 text-[14px] font-medium text-foreground">
                        Keep it
                     </button>
                     <button type="button" onClick={doDelete} disabled={deleting} className="inline-flex min-h-11 cursor-pointer items-center px-1 text-[14px] font-semibold text-destructive">
                        {deleting ? "Deleting…" : "Delete it"}
                     </button>
                  </span>
               )}
            </div>
         </div>
         <h2 className="m-0 mt-1 text-[26px] font-semibold leading-[1.25] tracking-[-0.01em] text-balance">{current.title}</h2>
         <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[14px] text-muted-foreground">
            <span>{planFactLine(current)}</span>
            <button type="button" onClick={() => setDetailsOpen((open) => !open)} className="inline-flex min-h-11 cursor-pointer items-center px-1 text-[14px] font-medium text-link underline-offset-2 hover:underline" aria-expanded={detailsOpen}>
               Change
            </button>
         </div>
         {detailsOpen ? (
            <div className="mt-3 grid grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-background p-4 sm:grid-cols-2">
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Title</span>
                  <input className="inp" maxLength={200} defaultValue={current.title} onChange={(e) => edit("title", e.target.value)} aria-label="Title" />
               </div>
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Kind</span>
                  <select className="inp" defaultValue={current.kind} onChange={(e) => edit("kind", e.target.value as PlanKind)} aria-label="Kind">
                     {PLAN_KINDS.map((kind) => (
                        <option key={kind} value={kind}>
                           {KIND_WORDS[kind]}
                        </option>
                     ))}
                  </select>
               </div>
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Who with</span>
                  <input className="inp" maxLength={200} placeholder="Hiring manager" defaultValue={current.audience ?? ""} onChange={(e) => edit("audience", e.target.value || null)} aria-label="Who with" />
               </div>
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Date</span>
                  <input className="inp" type="date" defaultValue={current.planned_on ?? ""} onChange={(e) => edit("planned_on", e.target.value || null)} aria-label="Date" />
               </div>
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Where it stands — your own note</span>
                  <select className="inp" defaultValue={current.status} onChange={(e) => edit("status", e.target.value as PlanStatus)} aria-label="Status, your own note">
                     {PLAN_STATUSES.map((status) => (
                        <option key={status} value={status}>
                           {STATUS_WORDS[status]}
                        </option>
                     ))}
                  </select>
               </div>
               <div className="min-w-0">
                  <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">Mark as confidential</span>
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px] text-foreground">
                     <input type="checkbox" defaultChecked={current.sensitivity === "confidential"} onChange={(e) => edit("sensitivity", e.target.checked ? "confidential" : "normal")} />
                     Confidential
                  </label>
                  <p className="m-0 mt-1 text-[13px] leading-relaxed text-muted-foreground">{SENSITIVITY_NOTE}</p>
               </div>
            </div>
         ) : null}
         {draftNotice ? <p className="m-0 mt-3 text-[13.5px] text-muted-foreground">{draftNotice}</p> : null}
         {!draftSettled ? (
            <p className="mt-6 text-[14px] text-muted-foreground">Opening…</p>
         ) : (
            <div className="mt-4 grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_240px]">
               <div className="flex min-w-0 flex-col gap-5">
                  {[...coreParts, ...extraParts].map((part) => (
                     <div key={part.key} className="min-w-0">
                        <label className="mb-1 block text-[14px] font-semibold text-muted-foreground" htmlFor={`pp-${part.key}`}>
                           {part.heading}
                        </label>
                        <textarea
                           id={`pp-${part.key}`}
                           autoFocus={part.key === focusKey}
                           rows={part.maxLength > 2_000 ? 4 : 3}
                           maxLength={part.maxLength}
                           placeholder={part.placeholder}
                           defaultValue={value(part.key)}
                           onChange={(e) => edit(part.key, e.target.value)}
                           className="inp min-h-11 w-full resize-y"
                        />
                     </div>
                  ))}
                  {closedParts.length > 0 ? (
                     <div className="flex flex-wrap gap-1">
                        {closedParts.map((part) => (
                           <button
                              key={part.key}
                              type="button"
                              onClick={() => setOpenExtra((open) => new Set(open).add(part.key))}
                              className="inline-flex min-h-11 cursor-pointer items-center rounded-full px-3 text-[14px] font-medium text-link transition-micro hover:bg-muted"
                           >
                              + {part.heading}
                           </button>
                        ))}
                     </div>
                  ) : null}
               </div>
               {lessons.length > 0 ? (
                  <aside aria-label="From your interviews" className="min-w-0 rounded-2xl border border-border/60 bg-background p-4">
                     <h3 className="m-0 text-[14px] font-semibold text-muted-foreground">What you learned</h3>
                     <ul className="m-0 mt-2 flex list-none flex-col gap-3 p-0">
                        {lessons.map((lesson) => (
                           <li key={lesson.id} className="min-w-0">
                              <p className="m-0 text-[13.5px] leading-relaxed text-foreground">{lesson.firstLine}</p>
                              <button
                                 type="button"
                                 onClick={() => addToPoints(lesson.firstLine)}
                                 aria-label={`Add to my main points: ${lesson.firstLine}`}
                                 className="inline-flex min-h-11 cursor-pointer items-center px-0 text-[13.5px] font-medium text-link underline-offset-2 hover:underline"
                              >
                                 Add to my points
                              </button>
                           </li>
                        ))}
                     </ul>
                  </aside>
               ) : null}
            </div>
         )}
         {reading ? (
            <div role="dialog" aria-modal="true" aria-label={`Read it through: ${reading.title}`} className="fixed inset-0 z-50 overflow-y-auto bg-background p-6 sm:p-10">
               <div className="mx-auto max-w-2xl">
                  <div className="flex items-center justify-between gap-3">
                     <h2 className="m-0 text-[24px] font-semibold text-balance">{reading.title}</h2>
                     <button type="button" onClick={() => setReading(null)} autoFocus className="inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted">
                        Back to writing
                     </button>
                  </div>
                  <div className="mt-6 flex flex-col gap-6">
                     {PLAN_PARTS.map((part) => {
                        const bodyValue = reading[part.key as keyof ConversationPlan];
                        const body = typeof bodyValue === "string" ? bodyValue.trim() : "";
                        if (!body) return null;
                        return (
                           <section key={part.key}>
                              <h3 className="m-0 text-[14px] font-semibold text-muted-foreground">{part.heading}</h3>
                              <p className="m-0 mt-1 whitespace-pre-wrap text-[16px] leading-relaxed text-foreground">{body}</p>
                           </section>
                        );
                     })}
                  </div>
               </div>
            </div>
         ) : null}
      </div>
   );
}
