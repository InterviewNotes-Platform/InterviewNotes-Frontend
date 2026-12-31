/**
 * The journal's save machinery. Everything on the page saves as it is typed — there is no save button,
 * matching the approved design ("saved as you type"). The contract rules that shape this hook:
 *
 * - a patch carries the current version; a 409 re-reads once and retries once, then tells the truth;
 * - unsubmitted words are backed up in a server draft (`interview-journal:{id}` / `conversation-plan:{id}`);
 *   the draft is never the save mechanism, only the crash net;
 * - a successful save carries the draft's version as `source_draft_version` so the server deletes the
 *   draft in the same transaction — the page deletes a draft after saving, never before;
 * - nothing is ever written to browser storage or the address bar (contract §11).
 */

import { useEffect, useRef, useState } from "react";
import { PreparationReadError } from "@/lib/preparation/real-client";
import type { PreparationRepository } from "@/lib/preparation/repository";
import type { PreparationDraftPutInput } from "@/lib/preparation/types";

export type SaveState = "settled" | "dirty" | "saving" | "saved" | "failed" | "conflict";

export type AutosaveConfig<Row extends { version: number }> = {
   repository: PreparationRepository;
   /** The server row being edited; replaced in place when a save lands so the version chain never forks. */
   row: Row;
   draftKey: string;
   schemaVersion: PreparationDraftPutInput["schema_version"];
   /** Build the patch body from the dirty field map. */
   patch: (dirty: Record<string, unknown>, version: number, sourceDraftVersion: number | undefined) => Record<string, unknown>;
   save: (row: Row, body: Record<string, unknown>) => Promise<Row>;
   reload: (row: Row) => Promise<Row>;
   /** Reported with the server row each time a save lands, so the parent list stays fresh. */
   onSaved?: (row: Row) => void;
};

export function useAutosave<Row extends { id: string; version: number }>(config: AutosaveConfig<Row>) {
   const { repository, row, draftKey, schemaVersion } = config;
   const [saveState, setSaveState] = useState<SaveState>("settled");
   const [current, setCurrent] = useState<Row>(row);
   const dirtyRef = useRef<Record<string, unknown>>({});
   const rowRef = useRef(row);
   const savingRef = useRef(false);
   const inFlightRef = useRef<Promise<boolean> | null>(null);
   const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
   const draftVersionRef = useRef<number>(0);
   const draftReadyRef = useRef<Promise<void>>(Promise.resolve());
   const [draftNotice, setDraftNotice] = useState<string | null>(null);
   const [restored, setRestored] = useState<Record<string, unknown> | null>(null);
   const [draftSettled, setDraftSettled] = useState(false);

   useEffect(() => {
      rowRef.current = current;
   }, [current]);

   const writeDraft = async (): Promise<number | undefined> => {
      await draftReadyRef.current;
      const fields = dirtyRef.current;
      if (Object.keys(fields).length === 0) return draftVersionRef.current || undefined;
      try {
         const input: PreparationDraftPutInput = {
            schema_version: schemaVersion,
            payload: { base_version: rowRef.current.version, fields },
            version: draftVersionRef.current,
         };
         let draft;
         try {
            draft = await repository.putDraft(draftKey, input);
         } catch (error) {
            if (!(error instanceof PreparationReadError && error.status === 404 && draftVersionRef.current !== 0)) throw error;
            draft = await repository.putDraft(draftKey, { ...input, version: 0 });
         }
         draftVersionRef.current = draft.version;
         return draft.version;
      } catch {
         return undefined;
      }
   };

   /* True only when the server then holds everything typed, as the row or as its crash-net draft's
      contents written through: the leave guard's settlement depends on the answer being honest. */
   const flush = async (): Promise<boolean> => {
      while (inFlightRef.current) await inFlightRef.current;
      const dirty = dirtyRef.current;
      if (Object.keys(dirty).length === 0) return true;
      /* No await between the wait loop and this assignment, so only one save ever runs. */
      let release!: (verdict: boolean) => void;
      inFlightRef.current = new Promise<boolean>((resolve) => {
         release = resolve;
      });
      savingRef.current = true;
      setSaveState("saving");
      const sending = { ...dirty };
      let outcome: boolean;
      try {
         const draftVersion = await writeDraft();
         const body = config.patch(sending, rowRef.current.version, draftVersion);
         let saved: Row;
         try {
            saved = await config.save(rowRef.current, body);
         } catch (error) {
            if (!(error instanceof PreparationReadError && error.conflict)) throw error;
            /* One re-read and one retry, honestly: the re-read wins for every field this session did not
               touch, the typed words win for the fields it did. */
            const fresh = await config.reload(rowRef.current);
            const retriedBody = config.patch(sending, fresh.version, draftVersion);
            saved = await config.save(fresh, retriedBody);
         }
         for (const key of Object.keys(sending)) {
            if (dirtyRef.current[key] === sending[key]) delete dirtyRef.current[key];
         }
         setRestored({});
         setCurrent(saved);
         config.onSaved?.(saved);
         const more = Object.keys(dirtyRef.current).length > 0;
         setSaveState(more ? "dirty" : "saved");
         if (more) {
            if (timerRef.current) clearTimeout(timerRef.current);
            timerRef.current = setTimeout(() => {
               void flush();
            }, 300);
         }
         outcome = true;
      } catch (error) {
         if (error instanceof PreparationReadError && error.conflict) setSaveState("conflict");
         else setSaveState("failed");
         outcome = false;
      } finally {
         savingRef.current = false;
      }
      inFlightRef.current = null;
      release(outcome);
      return outcome;
   };

   /* The leave guard's settlement: everything typed reaches the server before the page lets go, and the
      answer is false whenever it does not — the guard then asks rather than quietly dropping the words. */
   const settle = async (): Promise<boolean> => {
      if (timerRef.current) clearTimeout(timerRef.current);
      for (let attempt = 0; attempt < 20; attempt++) {
         if (inFlightRef.current) {
            await inFlightRef.current;
            continue;
         }
         if (Object.keys(dirtyRef.current).length === 0) return true;
         if (!(await flush())) return false;
      }
      return Object.keys(dirtyRef.current).length === 0;
   };

   /* On open, read the draft. A draft whose base version matches this row is restored into the dirty map;
      anything else is left alone — an older draft never overwrites a newer row. */
   useEffect(() => {
      let live = true;
      draftReadyRef.current = (async () => {
         try {
            const draft = await repository.readDraft(draftKey);
            if (!live) return;
            draftVersionRef.current = draft.version;
            const payload = draft.payload as { base_version?: number; fields?: Record<string, unknown> };
            if (payload && payload.base_version === row.version && payload.fields && Object.keys(payload.fields).length > 0) {
               setRestored({ ...payload.fields });
               dirtyRef.current = { ...payload.fields };
               setSaveState("dirty");
               /* Restored words are unsubmitted words: they save like anything typed, or the old text
                  silently waits for a keystroke that may never come. */
               if (timerRef.current) clearTimeout(timerRef.current);
               timerRef.current = setTimeout(() => {
                  void flush();
               }, 900);
            }
         } catch (error) {
            if (!live) return;
            if (!(error instanceof PreparationReadError && error.status === 404)) {
               setDraftNotice("A saved draft could not be read. Your words are still safe here.");
            }
         }
         if (live) setDraftSettled(true);
      })();
      return () => {
         live = false;
      };
      // Once per open row.
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [repository, draftKey]);

   const edit = (field: string, value: unknown) => {
      dirtyRef.current = { ...dirtyRef.current, [field]: value };
      setSaveState("dirty");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
         void flush();
      }, 900);
   };

   /* Leaving the page or switching items never strands typed words: flush whatever is dirty. The captured
      flush is the first render's, which is the correct one for this row: everything mutable it touches lives
      in a ref, and the row itself never changes for the life of this hook (the editor remounts per row). */
   useEffect(() => {
      return () => {
         if (timerRef.current) clearTimeout(timerRef.current);
         if (Object.keys(dirtyRef.current).length > 0) void flush();
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, []);

   /* Once the row is gone, nothing pending may write for it again: the delete paths cancel before the
      request, and hand the pending words back so a failed delete can restore them. */
   const cancel = (): Record<string, unknown> => {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
      const pending = dirtyRef.current;
      dirtyRef.current = {};
      if (Object.keys(pending).length > 0) setSaveState("settled");
      return pending;
   };

   /* A delete that failed puts the cancelled words back — never over anything typed since. */
   const restore = (fields: Record<string, unknown>) => {
      const keys = Object.keys(fields);
      if (keys.length === 0) return;
      const merged = { ...dirtyRef.current };
      for (const key of keys) {
         if (!(key in merged)) merged[key] = fields[key];
      }
      dirtyRef.current = merged;
      setSaveState("dirty");
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
         void flush();
      }, 300);
   };

   return {
      saveState,
      edit,
      retry: flush,
      cancel,
      restore,
      settle,
      /** True while the server lacks typed words or a write is in the air or unconfirmed. */
      hasPendingWork: saveState === "dirty" || saveState === "saving" || saveState === "failed" || saveState === "conflict",
      /** Fields restored from a draft; null until the draft read settles. Editors mount their inputs once `draftSettled`. */
      restored: restored ?? {},
      draftSettled,
      draftNotice,
      current,
   };
}
