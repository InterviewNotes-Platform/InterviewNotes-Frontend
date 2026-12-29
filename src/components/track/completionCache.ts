import type { PrepClient } from "@/lib/prep/client";
import { completedIds } from "@/lib/prep/completedIds";
import { subscribeDataDeleted } from "@/lib/prep/dataDeleted";
import { subscribeCompletion } from "./completionEvents";
import { learnerOf } from "./learnerOf";

/** What this tab has read of one learner's completions (FE-3 §10.2.1): memory only, fresh for 5 minutes. */
export const COMPLETION_TTL_MS = 5 * 60_000;

const entries = new Map<string, { completed: boolean; at: number }>();
let owner: string | null = null;

/** The owner's whole completed list (B1); `published` holds what the page reported while it was being read. */
let list: { at: number; read: Promise<CompletedList>; ids?: Set<string>; published: Map<string, boolean> } | null = null;

/** `"unserved"` is a backend without the list; null is a read that failed, or an answer that is no longer the asker's. */
export type CompletedList = ReadonlySet<string> | "unserved" | null;

/** Binds the cache to the session asking; signing out or a change of user empties it. */
export function claimCompletions(token: string | null): void {
   const learner = learnerOf(token);
   if (learner !== owner) {
      entries.clear();
      list = null;
   }
   owner = learner;
}

/** Whose cache this is now, taken before a read starts, so its late answer cannot be filed under the next learner. */
export function completionLearner(): string | null {
   return owner;
}

const mark = (ids: Set<string>, contentId: string, completed: boolean) => (completed ? ids.add(contentId) : ids.delete(contentId));

/**
 * The learner's completed items (FE-3 §10.2.1 with B1): one read, shared by every surface of the tab for 5 minutes and
 * kept current by the page's own reader. `token` is who is asking. That it is not served is kept as long; a failure is not.
 */
export function completedList(client: Pick<PrepClient, "getCompleted">, token: string | null): Promise<CompletedList> {
   claimCompletions(token);
   const learner = owner;
   if (!token || !learner) return Promise.resolve(null);
   if (!list || Date.now() - list.at >= COMPLETION_TTL_MS) {
      const published = new Map<string, boolean>();
      const entry: NonNullable<typeof list> = {
         at: Date.now(),
         published,
         // Every page goes as the learner who started it, so a sign-in elsewhere cannot mix two lists.
         read: completedIds(client, token).then((answer) => {
            if (answer instanceof Set) {
               published.forEach((completed, contentId) => mark(answer, contentId, completed));
               entry.ids = answer;
            } else if (answer === null && list === entry) list = null;
            return answer;
         }),
      };
      list = entry;
   }
   return list.read.then((answer) => (learner === owner ? answer : null));
}

export function cachedCompletion(contentId: string): boolean | undefined {
   const entry = entries.get(contentId);
   return entry && Date.now() - entry.at < COMPLETION_TTL_MS ? entry.completed : undefined;
}

/** A failed read is never passed here, so it is never cached. It is stored only while `learner`, who asked, holds the cache. */
export function rememberCompletion(contentId: string, completed: boolean, learner: string | null): void {
   if (learner && learner === owner) entries.set(contentId, { completed, at: Date.now() });
}

/** After Delete all, here or in another tab, and the test seam: nothing read so far is shown again. */
export function forgetCompletions(): void {
   entries.clear();
   list = null;
   owner = null;
}

// Registered as this module loads, so it runs before any screen's own listener reads again.
subscribeDataDeleted(forgetCompletions);

subscribeCompletion((contentId, completed, learner) => {
   rememberCompletion(contentId, completed, learner);
   if (!list || !learner || learner !== owner) return;
   list.published.set(contentId, completed);
   if (list.ids) mark(list.ids, contentId, completed);
});
