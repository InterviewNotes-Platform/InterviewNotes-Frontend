import { subscribeCompletion } from "./completionEvents";

/** What this tab has read of one learner's completions (FE-3 §10.2.1): memory only, fresh for 5 minutes. */
export const COMPLETION_TTL_MS = 5 * 60_000;

const entries = new Map<string, { completed: boolean; at: number }>();
/** undefined until the first claim; null while signed out. */
let owner: string | null | undefined;
let session = 0;

/** Binds the cache to the session asking; signing out or a change of user empties it. */
export function claimCompletions(token: string | null): void {
   if (token !== owner) {
      entries.clear();
      if (owner !== undefined) session += 1;
   }
   owner = token;
}

/** Taken before a read or write starts, so its late answer cannot be filed under the next learner. */
export function completionSession(): number {
   return session;
}

export function cachedCompletion(contentId: string): boolean | undefined {
   const entry = entries.get(contentId);
   return entry && Date.now() - entry.at < COMPLETION_TTL_MS ? entry.completed : undefined;
}

/** A failed read is never passed here, so it is never cached. `asked` is the session the answer was asked in. */
export function rememberCompletion(contentId: string, completed: boolean, asked: number = session): void {
   if (owner && asked === session) entries.set(contentId, { completed, at: Date.now() });
}

/** Test seam. */
export function forgetCompletions(): void {
   entries.clear();
   owner = undefined;
}

subscribeCompletion((contentId, completed) => rememberCompletion(contentId, completed));
