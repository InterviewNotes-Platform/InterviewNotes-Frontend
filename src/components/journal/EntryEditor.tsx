"use client";

/**
 * One journal entry open in the pane: the warm-brown kick of an interview that happened, the facts line
 * with Change, the four writing parts saving as they are typed, the questions note beside that part in
 * plain words, and Copy as text / delete behind the More menu. Nothing here is measured — the outcome
 * words always say "You noted".
 */

import { useEffect, useMemo, useRef, useState } from "react";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { InterviewJournalEntry, JournalFormat, JournalOutcome, JournalStage } from "@/lib/preparation/types";
import { JOURNAL_FORMATS, JOURNAL_OUTCOMES, JOURNAL_STAGES } from "@/lib/preparation/types";
import { useLeaveGuard } from "@/components/prepare/editor/useLeaveGuard";
import { useAutosave } from "./autosave";
import { ENTRY_PARTS, FORMAT_WORDS, OUTCOME_WORDS, QUESTIONS_NOTE, SENSITIVITY_NOTE, STAGE_WORDS } from "./copy";
import { entryAsText, entryFactLine } from "./shared";
import { SaveLine } from "./SaveLine";

export function EntryEditor({
   entry,
   repository,
   onSaved,
   onDeleted,
}: {
   entry: InterviewJournalEntry;
   repository: PreparationRepository;
   onSaved: (row: InterviewJournalEntry) => void;
   onDeleted: (id: string) => void;
}) {
   const reportRef = useRef(onSaved);
   useEffect(() => {
      reportRef.current = onSaved;
   }, [onSaved]);
   const autosave = useAutosave<InterviewJournalEntry>(
      useMemo(
         () => ({
            repository,
            row: entry,
            draftKey: `interview-journal:${entry.id}`,
            schemaVersion: "in.prep-journal-draft/1",
            patch: (dirty, version, sourceDraftVersion) => ({ ...dirty, version, ...(sourceDraftVersion ? { source_draft_version: sourceDraftVersion } : {}) }),
            save: (row, body) => repository.patchJournalEntry(row.id, body as never),
            reload: (row) => repository.readJournalEntry(row.id),
            onSaved: (row) => reportRef.current(row),
         }),
         [repository, entry]
      )
   );

   return <EntryForm autosave={autosave} repository={repository} onDeleted={onDeleted} />;
}

function EntryForm({
   autosave,
   repository,
   onDeleted,
}: {
   autosave: ReturnType<typeof useAutosave<InterviewJournalEntry>>;
   repository: PreparationRepository;
   onDeleted: (id: string) => void;
}) {
   const [detailsOpen, setDetailsOpen] = useState(false);
   const [confirmingDelete, setConfirmingDelete] = useState(false);
   const [deleting, setDeleting] = useState(false);
   const [copied, setCopied] = useState(false);
   const { saveState, edit, retry, restored, draftSettled, draftNotice, current } = autosave;

   const value = (field: keyof InterviewJournalEntry): string => {
      if (field in restored) return String(restored[field] ?? "");
      const v = current[field];
      return typeof v === "string" ? v : "";
   };

   const change = (field: string, v: unknown) => edit(field, v);

   const copyText = async () => {
      try {
         const live: Record<string, unknown> = {};
         for (const part of ENTRY_PARTS) {
            const input = document.getElementById(`ep-${part.key}`);
            if (input instanceof HTMLTextAreaElement) live[part.key] = input.value;
         }
         await navigator.clipboard.writeText(entryAsText({ ...current, ...live }));
         setCopied(true);
         setTimeout(() => setCopied(false), 2000);
      } catch {
         /* Clipboard can be denied; nothing to repair. */
      }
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
         await repository.deleteJournalEntry(current.id, current.version);
         onDeleted(current.id);
      } catch {
         autosave.restore(pending);
         setDeleting(false);
         setConfirmingDelete(false);
      }
   };

   return (
      <div className="min-w-0" data-journal-entry-editor>
         <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-[var(--hint,#83502a)]">
               <span aria-hidden className="inline-block h-[9px] w-[9px] rounded-[3px] bg-current" />
               {STAGE_WORDS[current.stage]}
               {current.sensitivity === "confidential" ? (
                  <span className="rounded-md border border-border px-[7px] text-[13px] font-semibold leading-[21px] text-muted-foreground">Confidential</span>
               ) : null}
            </p>
            <div className="flex items-center gap-1">
               <SaveLine state={saveState} onRetry={retry} />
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
                     <span className="text-[13.5px] text-muted-foreground">Delete this entry? There is no undo.</span>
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
            <span>{entryFactLine(current)}</span>
            <button type="button" onClick={() => setDetailsOpen((open) => !open)} className="inline-flex min-h-11 cursor-pointer items-center px-1 text-[14px] font-medium text-link underline-offset-2 hover:underline" aria-expanded={detailsOpen}>
               Change
            </button>
         </div>
         {detailsOpen ? (
            <div className="mt-3 grid grid-cols-1 gap-3 rounded-2xl border border-border/60 bg-background p-4 sm:grid-cols-2">
               <Field label="Title">
                  <input
                     className="inp"
                     maxLength={200}
                     defaultValue={current.title}
                     onChange={(e) => change("title", e.target.value)}
                     aria-label="Title"
                  />
               </Field>
               <Field label="Round">
                  <select className="inp" defaultValue={current.stage} onChange={(e) => change("stage", e.target.value as JournalStage)} aria-label="Round">
                     {JOURNAL_STAGES.map((stage) => (
                        <option key={stage} value={stage}>
                           {STAGE_WORDS[stage]}
                        </option>
                     ))}
                  </select>
               </Field>
               <Field label="Company">
                  <input className="inp" maxLength={200} defaultValue={current.company ?? ""} onChange={(e) => change("company", e.target.value || null)} aria-label="Company" />
               </Field>
               <Field label="Role">
                  <input className="inp" maxLength={200} defaultValue={current.role ?? ""} onChange={(e) => change("role", e.target.value || null)} aria-label="Role" />
               </Field>
               <Field label="Date">
                  <input className="inp" type="date" defaultValue={current.interview_on ?? ""} onChange={(e) => change("interview_on", e.target.value || null)} aria-label="Interview date" />
               </Field>
               <Field label="How it happened">
                  <select className="inp" defaultValue={current.format} onChange={(e) => change("format", e.target.value as JournalFormat)} aria-label="Format">
                     {JOURNAL_FORMATS.map((format) => (
                        <option key={format} value={format}>
                           {FORMAT_WORDS[format]}
                        </option>
                     ))}
                  </select>
               </Field>
               <Field label="How it turned out — your own note">
                  <select className="inp" defaultValue={current.outcome} onChange={(e) => change("outcome", e.target.value as JournalOutcome)} aria-label="Outcome, your own note">
                     {JOURNAL_OUTCOMES.map((outcome) => (
                        <option key={outcome} value={outcome}>
                           {OUTCOME_WORDS[outcome]}
                        </option>
                     ))}
                  </select>
               </Field>
               <Field label="Mark as confidential">
                  <label className="flex min-h-11 cursor-pointer items-center gap-2 text-[14px] text-foreground">
                     <input
                        type="checkbox"
                        defaultChecked={current.sensitivity === "confidential"}
                        onChange={(e) => change("sensitivity", e.target.checked ? "confidential" : "normal")}
                     />
                     Confidential
                  </label>
                  <p className="m-0 mt-1 text-[13px] leading-relaxed text-muted-foreground">{SENSITIVITY_NOTE}</p>
               </Field>
            </div>
         ) : null}
         {draftNotice ? <p className="m-0 mt-3 text-[13.5px] text-muted-foreground">{draftNotice}</p> : null}
         {!draftSettled ? (
            <p className="mt-6 text-[14px] text-muted-foreground">Opening…</p>
         ) : (
            <div className="mt-4 flex flex-col gap-5">
               {ENTRY_PARTS.map((part) => (
                  <div key={part.key} className="min-w-0">
                     <label className="mb-1 block text-[14px] font-semibold text-muted-foreground" htmlFor={`ep-${part.key}`}>
                        {part.heading}
                     </label>
                     {part.key === "questions_recalled" ? <p className="m-0 mb-1.5 text-[13px] leading-relaxed text-muted-foreground">{QUESTIONS_NOTE}</p> : null}
                     <textarea
                        id={`ep-${part.key}`}
                        rows={part.maxLength > 6_000 ? 5 : 3}
                        maxLength={part.maxLength}
                        placeholder={part.placeholder}
                        defaultValue={value(part.key)}
                        onChange={(e) => change(part.key, e.target.value)}
                        className="inp min-h-11 w-full resize-y"
                     />
                  </div>
               ))}
            </div>
         )}
      </div>
   );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
   return (
      <div className="min-w-0">
         <span className="mb-1 block text-[13px] font-semibold text-muted-foreground">{label}</span>
         {children}
      </div>
   );
}
