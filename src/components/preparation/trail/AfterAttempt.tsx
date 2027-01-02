"use client";

import Link from "next/link";
import { Check, RotateCcw } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MistakeFields, SaveProblem, topicKeysFromText, validateTopics } from "@/components/preparation/MistakeNotebook";
import { preparationRepository } from "@/lib/preparation/client";
import { mistakeDraftPayload, newMistakeDraftPayload } from "@/lib/preparation/mistake-drafts";
import { newPreparationWriteKey, PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { MistakeCreateInput, MistakeDraftPayload, PreparationConfidence, PrepMistake, PrepResourceRef } from "@/lib/preparation/types";
import { useUnloadWarning } from "../useUnloadWarning";
import { ConfidenceScale } from "./ConfidenceScale";
import { topicPresentation } from "./presentation";
import { TrailStop } from "./Trail";

/**
 * The approved after-attempt reflection trail: one manual confidence annotation on the Problem and one
 * recoverable new-mistake composer. Nothing copies the attempt's stage text, diagram, hidden reference or AI output.
 */

type Boot = "loading" | "ready";
type ConfidenceWrite = { kind: "idle" } | { kind: "saving"; level: number } | { kind: "saved" } | { kind: "failed" } | { kind: "conflict" };
type DraftState = "ready" | "saving" | "conflict" | "unsupported" | "failed";
type SaveState = "idle" | "saving" | "failed" | "conflict";

type FormValues = { title: string; detail: string; topics: string; bringBack: boolean };
type DraftContext = { resource: PrepResourceRef | null; source_kind: NonNullable<MistakeDraftPayload["source_kind"]> };

function sameResourceTarget(resource: PrepResourceRef) {
   return { resourceKind: resource.kind, resourceId: resource.id, limit: 1 };
}

function draftFingerprint(values: FormValues, context: DraftContext): string {
   return JSON.stringify(draftBody(values, context));
}

function draftBody(values: FormValues, context: DraftContext): MistakeDraftPayload {
   return newMistakeDraftPayload({
      title: values.title,
      detail: values.detail,
      topic_keys: topicKeysFromText(values.topics),
      status: values.bringBack ? "active" : "resolved",
      resource: context.resource,
      source_kind: context.source_kind,
   });
}

function sameResource(left: PrepResourceRef | null, right: PrepResourceRef | null): boolean {
   return left?.kind === right?.kind && left?.id === right?.id && left?.schema_version === right?.schema_version;
}

function sameDraftContext(left: DraftContext, right: DraftContext): boolean {
   return left.source_kind === right.source_kind && sameResource(left.resource, right.resource);
}

export function AfterAttemptPreparation({ attemptId, contentId, repository: injected }: { attemptId: string; contentId: string; repository?: PreparationRepository | null }) {
   const repository = injected === undefined ? preparationRepository() : injected;
   const resource: PrepResourceRef = useMemo(() => ({ kind: "practice_attempt", id: attemptId, schema_version: "in.prep-resource/1" }), [attemptId]);
   const problemResource: PrepResourceRef = useMemo(() => ({ kind: "catalog_item", id: contentId, schema_version: "in.prep-resource/1" }), [contentId]);

   const defaultDraftContext: DraftContext = useMemo(() => ({ resource, source_kind: "practice_attempt" }), [resource]);
   const [draftContext, setDraftContext] = useState<DraftContext>(defaultDraftContext);

   const [boot, setBoot] = useState<Boot>("loading");
   const [confidenceRow, setConfidenceRow] = useState<PreparationConfidence | null>(null);
   const [confidenceSelected, setConfidenceSelected] = useState<number | null>(null);
   const [confidenceWrite, setConfidenceWrite] = useState<ConfidenceWrite>({ kind: "idle" });
   const [confidenceReadFailed, setConfidenceReadFailed] = useState(false);
   const confidenceRowRef = useRef<PreparationConfidence | null>(null);
   const selectedRef = useRef<number | null>(null);

   const [title, setTitle] = useState("");
   const [detail, setDetail] = useState("");
   const [topics, setTopics] = useState("");
   const [bringBack, setBringBack] = useState(true);
   /* The fingerprint of the form content the server is known to hold, as a draft or as the saved mistake;
      the tab-close warning arms while the form differs from it. */
   const emptyFingerprint = useMemo(() => draftFingerprint({ title: "", detail: "", topics: "", bringBack: true }, defaultDraftContext), [defaultDraftContext]);
   const [syncedFingerprint, setSyncedFingerprint] = useState(emptyFingerprint);
   const [touched, setTouched] = useState(false);
   const [draftState, setDraftState] = useState<DraftState>("ready");
   const [draftRestored, setDraftRestored] = useState(false);
   const [saveState, setSaveState] = useState<SaveState>("idle");
   const [formError, setFormError] = useState<string | null>(null);
   const [saved, setSaved] = useState<PrepMistake | null>(null);
   const [draftLoaded, setDraftLoaded] = useState(false);
   const formRef = useRef<FormValues>({ title: "", detail: "", topics: "", bringBack: true });
   const draftContextRef = useRef<DraftContext>(defaultDraftContext);
   const draftLifecycleRef = useRef<{ touched: boolean; draftState: DraftState; draftLoaded: boolean; saved: PrepMistake | null }>({ touched: false, draftState: "ready", draftLoaded: false, saved: null });
   const draftVersionRef = useRef(0);
   const draftFingerprintRef = useRef<string | null>(null);
   const draftSavingRef = useRef(false);
   const draftIdleRef = useRef<Promise<void>>(Promise.resolve());
   const draftReadyRef = useRef<Promise<void>>(Promise.resolve());
   const mistakeKeyRef = useRef<string | null>(null);
   const pendingMistakeCreateRef = useRef<{ key: string; core: string; body: MistakeCreateInput } | null>(null);
   const mistakeBusyRef = useRef(false);
   const confidenceKeyRef = useRef<{ level: number; key: string } | null>(null);

   useEffect(() => {
      formRef.current = { title, detail, topics, bringBack };
   }, [title, detail, topics, bringBack]);
   useEffect(() => {
      draftContextRef.current = draftContext;
   }, [draftContext]);
   useEffect(() => {
      draftLifecycleRef.current = { touched, draftState, draftLoaded, saved };
   }, [touched, draftState, draftLoaded, saved]);
   useEffect(() => {
      confidenceRowRef.current = confidenceRow;
   }, [confidenceRow]);
   useEffect(() => {
      selectedRef.current = confidenceSelected;
   }, [confidenceSelected]);

   const readConfidence = useCallback(async () => {
      if (!repository) return;
      try {
         const list = await repository.listConfidence(sameResourceTarget(problemResource));
         const row = list.items[0] ?? null;
         setConfidenceRow(row);
         setConfidenceSelected(row?.level ?? null);
         setConfidenceReadFailed(false);
      } catch {
         setConfidenceReadFailed(true);
      }
   }, [repository, problemResource]);

   const readDraft = useCallback(async () => {
      if (!repository) return;
      try {
         const draft = await repository.readDraft("mistake:new");
         const payload = mistakeDraftPayload(draft);
         draftVersionRef.current = draft.version;
         if (payload?.base_version === null) {
            const restored = { title: payload.title ?? "", detail: payload.detail ?? "", topics: (payload.topic_keys ?? []).join(", "), bringBack: payload.status !== "resolved" };
            const storedContext: DraftContext = { resource: payload.resource ?? null, source_kind: payload.source_kind ?? defaultDraftContext.source_kind };
            const hasComposerState = Boolean(payload.title || payload.detail || payload.topic_keys?.length || payload.status === "resolved");
            const context = hasComposerState ? storedContext : defaultDraftContext;
            setDraftRestored(hasComposerState || !sameDraftContext(context, defaultDraftContext));
            setDraftContext(context);
            setTitle(restored.title);
            setDetail(restored.detail);
            setTopics(restored.topics);
            setBringBack(restored.bringBack);
            draftFingerprintRef.current = draftFingerprint(restored, context);
            setSyncedFingerprint(draftFingerprint(restored, context));
         }
         setDraftState("ready");
      } catch (error) {
         if (error instanceof PreparationReadError && error.status === 404) {
            draftVersionRef.current = 0;
            setDraftState("ready");
         } else {
            // The composer still works when recovery cannot be read; a later save uses create-CAS and surfaces a conflict honestly.
            draftVersionRef.current = 0;
            setDraftState("failed");
         }
      } finally {
         setDraftLoaded(true);
      }
   }, [repository, defaultDraftContext]);

   useEffect(() => {
      let current = true;
      if (!repository) return;
      async function load() {
         const draftRead = readDraft();
         draftReadyRef.current = draftRead;
         await Promise.all([readConfidence(), draftRead]);
         if (current) setBoot("ready");
      }
      void load();
      return () => {
         current = false;
      };
   }, [repository, readConfidence, readDraft]);

   const writeDraft = useCallback(
      async (values: FormValues, force = false, context: DraftContext = draftContext): Promise<number | null> => {
         await draftReadyRef.current;
         if (!repository || (draftSavingRef.current && !force)) return null;
         if (force) await draftIdleRef.current;
         if (draftSavingRef.current) return null;
         draftSavingRef.current = true;
         draftFingerprintRef.current = draftFingerprint(values, context);
         let release = () => {};
         draftIdleRef.current = new Promise<void>((resolve) => {
            release = resolve;
         });
         setDraftState("saving");
         try {
            let row;
            try {
               row = await repository.putDraft("mistake:new", { schema_version: "in.prep-mistake-draft/1", payload: draftBody(values, context), version: draftVersionRef.current });
            } catch (error) {
               if (!(error instanceof PreparationReadError && error.status === 404 && draftVersionRef.current !== 0)) throw error;
               row = await repository.putDraft("mistake:new", { schema_version: "in.prep-mistake-draft/1", payload: draftBody(values, context), version: 0 });
            }
            draftVersionRef.current = row.version;
            setDraftState("ready");
            setSyncedFingerprint(draftFingerprint(values, context));
            return row.version;
         } catch (error) {
            if (error instanceof PreparationReadError && error.conflict) setDraftState("conflict");
            else if (error instanceof PreparationReadError && (error.status === 400 || error.code === "validation_error")) setDraftState("unsupported");
            else setDraftState("failed");
            // If the recovery write never reached the server, the last acknowledged draft is still exact;
            // letting the final mistake write carry it allows the server's same-transaction cleanup.
            return draftVersionRef.current || null;
         } finally {
            draftSavingRef.current = false;
            release();
         }
      },
      [repository, draftContext]
   );

   const writeDraftRef = useRef(writeDraft);
   useEffect(() => {
      writeDraftRef.current = writeDraft;
   }, [writeDraft]);

   // A client navigation can happen inside the autosave debounce. Flush that pending composer state when the
   // composer unmounts, but never race an in-flight final save: that save already performs its own forced flush.
   useEffect(() => {
      return () => {
         const lifecycle = draftLifecycleRef.current;
         if (!repository || mistakeBusyRef.current || !lifecycle.draftLoaded || lifecycle.saved || !lifecycle.touched || lifecycle.draftState === "unsupported" || lifecycle.draftState === "conflict") return;
         const context = draftContextRef.current;
         if (draftFingerprintRef.current === draftFingerprint(formRef.current, context)) return;
         void writeDraftRef.current(formRef.current, true, context);
      };
   }, [repository]);

   // The draft is best-effort recovery, never a gate on typing or on the final save. On a server still before
   // migration 051 its PUT is refused as unsupported; the typed form stays exactly as it is and Save mistake still runs.
   // Merely restoring an old draft is not a fresh edit: it must not churn the draft version before the learner types.
   const dirty = touched;
   const fingerprint = draftFingerprint({ title, detail, topics, bringBack }, draftContext);
   useUnloadWarning(fingerprint !== syncedFingerprint || draftState === "saving");
   useEffect(() => {
      if (!repository || !draftLoaded || saved || !dirty || draftState === "unsupported" || draftState === "conflict" || draftFingerprintRef.current === fingerprint) return;
      const timer = window.setTimeout(() => void writeDraft(formRef.current), 700);
      return () => window.clearTimeout(timer);
   }, [repository, draftLoaded, saved, dirty, fingerprint, title, detail, topics, bringBack, draftState, writeDraft]);

   async function writeConfidence(level: 1 | 2 | 3 | 4 | 5, row = confidenceRowRef.current): Promise<void> {
      if (!repository || confidenceWrite.kind === "saving") return;
      setConfidenceSelected(level);
      setConfidenceWrite({ kind: "saving", level });
      try {
         if (!row && confidenceKeyRef.current?.level !== level) confidenceKeyRef.current = { level, key: newPreparationWriteKey("cf") };
         const savedRow = row
            ? await repository.patchConfidence(row.id, { level, version: row.version })
            : await repository.createConfidence({ resource: problemResource, level }, { idempotencyKey: confidenceKeyRef.current?.key });
         confidenceKeyRef.current = null;
         confidenceRowRef.current = savedRow;
         setConfidenceRow(savedRow);
         setConfidenceWrite({ kind: "saved" });
      } catch (error) {
         if (!row && error instanceof PreparationReadError && error.code === "confidence_target_exists") {
            try {
               const list = await repository.listConfidence(sameResourceTarget(problemResource));
               const latest = list.items[0];
               if (latest) {
                  const savedRow = await repository.patchConfidence(latest.id, { level, version: latest.version });
                  confidenceKeyRef.current = null;
                  confidenceRowRef.current = savedRow;
                  setConfidenceRow(savedRow);
                  setConfidenceWrite({ kind: "saved" });
                  return;
               }
            } catch {
               // The normal conflict path below asks before another overwrite.
            }
         }
         setConfidenceWrite(error instanceof PreparationReadError && error.conflict ? { kind: "conflict" } : { kind: "failed" });
      }
   }

   async function loadLatestConfidenceAndSaveMine() {
      const level = selectedRef.current;
      if (!repository || !level) return;
      try {
         const list = await repository.listConfidence(sameResourceTarget(problemResource));
         await writeConfidence(level as 1 | 2 | 3 | 4 | 5, list.items[0] ?? null);
      } catch {
         setConfidenceWrite({ kind: "failed" });
      }
   }

   async function resolveDraftConflict() {
      if (!repository) return;
      try {
         const latest = await repository.readDraft("mistake:new");
         draftVersionRef.current = latest.version;
      } catch (error) {
         if (error instanceof PreparationReadError && error.status === 404) draftVersionRef.current = 0;
         else {
            setDraftState("failed");
            return;
         }
      }
      setDraftState("ready");
      await writeDraft(formRef.current, true);
   }

   async function startFresh() {
      if (!repository || saveState === "saving" || mistakeBusyRef.current) return;
      const fresh: FormValues = { title: "", detail: "", topics: "", bringBack: true };
      formRef.current = fresh;
      setTitle("");
      setDetail("");
      setTopics("");
      setBringBack(true);
      setTouched(false);
      setDraftContext(defaultDraftContext);
      setDraftRestored(false);
      setFormError(null);
      draftFingerprintRef.current = draftFingerprint(fresh, defaultDraftContext);
      await writeDraft(fresh, true, defaultDraftContext);
   }

   function validForm(): { values: FormValues; topicKeys: string[] } | null {
      const values = formRef.current;
      if (!values.title.trim()) {
         setFormError("Give the mistake a short title.");
         return null;
      }
      const topicKeys = topicKeysFromText(values.topics);
      const topicError = validateTopics(topicKeys);
      if (topicError) {
         setFormError(topicError);
         return null;
      }
      return { values, topicKeys };
    }

   async function saveMistake() {
      if (!repository || saveState === "saving" || saveState === "conflict" || mistakeBusyRef.current) return;
      const valid = validForm();
      if (!valid) return;
      mistakeBusyRef.current = true;
      setSaveState("saving");
      setFormError(null);
      if (!mistakeKeyRef.current) mistakeKeyRef.current = newPreparationWriteKey("mc");
      const key = mistakeKeyRef.current;
      const core: Omit<MistakeCreateInput, "source_draft_version"> = {
         title: valid.values.title.trim(),
         detail: valid.values.detail.trim(),
         topic_keys: valid.topicKeys,
         resource: draftContext.resource,
         source_kind: draftContext.source_kind,
         status: valid.values.bringBack ? "active" : "resolved",
      };
      const coreFingerprint = JSON.stringify(core);
      try {
         let body: MistakeCreateInput;
         const pending = pendingMistakeCreateRef.current;
         if (pending?.key === key && pending.core === coreFingerprint) {
            body = pending.body;
         } else {
            const draftVersion = draftState === "unsupported" || draftState === "conflict" ? null : await writeDraft(valid.values, true);
            body = { ...core, ...(draftVersion ? { source_draft_version: draftVersion } : {}) };
            pendingMistakeCreateRef.current = { key, core: coreFingerprint, body };
         }
         const mistake = await repository.createMistake(body, { idempotencyKey: key });
         mistakeKeyRef.current = null;
         pendingMistakeCreateRef.current = null;
         draftVersionRef.current = 0;
         setSyncedFingerprint(draftFingerprint(valid.values, draftContext));
         setSaved(mistake);
         setSaveState("idle");
      } catch (error) {
         if (error instanceof PreparationReadError && error.code === "idempotency_conflict") {
            mistakeKeyRef.current = null;
            pendingMistakeCreateRef.current = null;
            setSaveState("conflict");
         } else {
            setSaveState("failed");
         }
      } finally {
         mistakeBusyRef.current = false;
      }
   }

   function addAnother() {
      setSaved(null);
      setTitle("");
      setDetail("");
      setTopics("");
      setBringBack(true);
      setTouched(false);
      setDraftContext(defaultDraftContext);
      setDraftRestored(false);
      setSaveState("idle");
      setFormError(null);
      setSyncedFingerprint(draftFingerprint({ title: "", detail: "", topics: "", bringBack: true }, defaultDraftContext));
      draftVersionRef.current = 0;
      draftFingerprintRef.current = null;
      setDraftState("ready");
   }

   if (!repository) return <p className="m-0 text-body text-muted-foreground">Reflection is not available right now. Your attempt is still saved.</p>;
   if (boot === "loading" || !draftLoaded) {
      return (
         <p role="status" className="m-0 text-body text-muted-foreground">
            Reading your reflection…
         </p>
      );
   }

   const selected = confidenceSelected as 1 | 2 | 3 | 4 | 5 | null;
   const savedTopic = topicPresentation(saved?.topic_keys[0]);
   const composerTopic = topicPresentation(topicKeysFromText(topics)[0]);

   return (
      <div className="grid gap-5">
         <ul className="m-0 list-none p-0">
            <TrailStop index={0} count={3} topic={topicPresentation(null)} title="How sure did you feel?" label="Your own note, never a score" expanded iconOverride={confidenceSelected ? <Check size={25} strokeWidth={1.9} aria-hidden="true" /> : null}>
               {confidenceReadFailed ? (
                  <div role="alert" className="grid gap-2">
                     <p className="m-0 text-body text-muted-foreground">Your confidence could not be read. Nothing was changed.</p>
                     <button type="button" onClick={() => void readConfidence()} className="min-h-11 justify-self-start px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
                        Try again
                     </button>
                  </div>
               ) : (
                  <>
                     <ConfidenceScale label="How sure did you feel?" selected={selected} busyLevel={confidenceWrite.kind === "saving" ? confidenceWrite.level : null} disabled={confidenceWrite.kind === "saving"} onSelect={(level) => void writeConfidence(level)} />
                     <p className="m-0 mt-2 min-h-6 text-supporting text-muted-foreground">{confidenceWrite.kind === "saving" ? "Saving…" : confidenceWrite.kind === "saved" ? "Saved. Tap another to change it." : confidenceSelected ? "Tap another to change it." : null}</p>
                     {confidenceWrite.kind === "failed" || confidenceWrite.kind === "conflict" ? <SaveProblem kind={confidenceWrite.kind === "conflict" ? "conflict" : "fail"} onRetry={() => selected && void writeConfidence(selected)} onUseLatest={() => void loadLatestConfidenceAndSaveMine()} /> : null}
                  </>
               )}
            </TrailStop>
            {saved ? (
               <>
                  <TrailStop index={1} count={3} topic={savedTopic} title={saved.title} label="Saved" expanded={false} iconOverride={<Check size={25} strokeWidth={1.9} aria-hidden="true" />} />
                  <TrailStop index={2} count={3} topic={topicPresentation(null)} title={saved.status === "active" ? "Back tomorrow" : "Kept, no revisit"} label="The fixed revisit choice is saved" expanded={false} iconOverride={<RotateCcw size={25} strokeWidth={1.9} aria-hidden="true" />} />
               </>
            ) : (
               <>
                  <TrailStop index={1} count={3} topic={composerTopic} title="Note one thing to fix" label="Only your own words" expanded>
                     <div className="grid gap-4">
                        {draftRestored ? (
                           <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-border bg-card px-3 py-2 text-sm">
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
                           disabled={saveState === "saving"}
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
                        />
                        {draftState === "conflict" ? (
                           <div role="alert" className="rounded-xl border border-border bg-card px-3 py-2 text-sm">
                              <b>The draft changed somewhere else.</b> Your words are still here.
                              <button type="button" onClick={() => void resolveDraftConflict()} className="ml-2 min-h-11 font-semibold text-[var(--primary-text)] underline underline-offset-4">
                                 Save my words as the draft
                              </button>
                           </div>
                        ) : null}
                     </div>
                  </TrailStop>
                  <TrailStop index={2} count={3} topic={topicPresentation(null)} title="Bring it back?" label="Fixed revisits only" expanded iconOverride={<RotateCcw size={25} strokeWidth={1.9} aria-hidden="true" />}>
                     <div className="grid gap-4">
                        <div role="group" aria-label="Bring it back?" className="grid grid-cols-2 gap-2.5">
                           <button type="button" aria-pressed={bringBack} disabled={saveState === "saving"} onClick={() => {
                              setTouched(true);
                              setBringBack(true);
                           }} className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary disabled:cursor-progress disabled:opacity-70 aria-pressed:border-primary aria-pressed:bg-primary/15">
                              Tomorrow
                              <small className="text-supporting font-normal text-muted-foreground">First revisit</small>
                           </button>
                           <button type="button" aria-pressed={!bringBack} disabled={saveState === "saving"} onClick={() => {
                              setTouched(true);
                              setBringBack(false);
                           }} className="grid min-h-[62px] content-center justify-items-center rounded-xl border-[1.5px] border-input p-2 text-center font-semibold transition-micro hover:border-primary disabled:cursor-progress disabled:opacity-70 aria-pressed:border-primary aria-pressed:bg-primary/15">
                              Just keep it
                              <small className="text-supporting font-normal text-muted-foreground">No revisit</small>
                           </button>
                        </div>
                        {formError ? <p role="alert" className="m-0 text-sm text-destructive">{formError}</p> : null}
                        {saveState === "failed" ? <SaveProblem kind="fail" onRetry={() => void saveMistake()} /> : null}
                        {saveState === "conflict" ? (
                           <div role="alert" className="rounded-xl border-[1.5px] border-[#a0714a] bg-[#f0e2d0] px-3 py-2 text-[15px] dark:border-[#b08865] dark:bg-[#3a2b1f]">
                              <b className="text-[#83502a] dark:text-[#d9ad84]">The first save may already have finished.</b> Check All mistakes before saving this note again.{" "}
                              <Link href="/progress/mistakes" prefetch={false} className="font-semibold text-[var(--primary-text)] underline underline-offset-4">
                                 All mistakes
                              </Link>
                           </div>
                        ) : null}
                        <div className="flex flex-wrap gap-3">
                           <button type="button" disabled={saveState === "saving" || saveState === "conflict"} onClick={() => void saveMistake()} className="inline-flex min-h-11 items-center rounded-lg bg-primary px-5 text-[15px] font-semibold text-primary-foreground disabled:cursor-not-allowed disabled:opacity-70">
                              {saveState === "saving" ? "Saving…" : "Save mistake"}
                           </button>
                        </div>
                     </div>
                  </TrailStop>
               </>
            )}
         </ul>
         {saved ? (
            <div className="flex flex-wrap gap-4 pl-[74px] sm:pl-[86px]">
               <Link href="/progress/mistakes" prefetch={false} className="inline-flex min-h-11 items-center text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
                  All mistakes
               </Link>
               <button type="button" onClick={addAnother} className="inline-flex min-h-11 items-center px-1 text-supporting font-semibold text-[var(--primary-text)] underline-offset-4 hover:underline">
                  Add another
               </button>
            </div>
         ) : null}
      </div>
   );
}
