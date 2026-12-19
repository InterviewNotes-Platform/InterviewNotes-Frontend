import { subscribeCompletion } from "./completionEvents";
import { learnerOf } from "./learnerOf";

/** What this tab has read of one learner's completions (FE-3 §10.2.1): memory only, fresh for 5 minutes. */
export const COMPLETION_TTL_MS = 5 * 60_000;

const entries = new Map<string, { completed: boolean; at: number }>();
let owner: string | null = null;

/** Binds the cache to the session asking; signing out or a change of user empties it. */
export function claimCompletions(token: string | null): void {
   const learner = learnerOf(token);
   if (learner !== owner) entries.clear();
   owner = learner;
}

/** Whose cache this is now, taken before a read starts, so its late answer cannot be filed under the next learner. */
export function completionLearner(): string | null {
   return owner;
}

export function cachedCompletion(contentId: string): boolean | undefined {
   const entry = entries.get(contentId);
   return entry && Date.now() - entry.at < COMPLETION_TTL_MS ? entry.completed : undefined;
}

/** A failed read is never passed here, so it is never cached. It is stored only while `learner`, who asked, holds the cache. */
export function rememberCompletion(contentId: string, completed: boolean, learner: string | null): void {
   if (learner && learner === owner) entries.set(contentId, { completed, at: Date.now() });
}

/** Test seam. */
export function forgetCompletions(): void {
   entries.clear();
   owner = null;
}

subscribeCompletion(rememberCompletion);
