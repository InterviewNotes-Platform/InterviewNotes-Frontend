type Listener = (contentId: string, completed: boolean, learner: string | null) => void;

const listeners = new Set<Listener>();

/** The open page's own reader told the store an item's completion (memory only, this tab only). `learner` asked for it. */
export function publishCompletion(contentId: string, completed: boolean, learner: string | null): void {
   for (const listener of listeners) listener(contentId, completed, learner);
}

export function subscribeCompletion(listener: Listener): () => void {
   listeners.add(listener);
   return () => {
      listeners.delete(listener);
   };
}
