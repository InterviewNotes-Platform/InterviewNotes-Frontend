import { useEffect, useState } from "react";

/*
 * Tells this browser's other tabs that the learner's data was deleted (Delete all). The message carries nothing and nothing is
 * stored; a tab is not sent its own. Every supported browser has BroadcastChannel, so there is no storage fallback.
 */
const channel = typeof window !== "undefined" && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("in:data-deleted") : null;

let epoch = 0;
// Registered first, so the count has moved before any screen hears of the deletion.
channel?.addEventListener("message", () => (epoch += 1));

/** Goes up with every deletion this tab hears of. What was asked for under an earlier count is neither shown nor written. */
export function dataDeletionEpoch(): number {
   return epoch;
}

export function announceDataDeleted(): void {
   epoch += 1;
   channel?.postMessage("deleted");
}

/** `listener` runs for a deletion announced by another tab. */
export function subscribeDataDeleted(listener: () => void): () => void {
   channel?.addEventListener("message", listener);
   return () => channel?.removeEventListener("message", listener);
}

/** How many deletions other tabs have announced since this was mounted; a change means what is on screen may be gone. */
export function useDataDeletions(): number {
   const [count, setCount] = useState(0);
   useEffect(() => subscribeDataDeleted(() => setCount((previous) => previous + 1)), []);
   return count;
}
