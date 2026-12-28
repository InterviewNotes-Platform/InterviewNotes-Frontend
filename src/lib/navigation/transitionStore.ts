/*
 * The pending navigation store (MO-1 v1.1 §6): one tiny module singleton the router transition hook writes
 * to and the header's pending-line renderer subscribes to. Next's `onRouterTransitionStart` is the ONLY
 * source — it reports every router push, replace and back/forward, so a click a handler cancels never
 * reaches the router and never shows the line; no click listeners, no useLinkStatus, no push helper.
 *
 * The store itself is dumb: it remembers the most recent transition start and a generation counter. The
 * state machine (idle → waiting → shown, the 400 ms and 45 s timers, the same-page comparison) lives in the
 * one renderer, because only there are the committed path and query known (the router hooks, never
 * window.location — on Back/Forward the address has already changed when the hook runs).
 */

export type TransitionType = "push" | "replace" | "traverse";

export interface TransitionStart {
   /** The target exactly as the router reported it — resolved against the current committed URL by the reader. */
   url: string;
   type: TransitionType;
   /** Monotonic per start, so a superseding transition is distinguishable from the one it replaces. */
   seq: number;
   startedAt: number;
}

let current: TransitionStart | null = null;
let seq = 0;
const listeners = new Set<() => void>();

function emit(): void {
   for (const listener of listeners) listener();
}

/** The router hook's one write. A new start while another is pending supersedes it: the target and the type
    follow the newest navigation, while the renderer keeps its own timer running — the line must not blink. */
export function transitionStarted(url: string, type: TransitionType): void {
   seq += 1;
   current = { url, type, seq, startedAt: Date.now() };
   emit();
}

/** An error boundary mounted: the navigation is over as far as the line is concerned. */
export function transitionDone(): void {
   if (current === null) return;
   current = null;
   emit();
}

export function subscribeTransition(listener: () => void): () => void {
   listeners.add(listener);
   return () => listeners.delete(listener);
}

export function readTransition(): TransitionStart | null {
   return current;
}
