"use client";

import Link from "next/link";
import { NotebookPen } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type React from "react";
import type { RefObject } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { preparationRepository } from "@/lib/preparation/client";
import { compareMistakesForTrail, readAllMistakes } from "@/lib/preparation/mistakes";
import { mistakeDraftPayload, newMistakeDraftPayload } from "@/lib/preparation/mistake-drafts";
import { preparationResourceHref } from "@/lib/preparation/href";
import { newPreparationWriteKey, PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { MistakeCreateInput, MistakeDraftPayload, MistakePatchInput, PrepMistake, RevisionScheduleEntry } from "@/lib/preparation/types";
import { PreparationUnavailable } from "./PreparationUnavailable";
import { useUnloadWarning } from "./useUnloadWarning";
import { ListFooter, SectionFailed, SignInState, usePaginatedRead, usePreparationRead, useSignin } from "./reads";
import { TOPIC_PRESENTATIONS, topicPresentation } from "./trail/presentation";
import { REVISION_GAPS, revisitWhen } from "./trail/revision";
import { RevisionAnswers, type RevisionChangeReason } from "./trail/RevisionAnswers";
import { TrailStop } from "./trail/Trail";

/**
 * The approved mistakes trail at `/progress/mistakes`. Active rows are ordered by their fixed revisit instant;
 * put-away rows remain owner history. Editing is versioned, deletion is deliberate, and no topic key is treated
 * as a catalogue taxonomy or evidence skill.
 */

const SOURCE_TEXT: Record<PrepMistake["source_kind"], string> = {
   manual: "Noted by you",
   quiz_attempt: "From a quiz attempt",
   practice_attempt: "From a practice attempt",
   external_coding_problem: "From external practice",
   mock_session: "From a mock interview",
   other: "Noted by you",
};

function useRetry(): [number, () => void] {
   const [attempt, setAttempt] = useState(0);
   return [attempt, () => setAttempt((value) => value + 1)];
}

function writeError(error: unknown, noun: string): string {
   if (error instanceof PreparationReadError && error.conflict) return `This ${noun} changed somewhere else. Read it again before trying once more.`;
   return `The ${noun} could not be saved. Your words are still here; try again.`;
}

export function topicKeysFromText(text: string): string[] {
   return [...new Set(text.split(",").map((topic) => topic.trim().toLowerCase()).filter(Boolean))];
}

export function validateTopics(topicKeys: string[]): string | null {
   if (topicKeys.length > 20) return "Use at most 20 topics.";
   if (topicKeys.some((topic) => topic.length > 60)) return "Each topic must be at most 60 characters.";
   return null;
}

function toggleTopic(text: string, key: string): string {
   const keys = topicKeysFromText(text);
   return (keys.includes(key) ? keys.filter((topic) => topic !== key) : [...keys, key]).join(", ");
}

function TopicSuggestions({ value, onChange, disabled = false }: { value: string; onChange: (value: string) => void; disabled?: boolean }) {
   const selected = topicKeysFromText(value);
   return (
      <div>
         <span className="block text-supporting text-muted-foreground">Suggestions — your topics can still be your own words.</span>
         <div role="group" aria-label="Topic suggestions" className="mt-2 flex flex-wrap gap-2">
            {Object.entries(TOPIC_PRESENTATIONS).map(([key, presentation]) => {
               const Icon = presentation.Icon;
               return (
                  <button
                     key={key}
                     type="button"
                     style={presentation.style}
                     aria-pressed={selected.includes(key)}
                     disabled={disabled}
                     onClick={() => onChange(toggleTopic(value, key))}
                     className={`inline-flex min-h-11 items-center gap-2 rounded-full border-[1.5px] border-input px-3 text-sm font-semibold transition-micro hover:border-primary ${presentation.chip}`}
                  >
                     <Icon size={20} strokeWidth={1.9} aria-hidden="true" />
                     {presentation.label}
                  </button>
               );
            })}
         </div>
      </div>
   );
}

export function MistakeFields({
   title,
   detail,
   topics,
   onTitle,
   onDetail,
   onTopics,
   titleRef,
   disabled = false,
}: {
   title: string;
   detail: string;
   topics: string;
   onTitle: (value: string) => void;
   onDetail: (value: string) => void;
   onTopics: (value: string) => void;
   titleRef?: React.Ref<HTMLInputElement>;
   disabled?: boolean;
}) {
   return (
      <div className="grid gap-4">
         <label className="block text-sm font-semibold text-foreground">
            What went wrong?
            <input
               ref={titleRef}
               value={title}
               maxLength={200}
               disabled={disabled}
               onChange={(event) => onTitle(event.target.value)}
               className="mt-1.5 h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
            />
         </label>
         <TopicSuggestions value={topics} onChange={onTopics} disabled={disabled} />
         <label className="block text-sm font-semibold text-foreground">
            Topics <span className="font-normal text-muted-foreground">(optional, separated by commas)</span>
            <input
               value={topics}
               disabled={disabled}
               onChange={(event) => onTopics(event.target.value)}
               className="mt-1.5 h-11 w-full rounded-lg border border-input bg-transparent px-3 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
            />
         </label>
         <label className="block text-sm font-semibold text-foreground">
            Next time I will <span className="font-normal text-muted-foreground">(optional)</span>
            <textarea
               value={detail}
               maxLength={20000}
               rows={4}
               disabled={disabled}
               onChange={(event) => onDetail(event.target.value)}
               className="mt-1.5 w-full rounded-lg border border-input bg-transparent px-3 py-2 text-sm font-normal outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px]"
            />
         </label>
      </div>
   );
}

export function SaveProblem({ kind, onRetry, onUseLatest }: { kind: "fail" | "conflict"; onRetry: () => void; onUseLatest?: () => void }) {
   const conflict = kind === "conflict";
   return (
      <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
         <span>
            <b className="text-[#83502a] dark:text-[#d9ad84]">{conflict ? "Changed on another device." : "Didn't save."}</b> {conflict ? "Yours isn't saved yet." : "Nothing is lost."}
         </span>
         <button type="button" onClick={conflict && onUseLatest ? onUseLatest : onRetry} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
            {conflict && onUseLatest ? "Load latest and save mine" : "Try again"}
         </button>
      </div>
   );
}

type EditValues = { title: string; detail: string; topics: string };
type EditDraftState = "loading" | "ready" | "saving" | "failed" | "conflict" | "unsupported";
type EditDraftBase = { version: number; status: "active" | "resolved"; resource: PrepMistake["resource"]; source_kind: PrepMistake["source_kind"]; title: string; detail: string; topic_keys: string[] };

function editDraftBody(values: EditValues, base: EditDraftBase): MistakeDraftPayload {
   const title = values.title.trim();
   const detail = values.detail.trim();
   const topicKeys = topicKeysFromText(values.topics);
   const body = newMistakeDraftPayload({
      base_version: base.version,
      title,
      detail,
      topic_keys: topicKeys,
      status: base.status,
      resource: base.resource,
      source_kind: base.source_kind,
   });
   if (!title || title === base.title) delete body.title;
   if (detail === base.detail) delete body.detail;
   if (JSON.stringify(topicKeys) === JSON.stringify(base.topic_keys)) delete body.topic_keys;
   return body;
}

function editDraftFingerprint(values: EditValues, base: EditDraftBase): string {
   return JSON.stringify(editDraftBody(values, base));
}

type CreateValues = EditValues & { bringBack: boolean };
type CreateDraftContext = { resource: MistakeDraftPayload["resource"]; source_kind: NonNullable<MistakeDraftPayload["source_kind"]> };
const MANUAL_CREATE_CONTEXT: CreateDraftContext = { resource: null, source_kind: "manual" };

function sameCreateContext(left: CreateDraftContext, right: CreateDraftContext): boolean {
   if (left.source_kind !== right.source_kind) return false;
   if (!left.resource || !right.resource) return left.resource === right.resource;
   return left.resource.kind === right.resource.kind && left.resource.id === right.resource.id && left.resource.schema_version === right.resource.schema_version;
}

function createDraftBody(values: CreateValues, context: CreateDraftContext): MistakeDraftPayload {
   return newMistakeDraftPayload({
      base_version: null,
      title: values.title.trim(),
      detail: values.detail.trim(),
      topic_keys: topicKeysFromText(values.topics),
      status: values.bringBack ? "active" : "resolved",
      resource: context.resource ?? null,
      source_kind: context.source_kind,
   });
}

function createDraftFingerprint(values: CreateValues, context: CreateDraftContext): string {
   return JSON.stringify(createDraftBody(values, context));
}

type EditState = "idle" | "saving" | "saved" | "fail" | "conflict";
type DeleteState = "idle" | "saving" | "failed" | "conflict";

export function MistakeEditForm({ mistake, repository, onCancel, onDone }: { mistake: PrepMistake; repository: PreparationRepository; onCancel: (conflicted?: boolean) => void; onDone: () => void }) {
   const [title, setTitle] = useState(mistake.title);
   const [detail, setDetail] = useState(mistake.detail);
   const [topics, setTopics] = useState(mistake.topic_keys.join(", "));
   const dirtyFieldsRef = useRef({ title: false, detail: false, topics: false });
   const [touched, setTouched] = useState(false);
   const [state, setState] = useState<EditState>("idle");
   const [error, setError] = useState<string | null>(null);
   const [confirmDelete, setConfirmDelete] = useState(false);
   const [deleteState, setDeleteState] = useState<DeleteState>("idle");
   const [draftState, setDraftState] = useState<EditDraftState>("loading");
   const [draftNotice, setDraftNotice] = useState<string | null>(null);
   const titleRef = useRef<HTMLInputElement>(null);
   const onDoneRef = useRef(onDone);
   const mountedRef = useRef(true);
   const draftKey = `mistake:${mistake.id}`;
   const [draftBase] = useState({ version: mistake.version, status: mistake.status, resource: mistake.resource, source_kind: mistake.source_kind, title: mistake.title, detail: mistake.detail, topic_keys: mistake.topic_keys });
   /* The fingerprint of the form content the server is known to hold — the row itself at first, then each
      acknowledged draft write or restore. The tab-close warning arms while the form differs from it. */
   const [syncedFingerprint, setSyncedFingerprint] = useState(() => editDraftFingerprint({ title: mistake.title, detail: mistake.detail, topics: mistake.topic_keys.join(", ") }, { version: mistake.version, status: mistake.status, resource: mistake.resource, source_kind: mistake.source_kind, title: mistake.title, detail: mistake.detail, topic_keys: mistake.topic_keys }));
   const draftVersionRef = useRef(0);
   const draftFingerprintRef = useRef<string | null>(null);
   const draftSavingRef = useRef(false);
   const draftIdleRef = useRef<Promise<void>>(Promise.resolve());
   const draftReadyRef = useRef<Promise<void>>(Promise.resolve());
   const formRef = useRef<EditValues>({ title: mistake.title, detail: mistake.detail, topics: mistake.topic_keys.join(", ") });
   const touchedRef = useRef(touched);
   const stateRef = useRef(state);
   const deleteStateRef = useRef(deleteState);
   const draftStateRef = useRef(draftState);
   const writeDraftRef = useRef<(values: EditValues, force?: boolean) => Promise<number | null>>(async () => null);

   useEffect(() => {
      mountedRef.current = true;
      return () => {
         mountedRef.current = false;
      };
   }, []);

   useEffect(() => {
      titleRef.current?.focus();
   }, []);

   useEffect(() => {
      onDoneRef.current = onDone;
   }, [onDone]);

   useEffect(() => {
      formRef.current = { title, detail, topics };
   }, [title, detail, topics]);

   useEffect(() => {
      touchedRef.current = touched;
      stateRef.current = state;
      deleteStateRef.current = deleteState;
      draftStateRef.current = draftState;
   }, [touched, state, deleteState, draftState]);

   useEffect(() => {
      let live = true;
      const load = (async () => {
         let protectTypedWords = false;
         try {
            const row = await repository.readDraft(draftKey);
            if (!live) return;
            draftVersionRef.current = row.version;
            const payload = mistakeDraftPayload(row);
            if (payload?.base_version === draftBase.version) {
               const current = formRef.current;
               const typedBeforeRestore = current.title !== draftBase.title || current.detail !== draftBase.detail || current.topics !== draftBase.topic_keys.join(", ");
               const hasDraftEdits = payload.title !== undefined || payload.detail !== undefined || payload.topic_keys !== undefined;
               if (typedBeforeRestore) {
                  if (hasDraftEdits) {
                     protectTypedWords = true;
                     setDraftNotice("A saved draft was not restored over the words already typed here.");
                  }
               } else {
                  const restored = { title: payload.title ?? draftBase.title, detail: payload.detail ?? draftBase.detail, topics: payload.topic_keys ? payload.topic_keys.join(", ") : draftBase.topic_keys.join(", ") };
                  if (payload.title !== undefined) dirtyFieldsRef.current.title = true;
                  if (payload.detail !== undefined) dirtyFieldsRef.current.detail = true;
                  if (payload.topic_keys !== undefined) dirtyFieldsRef.current.topics = true;
                  setTitle(restored.title);
                  setDetail(restored.detail);
                  setTopics(restored.topics);
                  draftFingerprintRef.current = editDraftFingerprint(restored, draftBase);
                  setSyncedFingerprint(editDraftFingerprint(restored, draftBase));
               }
            } else if (payload) {
               setDraftNotice("A draft from an older version is still saved; it was not restored over this newer mistake.");
            } else {
               setDraftNotice("A saved draft could not be read, so it was not restored.");
            }
            if (live) setDraftState(protectTypedWords ? "conflict" : "ready");
         } catch (read) {
            if (!live) return;
            if (read instanceof PreparationReadError && read.status === 404) setDraftState("ready");
            else setDraftState("failed");
         }
      })();
      draftReadyRef.current = load;
      return () => {
         live = false;
      };
   }, [repository, draftKey, draftBase]);

   const writeDraft = useCallback(
      async (values: EditValues, force = false): Promise<number | null> => {
         await draftReadyRef.current;
         if ((draftSavingRef.current && !force) || draftState === "unsupported") return null;
         if (force) await draftIdleRef.current;
         if (draftSavingRef.current) return null;
         draftSavingRef.current = true;
         draftFingerprintRef.current = editDraftFingerprint(values, draftBase);
         let release = () => {};
         draftIdleRef.current = new Promise<void>((resolve) => {
            release = resolve;
         });
         setDraftState("saving");
         try {
            const input = { schema_version: "in.prep-mistake-draft/1" as const, payload: editDraftBody(values, draftBase), version: draftVersionRef.current };
            let row;
            try {
               row = await repository.putDraft(draftKey, input);
            } catch (write) {
               if (!(write instanceof PreparationReadError && write.status === 404 && draftVersionRef.current !== 0)) throw write;
               row = await repository.putDraft(draftKey, { ...input, version: 0 });
            }
            draftVersionRef.current = row.version;
            setDraftState("ready");
            setSyncedFingerprint(editDraftFingerprint(values, draftBase));
            return row.version;
         } catch (write) {
            if (write instanceof PreparationReadError && write.conflict) setDraftState("conflict");
            else if (write instanceof PreparationReadError && (write.status === 400 || write.code === "validation_error")) setDraftState("unsupported");
            else setDraftState("failed");
            // If the recovery write never reached the server, the last acknowledged draft is still exact;
            // letting the final mistake write carry it allows the server's same-transaction cleanup.
            return draftVersionRef.current || null;
         } finally {
            draftSavingRef.current = false;
            release();
         }
      },
      [repository, draftKey, draftState, draftBase]
   );

   useEffect(() => {
      writeDraftRef.current = writeDraft;
   }, [writeDraft]);

   // Client navigation can happen inside the autosave debounce. Flush the current form on unmount, but never
   // race a final save/delete or overwrite a protected/conflicted draft implicitly.
   useEffect(() => {
      return () => {
         if (stateRef.current === "saving" || stateRef.current === "saved" || deleteStateRef.current === "saving") return;
         const lifecycle = draftStateRef.current;
         if (!touchedRef.current || lifecycle === "unsupported" || lifecycle === "conflict") return;
         if (draftFingerprintRef.current === editDraftFingerprint(formRef.current, draftBase)) return;
         void writeDraftRef.current(formRef.current, true);
      };
   }, [repository, draftBase]);

   useEffect(() => {
      if (state !== "saved") return;
      const close = window.setTimeout(() => onDoneRef.current(), 650);
      return () => window.clearTimeout(close);
   }, [state]);

   const fingerprint = editDraftFingerprint({ title, detail, topics }, draftBase);
   useUnloadWarning(fingerprint !== syncedFingerprint || draftState === "saving");
   const dirty = touched;
   useEffect(() => {
      if (!dirty || draftState === "loading" || draftState === "unsupported" || draftState === "conflict" || draftFingerprintRef.current === fingerprint) return;
      const timer = window.setTimeout(() => void writeDraft(formRef.current), 700);
      return () => window.clearTimeout(timer);
   }, [dirty, fingerprint, draftState, writeDraft]);

   async function resolveDraftConflict() {
      try {
         const latest = await repository.readDraft(draftKey);
         draftVersionRef.current = latest.version;
      } catch {
         setDraftState("failed");
         return;
      }
      await writeDraft(formRef.current, true);
   }

   function patchFor(version: number): MistakePatchInput | null {
      const dirty = dirtyFieldsRef.current;
      const patch: MistakePatchInput = { version };
      if (dirty.title) {
         const trimmedTitle = title.trim();
         if (!trimmedTitle) {
            setError("Give the mistake a short title.");
            return null;
         }
         patch.title = trimmedTitle;
      }
      if (dirty.detail) patch.detail = detail.trim();
      if (dirty.topics) {
         const topicKeys = topicKeysFromText(topics);
         const topicError = validateTopics(topicKeys);
         if (topicError) {
            setError(topicError);
            return null;
         }
         patch.topic_keys = topicKeys;
      }
      if (patch.title === undefined && patch.detail === undefined && patch.topic_keys === undefined) return null;
      return patch;
   }

   async function save(version = mistake.version, force = false) {
      if (!force && state === "saving") return;
      const dirty = dirtyFieldsRef.current;
      if (!dirty.title && !dirty.detail && !dirty.topics) {
         setState("saved");
         return;
      }
      const patch = patchFor(version);
      if (!patch) return;
      setState("saving");
      setError(null);
      try {
         const draftVersion = draftState === "unsupported" || draftState === "conflict" ? null : await writeDraft(formRef.current, true);
         await repository.patchMistake(mistake.id, { ...patch, ...(draftVersion ? { source_draft_version: draftVersion } : {}) });
         setSyncedFingerprint(editDraftFingerprint(formRef.current, draftBase));
         setState("saved");
      } catch (write) {
         setState(write instanceof PreparationReadError && write.conflict ? "conflict" : "fail");
      }
   }

   async function loadLatestAndSaveMine() {
      try {
         const latest = await repository.readMistake(mistake.id);
         if (!mountedRef.current) return;
         await save(latest.version, true);
      } catch {
         if (mountedRef.current) setState("fail");
      }
   }

   async function remove() {
      if (!confirmDelete) {
         setConfirmDelete(true);
         return;
      }
      if (deleteState === "saving") return;
      setDeleteState("saving");
      try {
         await repository.deleteMistake(mistake.id, mistake.version);
         onDone();
      } catch (write) {
         setDeleteState(write instanceof PreparationReadError && write.conflict ? "conflict" : "failed");
      }
   }

   return (
      <form
         className="grid gap-4"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
         onKeyDown={(event) => {
            if (event.key === "Escape" && state !== "saving" && deleteState !== "saving") {
               event.stopPropagation();
               onCancel(state === "conflict" || deleteState === "conflict");
            }
         }}
      >
         <MistakeFields
            title={title}
            detail={detail}
            topics={topics}
            onTitle={(value) => {
               setTouched(true);
               dirtyFieldsRef.current.title = true;
               setTitle(value);
            }}
            onDetail={(value) => {
               setTouched(true);
               dirtyFieldsRef.current.detail = true;
               setDetail(value);
            }}
            onTopics={(value) => {
               setTouched(true);
               dirtyFieldsRef.current.topics = true;
               setTopics(value);
            }}
            titleRef={titleRef}
            disabled={state === "saving" || state === "saved" || deleteState === "saving"}
         />
         {error ? (
            <p role="alert" className="m-0 text-sm text-destructive">
               {error}
            </p>
         ) : null}
         {draftNotice ? (
            <p role="status" className="m-0 text-sm text-muted-foreground">
               {draftNotice}
            </p>
         ) : null}
         {draftState === "conflict" ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">The draft changed somewhere else.</b> Your words are still here.
               </span>
               <button type="button" onClick={() => void resolveDraftConflict()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Save my words as the draft
               </button>
            </div>
         ) : null}
         <div className="flex flex-wrap items-center gap-3">
            <button type="submit" aria-disabled={state === "saving" || deleteState === "saving"} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground aria-disabled:cursor-progress aria-disabled:opacity-70">
               {state === "saving" ? "Saving…" : state === "saved" ? "Saved" : "Save"}
            </button>
            <button
               type="button"
               aria-disabled={state === "saving" || deleteState === "saving"}
               onClick={() => {
                  if (state !== "saving" && deleteState !== "saving") onCancel(state === "conflict" || deleteState === "conflict");
               }}
               className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60"
            >
               Cancel
            </button>
            <button
               type="button"
               aria-disabled={state === "saving" || deleteState === "saving"}
               onClick={() => void remove()}
               className="ml-auto inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-muted-foreground underline-offset-4 hover:text-destructive hover:underline aria-disabled:opacity-60"
            >
               {deleteState === "saving" ? "Deleting…" : confirmDelete ? "Delete for good?" : "Delete"}
            </button>
         </div>
         {state === "fail" || state === "conflict" ? <SaveProblem kind={state} onRetry={() => void save()} onUseLatest={() => void loadLatestAndSaveMine()} /> : null}
         {deleteState === "failed" ? (
            <p role="alert" className="m-0 text-sm text-destructive">
               The mistake could not be deleted. It is still here; tap Delete for good again to retry.
            </p>
         ) : null}
         {deleteState === "conflict" ? (
            <p role="alert" className="m-0 text-sm text-destructive">
               This mistake changed somewhere else. Cancel, read it again, and decide whether it should still be deleted.
            </p>
         ) : null}
      </form>
   );
}

function ResolvedActions({ mistake, repository, onChanged, onEdit, editButtonRef }: { mistake: PrepMistake; repository: PreparationRepository; onChanged: (reason?: RevisionChangeReason, message?: string) => void; onEdit: () => void; editButtonRef: React.Ref<HTMLButtonElement> }) {
   const [state, setState] = useState<"idle" | "saving" | "failed" | "conflict">("idle");

   async function bringBack() {
      if (state === "saving") return;
      setState("saving");
      try {
         await repository.patchMistake(mistake.id, { status: "active", version: mistake.version });
         onChanged("success");
      } catch (write) {
         setState(write instanceof PreparationReadError && write.conflict ? "conflict" : "failed");
         if (write instanceof PreparationReadError && write.conflict) onChanged("conflict", "Bring-back was not saved — the mistake changed elsewhere. The notebook has been read again.");
      }
   }

   const href = mistake.resource ? preparationResourceHref(mistake.resource) : null;
   return (
      <div className="grid gap-3">
         {mistake.detail ? <p className="m-0 text-body text-foreground">{mistake.detail}</p> : null}
         <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1 text-supporting text-muted-foreground">
            {href ? (
               <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center text-foreground underline underline-offset-4">
                  Open the linked page
               </Link>
            ) : mistake.resource ? (
               <span>Linked {mistake.resource.kind.replaceAll("_", " ")}</span>
            ) : null}
            {mistake.topic_keys.length ? <span>Topics: {mistake.topic_keys.join(", ")}</span> : null}
            <span>{SOURCE_TEXT[mistake.source_kind]}</span>
         </p>
         <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
            <button type="button" aria-disabled={state === "saving"} onClick={() => void bringBack()} className="inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-semibold text-foreground transition-micro hover:bg-accent/60 aria-disabled:cursor-progress aria-disabled:opacity-60">
               {state === "saving" ? "Bringing back…" : "Bring back tomorrow"}
            </button>
            <button type="button" ref={editButtonRef} aria-disabled={state === "saving"} onClick={onEdit} className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60">
               Edit
            </button>
         </div>
         {state === "failed" ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">Didn&apos;t bring it back.</b> Nothing is lost.
               </span>
               <button type="button" onClick={() => void bringBack()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Try again
               </button>
            </div>
         ) : null}
         {state === "conflict" ? (
            <p role="alert" className="m-0 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <b className="text-[#83502a] dark:text-[#d9ad84]">Changed elsewhere.</b> The notebook has been read again; check it before bringing it back.
            </p>
         ) : null}
      </div>
   );
}

function scheduleEntryFor(mistake: PrepMistake): RevisionScheduleEntry {
   return {
      mistake_id: mistake.id,
      title: mistake.title,
      topic_keys: mistake.topic_keys,
      resource: mistake.resource,
      due_at: mistake.next_revision_due_at ?? mistake.updated_at,
      interval_days: REVISION_GAPS[mistake.revision_step] ?? 30,
      version: mistake.version,
   };
}

function topicLabel(mistake: PrepMistake): string {
   const first = mistake.topic_keys[0];
   if (!first) return "Put away";
   return TOPIC_PRESENTATIONS[first]?.label ?? first;
}

function MistakeStop({
   mistake,
   timezone,
   index,
   count,
   repository,
   expanded,
   onToggle,
   onChanged,
   onRevision,
   revisionReset,
}: {
   mistake: PrepMistake;
   timezone: string | null;
   index: number;
   count: number;
   repository: PreparationRepository;
   expanded: boolean;
   onToggle: () => void;
   onChanged: () => void;
   onRevision: (mistakeId: string, reason?: RevisionChangeReason, message?: string) => void;
   revisionReset: number;
}) {
   const [editing, setEditing] = useState(false);
   const editButtonRef = useRef<HTMLButtonElement>(null);
   const restoreFocus = useRef(false);
   const future = mistake.next_revision_due_at ? Date.parse(mistake.next_revision_due_at) > new Date().getTime() : false;

   useEffect(() => {
      if (!editing && restoreFocus.current) {
         restoreFocus.current = false;
         editButtonRef.current?.focus();
      }
   }, [editing]);

   function closeEdit(saved: boolean, refresh = false) {
      restoreFocus.current = true;
      setEditing(false);
      if (saved || refresh) onChanged();
   }

   return (
      <TrailStop
         index={index}
         count={count}
         topic={topicPresentation(mistake.topic_keys[0])}
         title={mistake.title}
         label={mistake.status === "active" ? (mistake.next_revision_due_at ? revisitWhen(mistake.next_revision_due_at, timezone) : "No revisit") : topicLabel(mistake)}
         expanded={expanded}
         dotted={mistake.status === "active" && future}
         onToggle={onToggle}
      >
         {mistake.status === "active" ? (
            <div hidden={editing}>
               <RevisionAnswers key={revisionReset} entry={scheduleEntryFor(mistake)} detail={mistake.detail} timezone={timezone} repository={repository} onCompleted={(reason, message) => onRevision(mistake.id, reason, message)} onEdit={() => setEditing(true)} editButtonRef={editButtonRef} />
            </div>
         ) : !editing ? (
            <ResolvedActions mistake={mistake} repository={repository} onChanged={(reason) => onRevision(mistake.id, reason)} onEdit={() => setEditing(true)} editButtonRef={editButtonRef} />
         ) : null}
         {editing ? <MistakeEditForm mistake={mistake} repository={repository} onCancel={(conflicted) => closeEdit(false, conflicted)} onDone={() => closeEdit(true)} /> : null}
      </TrailStop>
   );
}

function RecordMistake({ repository, onRefresh }: { repository: PreparationRepository; onRefresh: () => void }) {
   const [open, setOpen] = useState(false);
   const [title, setTitle] = useState("");
   const [detail, setDetail] = useState("");
   const [topics, setTopics] = useState("");
   const [bringBack, setBringBack] = useState(true);
   const [touched, setTouched] = useState(false);
   const [busy, setBusy] = useState(false);
   const busyRef = useRef(false);
   const [error, setError] = useState<string | null>(null);
   const [draftState, setDraftState] = useState<EditDraftState>("ready");
   const [draftContext, setDraftContext] = useState<CreateDraftContext>(MANUAL_CREATE_CONTEXT);
   const [draftNotice, setDraftNotice] = useState<string | null>(null);
   const [draftLinkRestored, setDraftLinkRestored] = useState(false);
   /* The fingerprint of the form content the server is known to hold, as a draft or as the saved mistake;
      the tab-close warning arms while the open form differs from it. */
   const [syncedFingerprint, setSyncedFingerprint] = useState(() => createDraftFingerprint({ title: "", detail: "", topics: "", bringBack: true }, MANUAL_CREATE_CONTEXT));
   const keyRef = useRef<string | null>(null);
   const pendingCreateRef = useRef<{ key: string; core: string; body: MistakeCreateInput } | null>(null);
   const triggerRef = useRef<HTMLButtonElement>(null);
   const titleInputRef = useRef<HTMLInputElement>(null);
   const wasOpenRef = useRef(false);
   const needsDraftLoadRef = useRef(true);
   const draftVersionRef = useRef(0);
   const draftFingerprintRef = useRef<string | null>(null);
   const draftSavingRef = useRef(false);
   const draftIdleRef = useRef<Promise<void>>(Promise.resolve());
   const draftReadyRef = useRef<Promise<void>>(Promise.resolve());
   const formRef = useRef<CreateValues>({ title: "", detail: "", topics: "", bringBack: true });
   const touchedRef = useRef(touched);
   const draftStateRef = useRef(draftState);
   const draftContextRef = useRef(draftContext);
   const writeDraftRef = useRef<(values: CreateValues, force?: boolean, context?: CreateDraftContext) => Promise<number | null>>(async () => null);

   useEffect(() => {
      if (open) {
         titleInputRef.current?.focus();
         wasOpenRef.current = true;
      } else if (wasOpenRef.current) {
         triggerRef.current?.focus();
         wasOpenRef.current = false;
      }
   }, [open]);

   useEffect(() => {
      formRef.current = { title, detail, topics, bringBack };
   }, [title, detail, topics, bringBack]);

   useEffect(() => {
      touchedRef.current = touched;
      draftStateRef.current = draftState;
      draftContextRef.current = draftContext;
   }, [touched, draftState, draftContext]);

   useEffect(() => {
      if (!open || !needsDraftLoadRef.current) return;
      needsDraftLoadRef.current = false;
      let live = true;
      let applied = false;
      const load = (async () => {
         let protectTypedWords = false;
         setDraftState("loading");
         try {
            const row = await repository.readDraft("mistake:new");
            if (!live) return;
            draftVersionRef.current = row.version;
            const payload = mistakeDraftPayload(row);
            if (payload?.base_version === null) {
               const current = formRef.current;
               const typedBeforeRestore = current.title !== "" || current.detail !== "" || current.topics !== "" || current.bringBack !== true;
               const hasComposerState = Boolean(payload.title || payload.detail || payload.topic_keys?.length || payload.status === "resolved");
               if (typedBeforeRestore) {
                  if (hasComposerState) {
                     protectTypedWords = true;
                     setDraftNotice("A saved draft was not restored over the words already typed here.");
                  }
               } else {
                  const restored = { title: payload.title ?? "", detail: payload.detail ?? "", topics: (payload.topic_keys ?? []).join(", "), bringBack: payload.status !== "resolved" };
                  const storedContext: CreateDraftContext = { resource: payload.resource ?? null, source_kind: payload.source_kind ?? "manual" };
                  const context = hasComposerState ? storedContext : MANUAL_CREATE_CONTEXT;
                  setDraftContext(context);
                  setDraftLinkRestored(!sameCreateContext(context, MANUAL_CREATE_CONTEXT));
                  setTitle(restored.title);
                  setDetail(restored.detail);
                  setTopics(restored.topics);
                  setBringBack(restored.bringBack);
                  draftFingerprintRef.current = createDraftFingerprint(restored, context);
                  setSyncedFingerprint(createDraftFingerprint(restored, context));
               }
            } else {
               setDraftNotice("A saved draft could not be read, so it was not restored.");
            }
            if (live) {
               setDraftState(protectTypedWords ? "conflict" : "ready");
               applied = true;
            }
         } catch (read) {
            if (!live) return;
            if (read instanceof PreparationReadError && read.status === 404) setDraftState("ready");
            else setDraftState("failed");
            applied = true;
         }
      })();
      draftReadyRef.current = load;
      return () => {
         live = false;
         if (!applied) needsDraftLoadRef.current = true;
      };
   }, [open, repository]);

   const writeDraft = useCallback(
      async (values: CreateValues, force = false, context: CreateDraftContext = draftContext): Promise<number | null> => {
         await draftReadyRef.current;
         if ((draftSavingRef.current && !force) || draftState === "unsupported") return null;
         if (force) await draftIdleRef.current;
         if (draftSavingRef.current) return null;
         draftSavingRef.current = true;
         draftFingerprintRef.current = createDraftFingerprint(values, context);
         let release = () => {};
         draftIdleRef.current = new Promise<void>((resolve) => {
            release = resolve;
         });
         setDraftState("saving");
         try {
            const input = { schema_version: "in.prep-mistake-draft/1" as const, payload: createDraftBody(values, context), version: draftVersionRef.current };
            let row;
            try {
               row = await repository.putDraft("mistake:new", input);
            } catch (write) {
               if (!(write instanceof PreparationReadError && write.status === 404 && draftVersionRef.current !== 0)) throw write;
               row = await repository.putDraft("mistake:new", { ...input, version: 0 });
            }
            draftVersionRef.current = row.version;
            setDraftState("ready");
            setSyncedFingerprint(createDraftFingerprint(values, context));
            return row.version;
         } catch (write) {
            if (write instanceof PreparationReadError && write.conflict) setDraftState("conflict");
            else if (write instanceof PreparationReadError && (write.status === 400 || write.code === "validation_error")) setDraftState("unsupported");
            else setDraftState("failed");
            // If the recovery write never reached the server, the last acknowledged draft is still exact;
            // letting the final mistake write carry it allows the server's same-transaction cleanup.
            return draftVersionRef.current || null;
         } finally {
            draftSavingRef.current = false;
            release();
         }
      },
      [repository, draftState, draftContext]
   );

   useEffect(() => {
      writeDraftRef.current = writeDraft;
   }, [writeDraft]);

   // Client navigation can happen inside the autosave debounce. Flush the current form on unmount, but never
   // race a final save or overwrite a protected/conflicted draft implicitly.
   useEffect(() => {
      return () => {
         if (busyRef.current) return;
         const lifecycle = draftStateRef.current;
         if (!touchedRef.current || lifecycle === "unsupported" || lifecycle === "conflict") return;
         const context = draftContextRef.current;
         if (draftFingerprintRef.current === createDraftFingerprint(formRef.current, context)) return;
         void writeDraftRef.current(formRef.current, true, context);
      };
   }, [repository]);

   const fingerprint = createDraftFingerprint({ title, detail, topics, bringBack }, draftContext);
   useUnloadWarning(open && (fingerprint !== syncedFingerprint || draftState === "saving"));
   useEffect(() => {
      if (!touched || draftState === "loading" || draftState === "unsupported" || draftState === "conflict" || draftFingerprintRef.current === fingerprint) return;
      const timer = window.setTimeout(() => void writeDraft(formRef.current), 700);
      return () => window.clearTimeout(timer);
   }, [touched, fingerprint, draftState, writeDraft]);

   async function resolveDraftConflict() {
      try {
         const latest = await repository.readDraft("mistake:new");
         draftVersionRef.current = latest.version;
      } catch {
         setDraftState("failed");
         return;
      }
      await writeDraft(formRef.current, true);
   }

   async function startFresh() {
      if (busyRef.current) return;
      const fresh: CreateValues = { title: "", detail: "", topics: "", bringBack: true };
      formRef.current = fresh;
      setTitle("");
      setDetail("");
      setTopics("");
      setBringBack(true);
      setTouched(false);
      setDraftContext(MANUAL_CREATE_CONTEXT);
      setDraftLinkRestored(false);
      setDraftNotice(null);
      setError(null);
      draftFingerprintRef.current = createDraftFingerprint(fresh, MANUAL_CREATE_CONTEXT);
      await writeDraft(fresh, true, MANUAL_CREATE_CONTEXT);
   }

   function openForm() {
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("mc");
      setError(null);
      setOpen(true);
   }

   async function save() {
      if (busyRef.current) return;
      const trimmedTitle = title.trim();
      if (!trimmedTitle) {
         setError("Give the mistake a short title.");
         return;
      }
      const topicKeys = topicKeysFromText(topics);
      const topicError = validateTopics(topicKeys);
      if (topicError) {
         setError(topicError);
         return;
      }
      if (!keyRef.current) keyRef.current = newPreparationWriteKey("mc");
      const key = keyRef.current;
      const core: Omit<MistakeCreateInput, "source_draft_version"> = { title: trimmedTitle, detail: detail.trim(), topic_keys: topicKeys, resource: draftContext.resource, source_kind: draftContext.source_kind, status: bringBack ? "active" : "resolved" };
      const coreFingerprint = JSON.stringify(core);
      busyRef.current = true;
      setBusy(true);
      setError(null);
      try {
         let body: MistakeCreateInput;
         const pending = pendingCreateRef.current;
         if (pending?.key === key && pending.core === coreFingerprint) {
            body = pending.body;
         } else {
            const draftVersion = draftState === "unsupported" || draftState === "conflict" ? null : await writeDraft(formRef.current, true);
            body = { ...core, ...(draftVersion ? { source_draft_version: draftVersion } : {}) };
            pendingCreateRef.current = { key, core: coreFingerprint, body };
         }
         await repository.createMistake(body, { idempotencyKey: key });
         keyRef.current = null;
         pendingCreateRef.current = null;
         needsDraftLoadRef.current = true;
         draftVersionRef.current = 0;
         draftFingerprintRef.current = null;
         setDraftState("ready");
         setDraftContext(MANUAL_CREATE_CONTEXT);
         setDraftLinkRestored(false);
         setDraftNotice(null);
         setTouched(false);
         setTitle("");
         setDetail("");
         setTopics("");
         setBringBack(true);
         setSyncedFingerprint(createDraftFingerprint({ title: "", detail: "", topics: "", bringBack: true }, MANUAL_CREATE_CONTEXT));
         setOpen(false);
         onRefresh();
      } catch (write) {
         if (write instanceof PreparationReadError && write.conflict) {
            onRefresh();
            keyRef.current = null;
            pendingCreateRef.current = null;
            setError(write.code === "idempotency_conflict" ? "The earlier mistake may already be saved. The page has been read again; check it before trying once more." : writeError(write, "mistake"));
         } else {
            setError(writeError(write, "mistake"));
         }
      } finally {
         busyRef.current = false;
         setBusy(false);
      }
   }

   if (!open) {
      return (
         <button type="button" ref={triggerRef} onClick={openForm} className="mt-5 inline-flex min-h-11 items-center rounded-full border border-border px-4 text-sm font-semibold text-foreground transition-micro hover:bg-accent/60">
            Record a mistake
         </button>
      );
   }

   return (
      <form
         className="mt-5 grid gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm"
         onSubmit={(event) => {
            event.preventDefault();
            void save();
         }}
         onKeyDown={(event) => {
            if (event.key === "Escape" && !busy) {
               event.stopPropagation();
               setOpen(false);
            }
         }}
      >
         <div>
            <h2 className="m-0 text-lg font-semibold text-foreground">Record a mistake</h2>
            <p className="m-0 mt-1 text-supporting text-muted-foreground">A mistake is a note to revisit, not a judgment of you.</p>
         </div>
         {draftLinkRestored ? (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-background px-3 py-2 text-sm">
               <span>
                  <b>Restored from an earlier note.</b> Saving keeps its original link unless you start fresh.
               </span>
               <button type="button" onClick={() => void startFresh()} className="min-h-11 font-semibold text-[var(--primary-text)] underline underline-offset-4">
                  Start fresh
               </button>
            </div>
         ) : null}
         <MistakeFields
            title={title}
            detail={detail}
            topics={topics}
            onTitle={(value) => {
               setTouched(true);
               setTitle(value);
            }}
            onDetail={(value) => {
               setTouched(true);
               setDetail(value);
            }}
            onTopics={(value) => {
               setTouched(true);
               setTopics(value);
            }}
            titleRef={titleInputRef}
            disabled={busy}
         />
         <div>
            <span className="block text-sm font-semibold text-foreground">Bring it back?</span>
            <div role="group" aria-label="Bring it back?" className="mt-2 grid grid-cols-2 gap-2.5">
               <button
                  type="button"
                  aria-pressed={bringBack}
                  disabled={busy}
                  onClick={() => {
                     setTouched(true);
                     setBringBack(true);
                  }}
                  className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary disabled:cursor-progress disabled:opacity-70 aria-pressed:border-primary aria-pressed:bg-primary/15"
               >
                  Tomorrow
                  <small className="text-supporting font-normal text-muted-foreground">First revisit</small>
               </button>
               <button
                  type="button"
                  aria-pressed={!bringBack}
                  disabled={busy}
                  onClick={() => {
                     setTouched(true);
                     setBringBack(false);
                  }}
                  className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary disabled:cursor-progress disabled:opacity-70 aria-pressed:border-primary aria-pressed:bg-primary/15"
               >
                  Just keep it
                  <small className="text-supporting font-normal text-muted-foreground">No revisit</small>
               </button>
            </div>
         </div>
         {error ? (
            <p role="alert" className="m-0 text-sm text-destructive">
               {error}
            </p>
         ) : null}
         {draftNotice ? (
            <p role="status" className="m-0 text-sm text-muted-foreground">
               {draftNotice}
            </p>
         ) : null}
         {draftState === "conflict" ? (
            <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
               <span>
                  <b className="text-[#83502a] dark:text-[#d9ad84]">The draft changed somewhere else.</b> Your words are still here.
               </span>
               <button type="button" onClick={() => void resolveDraftConflict()} className="min-h-11 font-bold text-[#83502a] underline underline-offset-4 dark:text-[#d9ad84]">
                  Save my words as the draft
               </button>
            </div>
         ) : null}
         <div className="flex flex-wrap gap-3">
            <button type="submit" aria-disabled={busy} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground aria-disabled:cursor-progress aria-disabled:opacity-70">
               {busy ? "Saving…" : "Save mistake"}
            </button>
            <button
               type="button"
               aria-disabled={busy}
               onClick={() => {
                  if (!busy) setOpen(false);
               }}
               className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline aria-disabled:opacity-60"
            >
               Cancel
            </button>
         </div>
      </form>
   );
}

function EmptyNotebook() {
   return (
      <div className="mt-8 rounded-2xl border border-border bg-card p-8 text-center shadow-sm">
         <NotebookPen size={52} strokeWidth={1.5} aria-hidden="true" className="mx-auto text-primary" />
         <h2 className="m-0 mt-4 text-xl font-semibold text-foreground">No mistakes noted</h2>
         <p className="mx-auto mt-2 mb-0 max-w-md text-body text-muted-foreground">After an attempt, note one thing to fix. It comes back here.</p>
         <Link href="/practice" prefetch={false} className="mt-5 inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground">
            Start practice
         </Link>
      </div>
   );
}

function NotebookLists({ repository, timezone, headingRef }: { repository: PreparationRepository; timezone: string | null; headingRef: RefObject<HTMLHeadingElement | null> }) {
   const [refresh, setRefresh] = useState(0);
   const [activeAttempt, retryActive] = useRetry();
   const [resolvedAttempt, retryResolved] = useRetry();
   const [open, setOpen] = useState<string | null>(null);
   const [notice, setNotice] = useState<string | null>(null);
   const [completionResets, setCompletionResets] = useState<Record<string, number>>({});
   const focusAfterRead = useRef(false);
   const onChanged = () => setRefresh((value) => value + 1);
   const active = usePreparationRead(repository, (repo) => readAllMistakes(repo, "active"), activeAttempt + refresh, true);
   const [resolved, showMoreResolved] = usePaginatedRead(repository, (repo, offset) => repo.listMistakes({ status: "resolved", limit: 25, offset }), resolvedAttempt + refresh);

   useEffect(() => {
      if (active.kind === "ready" && focusAfterRead.current) {
         focusAfterRead.current = false;
         headingRef.current?.focus();
      }
   }, [active, headingRef]);

   function revisionChanged(mistakeId: string, reason?: RevisionChangeReason, message?: string) {
      if (reason === "conflict") {
         setNotice(message ?? "Not saved — the mistake changed elsewhere. The notebook has been read again.");
      } else {
         setOpen(null);
         focusAfterRead.current = true;
         setNotice(message ?? null);
         setCompletionResets((current) => ({ ...current, [mistakeId]: (current[mistakeId] ?? 0) + 1 }));
      }
      onChanged();
   }

   const activeItems = active.kind === "ready" ? [...active.value].sort(compareMistakesForTrail) : [];
   const resolvedItems = resolved.kind === "ready" ? resolved.items : [];
   const empty = active.kind === "ready" && activeItems.length === 0 && resolved.kind === "ready" && resolved.total === 0;

   return (
      <>
         <RecordMistake repository={repository} onRefresh={onChanged} />
         {notice ? (
            <p role="status" className="m-0 mt-3 text-supporting font-semibold text-[var(--primary-text)]">
               {notice}
            </p>
         ) : null}
         {empty ? <EmptyNotebook /> : null}
         {active.kind === "loading" ? (
            <p role="status" className="mt-8 text-body text-muted-foreground">
               Reading…
            </p>
         ) : null}
         {active.kind === "failed" ? <SectionFailed label="Your active mistakes" onRetry={retryActive} /> : null}
         {active.kind === "unauthenticated" ? <SignInState path="/progress/mistakes" holds="Your mistake notebook is part of your preparation." /> : null}
         {!empty && activeItems.length > 0 ? (
            <ul className="mt-7 list-none p-0">
               {activeItems.map((mistake, index) => (
                  <MistakeStop
                     key={mistake.id}
                     mistake={mistake}
                     timezone={timezone}
                     index={index}
                     count={activeItems.length}
                     repository={repository}
                     expanded={open === mistake.id}
                     onToggle={() => setOpen(open === mistake.id ? null : mistake.id)}
                     onChanged={onChanged}
                     onRevision={revisionChanged}
                     revisionReset={completionResets[mistake.id] ?? 0}
                  />
               ))}
            </ul>
         ) : null}
         {resolved.kind === "failed" ? <SectionFailed label="Put-away mistakes" onRetry={retryResolved} /> : null}
         {resolvedItems.length > 0 ? (
            <section aria-labelledby="put-away-heading" className="mt-9">
               <h2 id="put-away-heading" className="m-0 pl-[74px] font-[family-name:Iowan_Old_Style,Palatino_Linotype,Palatino,Book_Antiqua,Georgia,serif] text-xl font-semibold sm:pl-[86px]">
                  Put away
               </h2>
               <ul className="mt-2 list-none p-0">
                  {resolvedItems.map((mistake, index) => (
                     <MistakeStop
                        key={mistake.id}
                        mistake={mistake}
                        timezone={timezone}
                        index={index}
                        count={resolvedItems.length}
                        repository={repository}
                        expanded={open === mistake.id}
                        onToggle={() => setOpen(open === mistake.id ? null : mistake.id)}
                        onChanged={onChanged}
                        onRevision={revisionChanged}
                        revisionReset={completionResets[mistake.id] ?? 0}
                     />
                  ))}
               </ul>
               <ListFooter shown={resolvedItems.length} total={resolved.kind === "ready" ? resolved.total : resolvedItems.length} more={resolved.kind === "ready" ? resolved.more : "idle"} onShowMore={showMoreResolved} />
            </section>
         ) : null}
      </>
   );
}

export function MistakeNotebook({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const signin = useSignin();
   const headingRef = useRef<HTMLHeadingElement>(null);
   const [profileAttempt] = useRetry();
   const profile = usePreparationRead(signin === "signed-in" ? (repository ?? null) : null, (repo) => repo.readProfile(), profileAttempt);
   const timezone = profile.kind === "ready" ? profile.value.timezone : null;

   if (!repository) return <PreparationUnavailable />;
   if (signin === "checking") {
      return (
         <Shell headingRef={headingRef}>
            <p role="status" className="text-sm text-muted-foreground">
               Checking your sign-in…
            </p>
         </Shell>
      );
   }
   if (signin !== "signed-in") {
      return (
         <Shell headingRef={headingRef}>
            <SignInState path="/progress/mistakes" holds="Your mistake notebook holds the mistakes you chose to record, with revisions spaced out over days." />
         </Shell>
      );
   }

   return (
      <Shell headingRef={headingRef}>
         <NotebookLists repository={repository} timezone={timezone} headingRef={headingRef} />
      </Shell>
   );
}

function Shell({ children, headingRef }: { children: React.ReactNode; headingRef: RefObject<HTMLHeadingElement | null> }) {
   return (
      <div data-reader data-reader-surface="desk">
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-3xl">
               <header className="mb-4 md:mb-6">
                  <h1 ref={headingRef} tabIndex={-1} className="m-0 rounded-sm text-title text-balance focus:outline-2 focus:outline-ring">
                     Mistakes
                  </h1>
                  <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">Mistakes you chose to record, with revisions spaced out over days. Revising is remembering, not a judgment.</p>
               </header>
               {children}
            </div>
         </PageContainer>
      </div>
   );
}
