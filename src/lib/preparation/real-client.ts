/**
 * The real preparation client: the seam's production answer, reading `/me/prep/preparation/*` with the
 * signed-in learner's Supabase token. The shapes are trusted only as far as the guards in `guards.ts` —
 * the contract enforced once, shared with the fixture tests — so a malformed answer fails the read
 * honestly and the screens show their unavailable state rather than invented numbers.
 */

import {
   isMockRoundDrawingContinueResult,
   isMockRoundDrawingRead,
   isConversationPlan,
   isConversationPlanList,
   isFlashcardDeck,
   isFlashcardDueRead,
   isExternalProblemList,
   isGoalProgress,
   isInterviewJournalEntry,
   isInterviewJournalEntryList,
   isMistakeList,
   isMixedMock,
   isMockInterviewContent,
   isMockInterviewList,
   isMockLookbackLine,
   isMockLookbackLineList,
   isMockSession,
   isMockSessionList,
   isNextProblems,
   isPreparationConfidence,
   isPreparationConfidenceList,
   isPreparationDraft,
   isPreparationPlan,
   isPreparationProfile,
   isPrepMistake,
   isPrepProgress,
   isPreparationResourceView,
   isRecentResourceList,
   isRevisionCompletion,
   isRevisionScheduleList,
   isSkillEvidenceRead,
} from "./guards";
import type { PreparationRepository } from "./repository";

export interface PreparationClientConfig {
   /** The API origin as the browser reaches it. */
   baseUrl: string;
   /** The signed-in user's Supabase access token, or null. Called per request, never stored. */
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
}

/** One read failed: the response was not JSON, not the contract shape, not ok, or the request itself failed. */
export class PreparationReadError extends Error {
   /** True only when the read never had a chance because there is no signed-in session — no token, or the
       server answered 401. The screens show their sign-in state for this and their unavailable state for
       every other failure, because trying again cannot help a reader who is not signed in. */
   readonly unauthenticated: boolean;
   /** True only for a 409: the version the write carried is stale, so a re-read and one retry can save it. */
   readonly conflict: boolean;
   /** The contract error code when the server answered with one; absent for network and malformed failures. */
   readonly code: string | null;
   /** The HTTP status when the server answered; absent for network, abort and malformed-body failures. */
   readonly status: number | null;
   constructor(message: string, options?: { unauthenticated?: boolean; conflict?: boolean; code?: string | null; status?: number | null }) {
      super(message);
      this.unauthenticated = options?.unauthenticated === true;
      this.conflict = options?.conflict === true;
      this.code = options?.code ?? null;
      this.status = options?.status ?? null;
   }
}

export function createPreparationClient(config: PreparationClientConfig): PreparationRepository {
   const fetcher = config.fetch ?? fetch;
   const timeoutMs = config.timeoutMs ?? 30_000;
   const base = config.baseUrl.replace(/\/+$/, "");

   async function read<T>(path: string, validate: (body: unknown) => body is T, query?: Record<string, string | number | undefined>): Promise<T> {
      const token = await config.getAccessToken();
      if (!token) throw new PreparationReadError("not signed in", { unauthenticated: true });
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query ?? {})) {
         if (value !== undefined) params.set(key, String(value));
      }
      const url = `${base}${path.startsWith("/me/") ? "" : "/me/prep/preparation"}${path}${params.size ? `?${params.toString()}` : ""}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
         const response = await fetcher(url, {
            headers: { authorization: `Bearer ${token}`, accept: "application/json" },
            signal: controller.signal,
         });
         if (!response.ok) {
            let code: string | null = null;
            try {
               const failure: unknown = await response.clone().json();
               if (failure && typeof failure === "object" && "code" in failure && typeof failure.code === "string") code = failure.code;
            } catch {
               code = null;
            }
            throw new PreparationReadError(`read failed: ${response.status}`, { unauthenticated: response.status === 401, status: response.status, code });
         }
         const body: unknown = await response.json();
         if (!validate(body)) throw new PreparationReadError("malformed answer");
         return body;
      } catch (error) {
         if (error instanceof PreparationReadError) throw error;
         throw new PreparationReadError(error instanceof Error ? error.message : "read failed");
      } finally {
         clearTimeout(timer);
      }
   }

   async function write<T>(method: "POST" | "PATCH" | "PUT", path: string, body: unknown, validate: (body: unknown) => body is T, idempotencyKey?: string): Promise<T> {
      const token = await config.getAccessToken();
      if (!token) throw new PreparationReadError("not signed in", { unauthenticated: true });
      const url = `${base}${path.startsWith("/me/") ? "" : "/me/prep/preparation"}${path}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
         const headers: Record<string, string> = {
            authorization: `Bearer ${token}`,
            accept: "application/json",
            "content-type": "application/json",
         };
         if (idempotencyKey) headers["idempotency-key"] = idempotencyKey;
         const response = await fetcher(url, { method, headers, body: JSON.stringify(body), signal: controller.signal });
         if (!response.ok) {
            let code: string | null = null;
            try {
               const failure: unknown = await response.json();
               if (failure && typeof failure === "object" && "code" in failure && typeof failure.code === "string") code = failure.code;
            } catch {
               // A non-JSON failure remains only its status.
            }
            throw new PreparationReadError(`write failed: ${response.status}`, { unauthenticated: response.status === 401, conflict: response.status === 409, code, status: response.status });
         }
         const parsed: unknown = await response.json();
         if (!validate(parsed)) throw new PreparationReadError("malformed answer");
         return parsed;
      } catch (error) {
         if (error instanceof PreparationReadError) throw error;
         throw new PreparationReadError(error instanceof Error ? error.message : "write failed");
      } finally {
         clearTimeout(timer);
      }
   }

   async function remove(path: string, query?: Record<string, string | number | undefined>): Promise<void> {
      const token = await config.getAccessToken();
      if (!token) throw new PreparationReadError("not signed in", { unauthenticated: true });
      const params = new URLSearchParams();
      for (const [key, value] of Object.entries(query ?? {})) {
         if (value !== undefined) params.set(key, String(value));
      }
      const url = `${base}${path.startsWith("/me/") ? "" : "/me/prep/preparation"}${path}${params.size ? `?${params.toString()}` : ""}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
         const response = await fetcher(url, { method: "DELETE", headers: { authorization: `Bearer ${token}`, accept: "application/json" }, signal: controller.signal });
         if (!response.ok) {
            let code: string | null = null;
            try {
               const failure: unknown = await response.json();
               if (failure && typeof failure === "object" && "code" in failure && typeof failure.code === "string") code = failure.code;
            } catch {
               // A non-JSON failure remains only its status.
            }
            throw new PreparationReadError(`delete failed: ${response.status}`, { unauthenticated: response.status === 401, conflict: response.status === 409, code, status: response.status });
         }
      } catch (error) {
         if (error instanceof PreparationReadError) throw error;
         throw new PreparationReadError(error instanceof Error ? error.message : "delete failed");
      } finally {
         clearTimeout(timer);
      }
   }

   return {
      readProfile: () => read("/profile", isPreparationProfile),
      updateProfile: (patch) => write("PATCH", "/profile", patch, isPreparationProfile),
      readGoalProgress: (date) => read("/progress/goals", isGoalProgress, { date }),
      readProgress: (date) => read("/progress", isPrepProgress, { date }),
      readSkillEvidence: () => read("/progress/skill-evidence", isSkillEvidenceRead),
      readNextProblems: (options) =>
         read("/recommendations/next-problems", isNextProblems, { limit: options?.limit, category: options?.category, date: options?.date }),
      readPlan: (options) => read("/plan", isPreparationPlan, { start_date: options?.startDate, days: options?.days }),
      readRecentResources: () => read("/recent-resources", isRecentResourceList),
      recordResourceView: (input, options) => write("POST", "/resource-views", input, isPreparationResourceView, options?.idempotencyKey ?? newPreparationWriteKey("rv")),
      listMistakes: (options) => read("/mistakes", isMistakeList, { status: options?.status, limit: options?.limit, offset: options?.offset }),
      readMistake: (mistakeId) => read(`/mistakes/${encodeURIComponent(mistakeId)}`, isPrepMistake),
      createMistake: (input, options) => write("POST", "/mistakes", input, isPrepMistake, options?.idempotencyKey ?? newPreparationWriteKey("mc")),
      patchMistake: (mistakeId, patch) => write("PATCH", `/mistakes/${encodeURIComponent(mistakeId)}`, patch, isPrepMistake),
      deleteMistake: (mistakeId, version) => remove(`/mistakes/${encodeURIComponent(mistakeId)}`, { version }),
      listConfidence: (options) => read("/confidence", isPreparationConfidenceList, { topic_key: options?.topicKey, resource_kind: options?.resourceKind, resource_id: options?.resourceId, limit: options?.limit, offset: options?.offset }),
      createConfidence: (input, options) => write("POST", "/confidence", input, isPreparationConfidence, options?.idempotencyKey ?? newPreparationWriteKey("cf")),
      patchConfidence: (confidenceId, patch) => write("PATCH", `/confidence/${encodeURIComponent(confidenceId)}`, patch, isPreparationConfidence),
      listJournalEntries: (options) => read("/journal-entries", isInterviewJournalEntryList, { limit: options?.limit, offset: options?.offset, stage: options?.stage, outcome: options?.outcome }),
      readJournalEntry: (entryId) => read(`/journal-entries/${encodeURIComponent(entryId)}`, isInterviewJournalEntry),
      createJournalEntry: (input, options) => write("POST", "/journal-entries", input, isInterviewJournalEntry, options?.idempotencyKey ?? newPreparationWriteKey("je")),
      patchJournalEntry: (entryId, patch) => write("PATCH", `/journal-entries/${encodeURIComponent(entryId)}`, patch, isInterviewJournalEntry),
      deleteJournalEntry: (entryId, version) => remove(`/journal-entries/${encodeURIComponent(entryId)}`, { version }),
      listConversationPlans: (options) => read("/conversation-plans", isConversationPlanList, { limit: options?.limit, offset: options?.offset, status: options?.status }),
      readConversationPlan: (planId) => read(`/conversation-plans/${encodeURIComponent(planId)}`, isConversationPlan),
      createConversationPlan: (input, options) => write("POST", "/conversation-plans", input, isConversationPlan, options?.idempotencyKey ?? newPreparationWriteKey("cp")),
      patchConversationPlan: (planId, patch) => write("PATCH", `/conversation-plans/${encodeURIComponent(planId)}`, patch, isConversationPlan),
      deleteConversationPlan: (planId, version) => remove(`/conversation-plans/${encodeURIComponent(planId)}`, { version }),
      readDraft: (draftKey) => read(`/drafts/${encodeURIComponent(draftKey)}`, isPreparationDraft),
      putDraft: (draftKey, input) => write("PUT", `/drafts/${encodeURIComponent(draftKey)}`, input, isPreparationDraft),
      deleteDraft: (draftKey, version) => remove(`/drafts/${encodeURIComponent(draftKey)}`, { version }),
      completeRevision: (mistakeId, input, options) =>
         write("POST", `/mistakes/${encodeURIComponent(mistakeId)}/revision-completions`, input, isRevisionCompletion, options?.idempotencyKey ?? newPreparationWriteKey("rc")),
      readRevisionSchedule: () => read("/revision-schedule", isRevisionScheduleList),
      listExternalProblems: (options) => read("/external-coding/problems", isExternalProblemList, { limit: options?.limit, offset: options?.offset }),
      listMockSessions: (options) => read("/mock-sessions", isMockSessionList, { limit: options?.limit, offset: options?.offset }),
      /* Mock interviews. The unified list, content read and atomic create are contract routes not yet on
         backend dev — a not-yet-served answer fails the read honestly and the screen shows its unavailable
         state; nothing here substitutes fixtures or sample wording. */
      listMockInterviews: (options) => read("/mock-interviews", isMockInterviewList, { limit: options?.limit, offset: options?.offset }),
      readMockInterviewContent: () => read("/mock-interview-content", isMockInterviewContent),
      readMixedMock: (mixedMockId) => read(`/mixed-mocks/${encodeURIComponent(mixedMockId)}`, isMixedMock),
      createMockInterview: (input, options) => write("POST", "/mixed-mocks", input, isMixedMock, options?.idempotencyKey ?? newPreparationWriteKey("mi")),
      endMockInterview: (mixedMockId) => write("POST", `/mixed-mocks/${encodeURIComponent(mixedMockId)}/abandon`, {}, isMixedMock),
      deleteMockInterview: (mixedMockId, version) => remove(`/mixed-mocks/${encodeURIComponent(mixedMockId)}`, { version }),
      skipMockRound: (mixedMockId, position) => write("POST", `/mixed-mocks/${encodeURIComponent(mixedMockId)}/rounds/${position}/skip`, {}, isMixedMock),
      readMockSession: (mockSessionId) => read(`/mock-sessions/${encodeURIComponent(mockSessionId)}`, isMockSession),
      deleteMockSession: (mockSessionId, version) => remove(`/mock-sessions/${encodeURIComponent(mockSessionId)}`, { version }),
      completeMockSession: (mockSessionId) => write("POST", `/mock-sessions/${encodeURIComponent(mockSessionId)}/complete`, {}, isMockSession),
      stopMockSession: (mockSessionId) => write("POST", `/mock-sessions/${encodeURIComponent(mockSessionId)}/abandon`, {}, isMockSession),
      readMockRoundDrawing: (attemptId) => read(`/me/practice/attempts/${encodeURIComponent(attemptId)}/mock-round-drawing`, isMockRoundDrawingRead),
      continueMockRoundDrawing: (attemptId, options) => write("POST", `/me/practice/attempts/${encodeURIComponent(attemptId)}/mock-round-drawing/continue`, {}, isMockRoundDrawingContinueResult, options?.idempotencyKey ?? newPreparationWriteKey("mrd")),
      listMockLookbackLines: (options) =>
         read("/mock-lookback-lines", isMockLookbackLineList, {
            kind: options?.kind,
            ticked: options?.ticked === undefined ? undefined : String(options.ticked),
            mixed_mock_id: options?.mixedMockId,
            mock_session_id: options?.mockSessionId,
            limit: options?.limit,
            offset: options?.offset,
         }),
      createMockLookbackLine: (input, options) => write("POST", "/mock-lookback-lines", input, isMockLookbackLine, options?.idempotencyKey ?? newPreparationWriteKey("lb")),
      patchMockLookbackLine: (lineId, patch) => write("PATCH", `/mock-lookback-lines/${encodeURIComponent(lineId)}`, patch, isMockLookbackLine),
      deleteMockLookbackLine: (lineId, version) => remove(`/mock-lookback-lines/${encodeURIComponent(lineId)}`, { version }),
      readFlashcardDeck: (itemId) => read(`/flashcards/items/${encodeURIComponent(itemId)}`, isFlashcardDeck),
      // The due read paginates at 100 a page at most, and a sitting must cover every due card: page through
      // them all, then answer one list whose total is the read's own.
      readFlashcardsDue: async (date) => {
         const pages = [];
         let offset = 0;
         for (;;) {
            const page = await read("/flashcards/due", isFlashcardDueRead, { date, limit: 100, offset });
            pages.push(page);
            offset += page.items.length;
            if (offset >= page.total || page.items.length === 0) break;
         }
         const first = pages[0] ?? { schema_version: "in.prep-flashcard-due/1" as const, items: [], total: 0 };
         return { schema_version: first.schema_version, items: pages.flatMap((page) => page.items), total: first.total };
      },
      reviewFlashcard: async (itemId, cardId, outcome, expectedVersion) => {
         const token = await config.getAccessToken();
         if (!token) throw new PreparationReadError("not signed in", { unauthenticated: true });
         const url = `${base}/me/prep/preparation/flashcards/items/${encodeURIComponent(itemId)}/cards/${encodeURIComponent(cardId)}/reviews`;
         const controller = new AbortController();
         const timer = setTimeout(() => controller.abort(), timeoutMs);
         try {
            const response = await fetcher(url, {
               method: "POST",
               headers: {
                  authorization: `Bearer ${token}`,
                  accept: "application/json",
                  "content-type": "application/json",
                  // The key is deterministic in the write itself — a network replay of the same review
                  // carries the same key and never advances the ladder twice — and matches the backend's
                  // alphabet exactly (`^[A-Za-z0-9_-]{16,64}$`), so the key is a hash of the write, never
                  // the ids themselves. No outcome text.
                  "idempotency-key": flashcardIdempotencyKey(itemId, cardId, expectedVersion),
               },
               body: JSON.stringify({ outcome, expected_version: expectedVersion }),
               signal: controller.signal,
            });
            // Saved is the status alone: the write answers 204 with no body, and a body read would fail it.
            if (!response.ok) throw new PreparationReadError(`review failed: ${response.status}`, { unauthenticated: response.status === 401, conflict: response.status === 409 });
         } catch (error) {
            if (error instanceof PreparationReadError) throw error;
            throw new PreparationReadError(error instanceof Error ? error.message : "review failed");
         } finally {
            clearTimeout(timer);
         }
      },
   };
}

/**
 * The idempotency key of one review write: deterministic in the write (same item, card and expected version —
 * the same key), inside the backend's alphabet and length exactly. A djb2 pair over the natural key, hex-encoded;
 * the key needs no readability — it is a replay token, never a reference.
 */
export function flashcardIdempotencyKey(itemId: string, cardId: string, expectedVersion: number): string {
   const natural = `${itemId}:${cardId}:${expectedVersion}`;
   let first = 5381;
   let second = 52711;
   for (let index = 0; index < natural.length; index += 1) {
      const code = natural.charCodeAt(index);
      first = ((first << 5) + first + code) >>> 0;
      second = ((second << 5) + second + code + index) >>> 0;
   }
   return `fc${first.toString(16).padStart(8, "0")}${second.toString(16).padStart(8, "0")}`;
}

/**
 * A fresh write key inside the backend's `^[A-Za-z0-9_-]{16,64}$` rule. The caller keeps one key for every retry
 * of the same user action, so an uncertain network answer can be retried without becoming a second record.
 */
export function newPreparationWriteKey(prefix: "mc" | "rc" | "cf" | "je" | "cp" | "rv" | "mi" | "lb" | "mrd"): string {
   const bytes = new Uint8Array(16);
   if (globalThis.crypto?.getRandomValues) {
      globalThis.crypto.getRandomValues(bytes);
   } else {
      for (let index = 0; index < bytes.length; index += 1) bytes[index] = Math.floor(Math.random() * 256);
   }
   return `${prefix}${Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("")}`;
}
