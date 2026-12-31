/**
 * Undo and redo over the graph model (graph-editor-contract §8): whole drafts, never DOM or React Flow state, at most 100 steps,
 * in memory only. One learner action is one step; a run of typing in one field, or of arrow nudges of one component, is one step.
 * After an autosave, undo still just restores the earlier draft: the next save carries the tombstoned IDs back (a restoration).
 */

import type { DiagramDraft } from "./model";

export const HISTORY_LIMIT = 100;

type HistoryEntry = { draft: DiagramDraft; textOperation: boolean };

export class GraphHistory {
   private past: HistoryEntry[] = [];
   private future: HistoryEntry[] = [];
   private lastKey = "";

   get canUndo(): boolean {
      return this.past.length > 0;
   }

   get canRedo(): boolean {
      return this.future.length > 0;
   }

   /** Records `before` as an undo step, unless `key` continues the previous step (same field, same nudge run). */
   record(before: DiagramDraft, key = ""): void {
      if (key !== "" && key === this.lastKey) return;
      this.past.push({ draft: before, textOperation: key.startsWith("text:") });
      if (this.past.length > HISTORY_LIMIT) this.past.shift();
      this.future = [];
      this.lastKey = key;
   }

   private move(current: DiagramDraft, from: HistoryEntry[], to: HistoryEntry[]): { draft: DiagramDraft; textOperation: boolean } | null {
      const entry = from.pop();
      if (!entry) return null;
      to.push({ draft: current, textOperation: entry.textOperation });
      this.lastKey = "";
      return entry;
   }

   undo(current: DiagramDraft): DiagramDraft | null {
      return this.move(current, this.past, this.future)?.draft ?? null;
   }

   redo(current: DiagramDraft): DiagramDraft | null {
      return this.move(current, this.future, this.past)?.draft ?? null;
   }

   /** The same movement with whether the step was a text operation; scoped presentation undo uses this without
       changing the canonical graph history semantics. */
   undoDetailed(current: DiagramDraft): { draft: DiagramDraft; textOperation: boolean } | null {
      return this.move(current, this.past, this.future);
   }

   redoDetailed(current: DiagramDraft): { draft: DiagramDraft; textOperation: boolean } | null {
      return this.move(current, this.future, this.past);
   }

   /** Ends a typing or nudge run, so the next edit of the same field is its own step. */
   seal(): void {
      this.lastKey = "";
   }

   clear(): void {
      this.past = [];
      this.future = [];
      this.lastKey = "";
   }
}
