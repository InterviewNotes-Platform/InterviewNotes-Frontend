"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { SaveState } from "@/components/ui/save-status";
import { sessionToken, useStoryClient, type StoryApiProps } from "@/components/prepare/stories/useStoryClient";
import { learnerOf } from "@/components/track/learnerOf";
import { publishCompletion } from "@/components/track/completionEvents";
import { dataDeletionEpoch } from "@/lib/prep/dataDeleted";
import type { FieldIssue, ItemState, PrepResult } from "@/lib/prep/types";
import { itemStateAvailable } from "./itemStateAvailable";

export type ReaderField = "completed" | "bookmarked";
export type ReaderView = { kind: "hidden" | "loading" | "failed" } | { kind: "ready"; state: ItemState };
export type ReaderSave = { status: SaveState; message?: string };

/** How a note write ended. Only `ok` means the server holds the note; every other outcome leaves the reader's text alone. */
export type NoteWrite =
   | { status: "ok"; state: ItemState }
   | { status: "conflict" }
   | { status: "invalid"; fields: FieldIssue[] }
   | { status: "gone" }
   | { status: "signin" }
   | { status: "unknown" };

const COLUMN = { completed: "completed_at", bookmarked: "bookmarked_at" } as const;
const LABEL = { completed: "completion", bookmarked: "bookmark" } as const;

/**
 * Everything a Lesson or Problem reader does with the learner's item state: ask whether M2 is on, record the open, read
 * the item, change completion or bookmark, write the note. Item state lives in memory only. It stays hidden until M2 is
 * known to be on and the reader signed in, and it sends no item-state request before that.
 *
 * Every read and write goes as the learner whose state is held, or not at all: another tab may have signed in. After a
 * Delete all this instance sends and reports nothing more; the reader starts a new one.
 *
 * This is the one owner of the item's `version`. Every write (a toggle or a note) runs through one lane, one at a time,
 * and reads the version from `stateRef` when it starts, so no two writes ever go out with the same stale version.
 */
export function useReaderItem(contentId: string, api: StoryApiProps, recordOpen = true) {
   const client = useStoryClient(api);
   const [view, setView] = useState<ReaderView>({ kind: "hidden" });
   const [save, setSave] = useState<ReaderSave>({ status: "idle" });
   const [pending, setPending] = useState<ReadonlySet<ReaderField>>(new Set());
   const pendingRef = useRef(new Set<ReaderField>());
   // The first failure among toggles that overlap stays on screen until all of them have ended.
   const failed = useRef<ReaderSave | null>(null);
   const lane = useRef<Promise<unknown>>(Promise.resolve());
   const stateRef = useRef<ItemState | null>(null);
   // Set when a note write ended without the server's answer and the re-read failed too: the next write reads first.
   const stale = useRef(false);
   const visit = useRef<{ id: string; done: Promise<PrepResult<ItemState>> } | null>(null);
   const [attempt, setAttempt] = useState(0);

   const { getAccessToken = sessionToken } = api;
   const owner = useRef<string | null>(null);
   const [epoch] = useState(dataDeletionEpoch);
   /** The token to send, only while it is still the owner's and nothing has been deleted since. */
   const ownToken = useCallback(async () => {
      const token = await getAccessToken();
      return token && learnerOf(token) === owner.current && epoch === dataDeletionEpoch() ? token : null;
   }, [getAccessToken, epoch]);

   // `asked` comes with every server answer: the Track sidebar's mark follows what the reader shows, but only while
   // the learner who asked is still the one signed in, so a late answer never marks another learner's page.
   const show = useCallback(
      (next: ReaderView, asked?: string | null) => {
         stateRef.current = next.kind === "ready" ? next.state : null;
         setView(next);
         if (next.kind !== "ready" || !asked) return;
         const completed = next.state.completed_at !== null;
         void getAccessToken().then((token) => {
            if (learnerOf(token) === asked && epoch === dataDeletionEpoch()) publishCompletion(contentId, completed, asked);
         });
      },
      [contentId, getAccessToken, epoch]
   );
   const exclusive = useCallback(<T,>(run: () => Promise<T>): Promise<T> => {
      const next = lane.current.then(run);
      lane.current = next.catch(() => undefined);
      return next;
   }, []);

   useEffect(() => {
      if (!client || !api.apiUrl) return;
      let live = true;
      const apiUrl = api.apiUrl;
      (async () => {
         if (!(await itemStateAvailable(apiUrl, client)) || !live) return;
         show({ kind: "loading" });
         owner.current ??= learnerOf(await getAccessToken());
         const token = await ownToken();
         if (!live) return;
         if (!token) return show({ kind: "hidden" });
         // One visit per open, kept across a repeated effect. The read waits for it: a first visit creates the row.
         // The visit's own answer is the fresh row (§15.4), so it is the state: a separate read would only repeat
         // the same row one round trip later. A failed visit answers nothing, and the read runs as it did before.
         let issued = false;
         if (recordOpen && visit.current?.id !== contentId) {
            visit.current = { id: contentId, done: client.recordVisit(contentId, token) };
            issued = true;
         }
         const visited = recordOpen ? await visit.current!.done : null;
         // The visit's answer is the state only for the run that issued it. A re-run (a retry, a new client) happens
         // after who knows which writes, and the row from visit time could be stale: then the read runs as before.
         const result = issued && visited?.status === "ok" ? visited : await client.getItemState(contentId, token);
         if (!live) return;
         show(result.status === "ok" ? { kind: "ready", state: result.data } : result.status === "unavailable" ? { kind: "failed" } : { kind: "hidden" }, owner.current);
      })();
      return () => {
         live = false;
      };
   }, [client, api.apiUrl, contentId, attempt, show, ownToken, getAccessToken, recordOpen]);

   const retry = useCallback(() => {
      show({ kind: "loading" });
      setAttempt((count) => count + 1);
   }, [show]);

   /**
    * A press is the learner's wish for the state they saw ("on" or "off"), taken when they press. A press on one control
    * while the other's save runs is queued in the lane, not dropped (CO-1); a second press on a control already saving is ignored.
    * Resolves true only when this press's own write marked the item complete.
    */
   const toggle = useCallback(
      async (field: ReaderField): Promise<boolean> => {
         const seen = stateRef.current;
         if (!client || pendingRef.current.has(field) || !seen) return false;
         let completed = false;
         const wanted = seen[COLUMN[field]] === null;
         if (pendingRef.current.size === 0) failed.current = null;
         pendingRef.current.add(field);
         setPending(new Set(pendingRef.current));
         if (!failed.current) setSave({ status: "saving" });
         let outcome: ReaderSave = { status: "error", message: `Couldn't save the ${LABEL[field]}. Try again.` };
         try {
            outcome = await exclusive(async (): Promise<ReaderSave> => {
               const current = stateRef.current;
               if (!current) return { status: "idle" };
               if ((current[COLUMN[field]] !== null) === wanted) return { status: "saved" };
               const token = await ownToken();
               if (!token) {
                  show({ kind: "hidden" });
                  return { status: "idle" };
               }
               const result: PrepResult<ItemState> = await client.updateItemState(contentId, { version: current.version, [field]: wanted }, token);
               if (result.status === "ok") {
                  show({ kind: "ready", state: result.data }, owner.current);
                  completed = field === "completed" && wanted && result.data.completed_at !== null;
                  return { status: "saved" };
               }
               if (result.status === "notFound" || result.status === "unauthenticated") {
                  show({ kind: "hidden" });
                  return { status: "idle" };
               }
               // A conflict, or a write whose outcome is unknown, is answered by reading again: nothing is overwritten.
               const fresh = await client.getItemState(contentId, token);
               if (fresh.status === "ok") show({ kind: "ready", state: fresh.data }, owner.current);
               const applied = fresh.status === "ok" && (fresh.data[COLUMN[field]] !== null) === wanted;
               return result.status === "conflict" || !applied
                  ? { status: "error", message: result.status === "conflict" ? `This changed elsewhere. Showing the latest ${LABEL[field]}; try again if you still want to.` : `Couldn't save the ${LABEL[field]}. Try again.` }
                  : { status: "saved" };
            });
         } finally {
            pendingRef.current.delete(field);
            setPending(new Set(pendingRef.current));
            if (outcome.status === "error") failed.current ??= outcome;
            if (pendingRef.current.size === 0) setSave(failed.current ?? outcome);
            else if (failed.current) setSave(failed.current);
         }
         return completed;
      },
      [client, contentId, exclusive, show, ownToken]
   );

   /** The server's item now, adopted as the shared state. `before` runs in the same tick, ahead of any render of it. Null when it could not be read. */
   const readLatest = useCallback(
      async (before?: (latest: ItemState) => void): Promise<ItemState | null> => {
         const token = client && (await ownToken());
         if (!client || !token) return null;
         const fresh = await client.getItemState(contentId, token);
         if (fresh.status !== "ok") return null;
         before?.(fresh.data);
         show({ kind: "ready", state: fresh.data }, owner.current);
         return fresh.data;
      },
      [client, contentId, show, ownToken]
   );

   /**
    * Saves the note against the version held now, after any write already running. A failed or lost write is followed by a
    * re-read, so the next attempt, the reader's own retry included, starts from the server's version and never from an old one.
    * A 401 or 404 does not hide the item: the reader's text must stay on screen.
    */
   const writeNote = useCallback(
      (note: string | null): Promise<NoteWrite> =>
         exclusive(async (): Promise<NoteWrite> => {
            if (!client) return { status: "gone" };
            if (stale.current) {
               const latest = await readLatest();
               if (!latest) return { status: "unknown" };
               stale.current = false;
               if (latest.note === note) return { status: "ok", state: latest };
            }
            const current = stateRef.current;
            if (!current) return { status: "gone" };
            const token = await ownToken();
            if (!token) return { status: "signin" };
            const result = await client.updateItemState(contentId, { version: current.version, note }, token);
            switch (result.status) {
               case "ok":
                  show({ kind: "ready", state: result.data }, owner.current);
                  return { status: "ok", state: result.data };
               case "invalid":
                  return { status: "invalid", fields: result.fields };
               case "notFound":
                  return { status: "gone" };
               case "unauthenticated":
                  return { status: "signin" };
               default: {
                  // A 409 or an unknown outcome: read again before anything else is written.
                  const latest = await readLatest();
                  if (!latest) stale.current = true;
                  if (result.status === "unavailable" && latest?.note === note) return { status: "ok", state: latest };
                  return result.status === "conflict" ? { status: "conflict" } : { status: "unknown" };
               }
            }
         }),
      [client, contentId, exclusive, readLatest, show, ownToken]
   );

   return { view, save, pending, toggle, retry, writeNote, readLatest };
}
