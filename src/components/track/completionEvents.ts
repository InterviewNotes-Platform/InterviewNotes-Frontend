type Listener = (contentId: string, completed: boolean) => void;

const listeners = new Set<Listener>();

/** The open page's own reader told the store an item's completion (memory only, this tab only). */
export function publishCompletion(contentId: string, completed: boolean): void {
   for (const listener of listeners) listener(contentId, completed);
}

export function subscribeCompletion(listener: Listener): () => void {
   listeners.add(listener);
   return () => {
      listeners.delete(listener);
   };
}
