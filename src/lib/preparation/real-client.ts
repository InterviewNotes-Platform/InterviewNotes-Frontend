/**
 * The real preparation client: the seam's production answer, reading `/me/prep/preparation/*` with the
 * signed-in learner's Supabase token. The shapes are trusted only as far as the guards in `guards.ts` —
 * the contract enforced once, shared with the fixture tests — so a malformed answer fails the read
 * honestly and the screens show their unavailable state rather than invented numbers.
 */

import {
   isFlashcardDeck,
   isFlashcardDueRead,
   isFlashcardReviewAnswer,
   isExternalProblemList,
   isGoalProgress,
   isMistakeList,
   isMockSessionList,
   isNextProblems,
   isPreparationPlan,
   isPreparationProfile,
   isPrepProgress,
   isRecentResourceList,
   isRevisionScheduleList,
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
   constructor(message: string, options?: { unauthenticated?: boolean }) {
      super(message);
      this.unauthenticated = options?.unauthenticated === true;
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
      const url = `${base}/me/prep/preparation${path}${params.size ? `?${params.toString()}` : ""}`;
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
         const response = await fetcher(url, {
            headers: { authorization: `Bearer ${token}`, accept: "application/json" },
            signal: controller.signal,
         });
         if (!response.ok) throw new PreparationReadError(`read failed: ${response.status}`, { unauthenticated: response.status === 401 });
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

   return {
      readProfile: () => read("/profile", isPreparationProfile),
      readGoalProgress: (date) => read("/progress/goals", isGoalProgress, { date }),
      readProgress: (date) => read("/progress", isPrepProgress, { date }),
      readNextProblems: (options) =>
         read("/recommendations/next-problems", isNextProblems, { limit: options?.limit, category: options?.category, date: options?.date }),
      readPlan: (options) => read("/plan", isPreparationPlan, { start_date: options?.startDate, days: options?.days }),
      readRecentResources: () => read("/recent-resources", isRecentResourceList),
      listMistakes: (options) => read("/mistakes", isMistakeList, { status: options?.status, limit: options?.limit, offset: options?.offset }),
      readRevisionSchedule: () => read("/revision-schedule", isRevisionScheduleList),
      listExternalProblems: (options) => read("/external-coding/problems", isExternalProblemList, { limit: options?.limit, offset: options?.offset }),
      listMockSessions: (options) => read("/mock-sessions", isMockSessionList, { limit: options?.limit, offset: options?.offset }),
      readFlashcardDeck: (itemId) => read(`/flashcards/items/${encodeURIComponent(itemId)}`, isFlashcardDeck),
      readFlashcardsDue: (date) => read("/flashcards/due", isFlashcardDueRead, { date }),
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
                  // The key is deterministic in the write itself: a network replay of the same review
                  // carries the same key and returns the original result without advancing again, and the
                  // next honest review always has a new version and therefore a new key. No outcome text.
                  "idempotency-key": `${itemId}:${cardId}:${expectedVersion}`,
               },
               body: JSON.stringify({ outcome, expected_version: expectedVersion }),
               signal: controller.signal,
            });
            if (!response.ok) throw new PreparationReadError(`review failed: ${response.status}`, { unauthenticated: response.status === 401 });
            const body: unknown = await response.json();
            if (!isFlashcardReviewAnswer(body)) throw new PreparationReadError("malformed answer");
            return body;
         } catch (error) {
            if (error instanceof PreparationReadError) throw error;
            throw new PreparationReadError(error instanceof Error ? error.message : "review failed");
         } finally {
            clearTimeout(timer);
         }
      },
   };
}
