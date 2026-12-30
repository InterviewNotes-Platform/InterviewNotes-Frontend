import { useCallback, useEffect, useRef, useState } from "react";
import type { PrepClient } from "@/lib/prep/client";
import type { StoryDraft } from "./storyDraft";

/**
 * Draft recovery for the story forms, per the story-form draft recovery contract amendment: the form's unsubmitted
 * text is a preparation draft (`story:new`, `story:{story_id}`) written ambiently after the answer editor's quiet
 * time, restored on open, consumed on a successful save, and never silently discarded. The draft write never blocks,
 * replaces or degrades the explicit Save, and its failure surfaces nothing of its own.
 */

/** Quiet time after the last keystroke before the draft write goes out — the answer editor's delay. */
export const DRAFT_AUTOSAVE_DELAY_MS = 1500;
/** Before each automatic retry of a failed draft write. */
export const DRAFT_RETRY_DELAY_MS = 5000;

export type Recovery =
   | { phase: "probing" }
   | { phase: "idle" }
   /** A draft was restored into the form; the discard action reverts to the saved record and deletes it. */
   | { phase: "restored"; busy: boolean }
   /** The story moved past the draft's base_version: the keep-mine / load-saved choice, nothing discarded. */
   | { phase: "moved"; busy: boolean }
   /** A draft CAS mismatch — another tab or device is writing the same draft. */
   | { phase: "conflict"; busy: boolean };

type Held = { payload: Record<string, unknown>; version: number };

interface Options {
   client: PrepClient | null;
   draftKey: string;
   /** What the form currently shows. */
   form: StoryDraft;
   /** The saved record as form content: `draftOf(saved)` for an existing story, `emptyDraft()` for a new one. */
   baseline: StoryDraft;
   /** The version of the story record the form sits on; null for `story:new`. Written as the payload's base_version. */
   baseVersion: number | null;
   replaceForm: (next: StoryDraft) => void;
}

const same = (a: StoryDraft, b: StoryDraft) =>
   a.title === b.title &&
   a.year === b.year &&
   a.framework === b.framework &&
   a.notes === b.notes &&
   a.tags.join("\n") === b.tags.join("\n") &&
   (["situation", "task", "action", "result"] as const).every((key) => a.fields[key] === b.fields[key]);

/** The draft payload is the composer state plus the version of the story record it was started from. */
function payloadOf(form: StoryDraft, baseVersion: number | null): Record<string, unknown> {
   return { base_version: baseVersion, title: form.title, year: form.year, framework: form.framework, notes: form.notes, fields: { ...form.fields }, tags: [...form.tags] };
}

function formOf(payload: Record<string, unknown>, fallback: StoryDraft): StoryDraft {
   const fields = typeof payload.fields === "object" && payload.fields !== null ? (payload.fields as Record<string, unknown>) : {};
   return {
      title: typeof payload.title === "string" ? payload.title : fallback.title,
      year: typeof payload.year === "string" ? payload.year : fallback.year,
      framework: typeof payload.framework === "string" ? payload.framework : fallback.framework,
      notes: typeof payload.notes === "string" ? payload.notes : fallback.notes,
      fields: {
         situation: typeof fields.situation === "string" ? fields.situation : "",
         task: typeof fields.task === "string" ? fields.task : "",
         action: typeof fields.action === "string" ? fields.action : "",
         result: typeof fields.result === "string" ? fields.result : "",
      },
      tags: Array.isArray(payload.tags) ? payload.tags.filter((tag): tag is string => typeof tag === "string") : [],
   };
}

export function useStoryDraftRecovery({ client, draftKey, form, baseline, baseVersion, replaceForm }: Options) {
   // A missing client (prep not configured) turns every draft operation into a no-op; the form is unchanged.
   const [recovery, setRecovery] = useState<Recovery>(() => (client ? { phase: "probing" } : { phase: "idle" }));
   const [writeRound, setWriteRound] = useState(0);
   const [sealed, setSealed] = useState(false);
   const formRef = useRef(form);
   const baselineRef = useRef(baseline);
   const baseVersionRef = useRef(baseVersion);
   const recoveryRef = useRef(recovery);
   /** The CAS token the next update must name; 0 while no draft is known to exist. */
   const versionRef = useRef(0);
   /** What the last confirmed (or restored) draft write held; a form equal to it has nothing to write. */
   const writtenRef = useRef<StoryDraft | null>(null);
   const heldRef = useRef<Held | null>(null);
   const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
   const flightRef = useRef<Promise<void> | null>(null);
   const probedRef = useRef(false);
   const deadRef = useRef(false);
   const transientRef = useRef(false);
   const sealedRef = useRef(false);

   useEffect(() => {
      formRef.current = form;
      baselineRef.current = baseline;
      baseVersionRef.current = baseVersion;
      recoveryRef.current = recovery;
   });

   const commit = useCallback((next: Recovery) => {
      recoveryRef.current = next;
      setRecovery(next);
   }, []);

   const blocked = (phase: Recovery["phase"]) => phase === "moved" || phase === "conflict" || phase === "probing";

   const write = useCallback(async () => {
      if (deadRef.current || sealedRef.current || !probedRef.current || blocked(recoveryRef.current.phase)) return;
      const current = formRef.current;
      if (same(current, baselineRef.current)) return;
      if (writtenRef.current !== null && same(current, writtenRef.current)) return;
      if (flightRef.current) return;
      if (!client) return;
      const run = (async () => {
         let retriedCreate = false;
         for (;;) {
            const result = await client.putDraft(draftKey, {
               schema_version: "in.prep-draft/1",
               payload: payloadOf(current, baseVersionRef.current),
               client_updated_at: new Date().toISOString(),
               version: versionRef.current,
            });
            if (deadRef.current) return;
            if (result.status === "ok") {
               versionRef.current = result.data.version;
               writtenRef.current = current;
               transientRef.current = false;
               return;
            }
            if (result.status === "notFound" && versionRef.current !== 0 && !retriedCreate) {
               // The row is gone — consumed with a save whose outcome never reached the editor, or expired:
               // fall back to creating it once. A second notFound is the missing route and stays permanent.
               retriedCreate = true;
               versionRef.current = 0;
               continue;
            }
            if (result.status === "conflict") {
               commit({ phase: "conflict", busy: false });
               return;
            }
            if (result.status === "unauthenticated" || result.status === "notFound" || result.status === "invalid") {
               // A signed-out session, a missing route or a refused payload is permanent: no retry noise, the
               // next keystroke writes again.
               return;
            }
            // Ambient failure: the explicit Save is untouched and the write loop retries after a pause.
            transientRef.current = true;
            return;
         }
      })();
      flightRef.current = run.finally(() => {
         flightRef.current = null;
         // Every settled write re-fires the loop: keystrokes that landed during the flight are picked up, and a
         // transient failure is retried from there. No timer is scheduled inside the write itself.
         setWriteRound((round) => round + 1);
      });
      await flightRef.current;
   }, [client, commit, draftKey]);

   /** Clean form: nothing to recover. A known draft is deleted at its exact version; a mismatch leaves it for its owner. */
   const cleanSweep = useCallback(async () => {
      if (deadRef.current || versionRef.current === 0) return;
      const version = versionRef.current;
      if (!client) return;
      const result = await client.deleteDraft(draftKey, version);
      if (deadRef.current) return;
      if (result.status === "ok") {
         versionRef.current = 0;
         writtenRef.current = null;
      }
   }, [client, draftKey]);

   // The one loop: dirty content debounced out, clean content sweeping the draft away.
   useEffect(() => {
      if (sealed || !probedRef.current || blocked(recovery.phase)) return;
      clearTimeout(timerRef.current);
      if (same(form, baseline)) {
         if (writtenRef.current !== null || versionRef.current !== 0) void cleanSweep();
         return;
      }
      if (writtenRef.current !== null && same(form, writtenRef.current)) return;
      timerRef.current = setTimeout(
         () => {
            timerRef.current = undefined;
            void write();
         },
         transientRef.current ? DRAFT_RETRY_DELAY_MS : DRAFT_AUTOSAVE_DELAY_MS,
      );
      return () => clearTimeout(timerRef.current);
      // writeRound re-fires the loop as each write settles: keystrokes during the flight and retries.
   }, [form, baseline, recovery.phase, write, cleanSweep, writeRound, sealed]);

   // The open-time probe: restore, offer the moved-on choice, or start clean.
   useEffect(() => {
      let current = true;
      if (!client) {
         probedRef.current = true;
         return;
      }
      client.getDraft(draftKey).then((result) => {
         if (!current || deadRef.current) return;
         probedRef.current = true;
         if (result.status !== "ok") {
            // No draft (or an unreadable one the next write replaces): the form starts clean of recovery.
            commit({ phase: "idle" });
            return;
         }
         const row = result.data;
         const base = typeof row.payload.base_version === "number" ? row.payload.base_version : null;
         const matchesRecord = draftKey === "story:new" || base === baseVersionRef.current;
         versionRef.current = row.version;
         if (matchesRecord && same(formRef.current, baselineRef.current)) {
            const restored = formOf(row.payload, baselineRef.current);
            writtenRef.current = restored;
            formRef.current = restored;
            replaceForm(restored);
            commit({ phase: "restored", busy: false });
         } else if (matchesRecord) {
            // The learner typed while the probe was in flight: their keystrokes are never overwritten, so the
            // restored text waits as the same keep-mine / load-saved choice instead.
            heldRef.current = { payload: row.payload, version: row.version };
            commit({ phase: "moved", busy: false });
         } else {
            heldRef.current = { payload: row.payload, version: row.version };
            commit({ phase: "moved", busy: false });
         }
      });
      return () => {
         current = false;
      };
      // The probe runs once per key; the form it feeds is mounted per story.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [client, draftKey]);

   useEffect(
      () => () => {
         deadRef.current = true;
         clearTimeout(timerRef.current);
      },
      []
   );

   /** The restore notice's discard: the form goes back to the saved record and the draft is deleted. */
   const discard = useCallback(() => {
      if (recoveryRef.current.phase !== "restored" || recoveryRef.current.busy) return;
      commit({ phase: "restored", busy: true });
      writtenRef.current = null;
      replaceForm(baselineRef.current);
      void cleanSweep().finally(() => {
         if (!deadRef.current) commit({ phase: "idle" });
      });
   }, [cleanSweep, commit, replaceForm]);

   /** Moved-on choice, keep mine: the held draft text is restored onto the current record; writes resume from it. */
   const keepMine = useCallback(() => {
      const held = heldRef.current;
      if (recoveryRef.current.phase !== "moved" || recoveryRef.current.busy || !held) return;
      const restored = formOf(held.payload, baselineRef.current);
      writtenRef.current = null;
      heldRef.current = null;
      replaceForm(restored);
      commit({ phase: "idle" });
   }, [commit, replaceForm]);

   /** Moved-on choice, load the saved record: the held draft text is dropped and the draft deleted — the one removal path. */
   const loadSaved = useCallback(() => {
      if (recoveryRef.current.phase !== "moved" || recoveryRef.current.busy) return;
      commit({ phase: "moved", busy: true });
      heldRef.current = null;
      void cleanSweep().finally(() => {
         if (!deadRef.current) commit({ phase: "idle" });
      });
   }, [cleanSweep, commit]);

   /** Two-tab conflict, keep mine: this form's text overwrites the draft at the version the server now holds. */
   const keepWriting = useCallback(() => {
      if (recoveryRef.current.phase !== "conflict" || recoveryRef.current.busy) return;
      commit({ phase: "conflict", busy: true });
      void (async () => {
         if (!client) return;
         const latest = await client.getDraft(draftKey);
         if (deadRef.current) return;
         if (latest.status === "ok") versionRef.current = latest.data.version;
         writtenRef.current = null;
         commit({ phase: "idle" });
         await write();
      })();
   }, [client, commit, draftKey, write]);

   /** Two-tab conflict, load the server's draft: the other tab's text replaces this form, as the answer editor's load does. */
   const loadServerDraft = useCallback(() => {
      if (recoveryRef.current.phase !== "conflict" || recoveryRef.current.busy) return;
      commit({ phase: "conflict", busy: true });
      void (async () => {
         if (!client) return;
         const latest = await client.getDraft(draftKey);
         if (deadRef.current) return;
         if (latest.status === "ok") {
            versionRef.current = latest.data.version;
            const adopted = formOf(latest.data.payload, baselineRef.current);
            writtenRef.current = adopted;
            replaceForm(adopted);
         }
         commit({ phase: "idle" });
      })();
   }, [client, commit, draftKey, replaceForm]);

   /**
    * The save's opening move: the debounce is cancelled, the write in flight settles, further writes are held
    * until the save's outcome is reported back, and the exact CAS token the save body carries is read only then —
    * so no draft write can land after it and leave the consumed version stale. Null when no draft is known.
    */
   const sealDraft = useCallback(async (): Promise<number | null> => {
      sealedRef.current = true;
      setSealed(true);
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
      if (flightRef.current) await flightRef.current.catch(() => undefined);
      // While the moved-on or two-tab choice is undecided the draft is not the writer of this text: the save
      // must not consume a draft the learner has not chosen about. The held version stays, so resolving the
      // choice afterwards still writes forward at it.
      if (recoveryRef.current.phase === "moved" || recoveryRef.current.phase === "conflict") return null;
      return versionRef.current === 0 ? null : versionRef.current;
   }, []);

   /**
    * The save succeeded carrying that token: the server consumed the draft, so the editor starts its draft
    * state over. The writer stays sealed — a form whose save navigates away must never write the just-saved
    * text back while the route changes — and a form that stays mounted releases the seal itself afterwards.
    */
   const draftConsumed = useCallback(() => {
      // While the moved-on or two-tab choice is undecided the save carried no token, so nothing was consumed:
      // the held version and content stay exactly as they are, and the choice afterwards still resolves
      // against them — load-saved deletes the draft at its real version, keep-mine writes forward at it.
      if (recoveryRef.current.phase !== "moved" && recoveryRef.current.phase !== "conflict") {
         versionRef.current = 0;
         writtenRef.current = null;
      }
      transientRef.current = false;
      if (recoveryRef.current.phase === "restored") commit({ phase: "idle" });
   }, [commit]);

   /** The save did not happen (refused, failed or of unknown outcome): the draft is whatever it was and writes resume. */
   const releaseDraft = useCallback(() => {
      sealedRef.current = false;
      setSealed(false);
   }, []);

   return {
      recovery,
      discard,
      keepMine,
      loadSaved,
      keepWriting,
      loadServerDraft,
      sealDraft,
      draftConsumed,
      releaseDraft,
   };
}
