import type { CatalogResult } from "./types";

/**
 * One page, one deadline (N8). A page whose reads run in sequential phases — a later query needs an earlier
 * answer — would otherwise multiply the per-read timeout past the host's invocation limit. The deadline is
 * explicit page state: no framework scoping, no cross-request memory, nothing shared between visitors.
 * A read abandoned at the deadline is never cancelled; it finishes and fills the same cache it always did,
 * and what renders is the ordinary unavailable shell, exactly as if the read itself had failed.
 */
export const PAGE_READ_DEADLINE_MS = 8000;

function transport<T>(): CatalogResult<T> {
   return { status: "unavailable", cause: "transport" };
}

/** `read`, or the transport-failure answer once `ms` has passed without one; the read itself is never cancelled. */
export function orTransportAfter<T>(read: Promise<CatalogResult<T>>, ms: number): Promise<CatalogResult<T>> {
   if (ms <= 0) return Promise.resolve(transport<T>());
   return Promise.race([read, new Promise<CatalogResult<T>>((resolve) => setTimeout(() => resolve(transport<T>()), ms))]);
}

/** The deadline bookkeeping for one render: call `remaining()` before each phase. */
export function pageReadDeadline(startedAt: number = Date.now()): () => number {
   return () => PAGE_READ_DEADLINE_MS - (Date.now() - startedAt);
}
