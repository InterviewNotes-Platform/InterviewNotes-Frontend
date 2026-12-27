import { IDEMPOTENCY_KEY_PATTERN } from "./contract";
import type { Position } from "./types";

/**
 * Tab-local resumable AI state. `sessionStorage` survives a refresh or a dropped network in the same tab, but not browser
 * closure; after closure the server's transcript is the truth. Keys are per signed-in owner and attempt so one user never
 * inherits another user's draft or idempotency key.
 */

export type ResumeAction = "turn" | "nudge" | "check";

export interface StoredAiOperation {
   idempotency_key: string;
   position: Position;
   body?: { text: string };
   started_at: string;
   baseline_count?: number;
}

export interface AiResumeState {
   drafts: Partial<Record<Position, string>>;
   operations: Partial<Record<ResumeAction, StoredAiOperation>>;
}

const PREFIX = "practice-ai-resume:";

function storage(): Storage | null {
   if (typeof window === "undefined") return null;
   try {
      return window.sessionStorage;
   } catch {
      return null;
   }
}

function prefixFor(owner: string | null): string {
   return `${PREFIX}${owner ?? "unknown"}:`;
}

export function aiResumeKey(owner: string | null, attemptId: string): string {
   return `${prefixFor(owner)}${attemptId}`;
}

const isPosition = (value: unknown): value is Position =>
   value === "frame" ||
      value === "requirements" ||
      value === "design" ||
      value === "ml_reasoning" ||
      value === "evaluate_and_scale" ||
      value === "depth_and_trade_offs" ||
      value === "follow_ups" ||
      value === "object_model" ||
      value === "interfaces_and_contracts" ||
      value === "behavior_and_state" ||
      value === "verification";

function parseOperation(value: unknown): StoredAiOperation | null {
   if (typeof value !== "object" || value === null || Array.isArray(value)) return null;
   const record = value as Record<string, unknown>;
   if (
      typeof record.idempotency_key !== "string" ||
      !IDEMPOTENCY_KEY_PATTERN.test(record.idempotency_key) ||
      !isPosition(record.position) ||
      typeof record.started_at !== "string" ||
      !Number.isFinite(Date.parse(record.started_at))
   ) {
      return null;
   }
   const body = typeof record.body === "object" && record.body !== null && typeof (record.body as { text?: unknown }).text === "string" ? { text: (record.body as { text: string }).text } : undefined;
   const baselineCount = typeof record.baseline_count === "number" && Number.isInteger(record.baseline_count) && record.baseline_count >= 0 ? record.baseline_count : undefined;
   return { idempotency_key: record.idempotency_key, position: record.position, body, started_at: record.started_at, baseline_count: baselineCount };
}

export function readAiResume(owner: string | null, attemptId: string): AiResumeState {
   const empty = { drafts: {}, operations: {} };
   const store = storage();
   if (!store) return empty;
   try {
      const raw = store.getItem(aiResumeKey(owner, attemptId));
      if (!raw) return empty;
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const drafts: Partial<Record<Position, string>> = {};
      if (typeof parsed.drafts === "object" && parsed.drafts !== null && !Array.isArray(parsed.drafts)) {
         for (const [position, text] of Object.entries(parsed.drafts)) if (isPosition(position) && typeof text === "string") drafts[position] = text;
      }
      const operations: Partial<Record<ResumeAction, StoredAiOperation>> = {};
      if (typeof parsed.operations === "object" && parsed.operations !== null && !Array.isArray(parsed.operations)) {
         for (const [action, value] of Object.entries(parsed.operations)) {
            if ((action === "turn" || action === "nudge" || action === "check") && parseOperation(value)) operations[action] = parseOperation(value)!;
         }
      }
      return { drafts, operations };
   } catch {
      return empty;
   }
}

export function writeAiResume(owner: string | null, attemptId: string, state: AiResumeState): void {
   const store = storage();
   if (!store) return;
   const clean: AiResumeState = { drafts: {}, operations: {} };
   for (const [position, text] of Object.entries(state.drafts)) if (text) clean.drafts[position as Position] = text;
   clean.operations = state.operations;
   try {
      if (Object.keys(clean.drafts).length === 0 && Object.keys(clean.operations).length === 0) store.removeItem(aiResumeKey(owner, attemptId));
      else store.setItem(aiResumeKey(owner, attemptId), JSON.stringify({ version: 1, ...clean }));
   } catch {
      // Storage can be full or blocked; the server transcript remains authoritative.
   }
}

/** Clear every AI resume entry for one owner, or only one attempt when given. Sign-out and deletion use this. */
export function clearAiResume(owner: string | null, attemptId?: string): void {
   const store = storage();
   if (!store) return;
   try {
      if (attemptId) {
         store.removeItem(aiResumeKey(owner, attemptId));
         return;
      }
      const prefix = prefixFor(owner);
      for (const key of Object.keys(store)) if (key.startsWith(prefix)) store.removeItem(key);
   } catch {
      // Blocked storage must not crash sign-out or deletion; the server transcript remains authoritative.
   }
}
