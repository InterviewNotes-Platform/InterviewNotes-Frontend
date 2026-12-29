/**
 * What this tab has read of the signed-in account's premium entitlement: memory only, fresh for 5 minutes, keyed by
 * account — the same shape as the completion cache. Navigation inside the app does not repeat the status request,
 * while a full reload reads the server again. Memory only because browser storage is reader-private territory
 * (FE-3 §7.3.2): nothing about the learner may persist there. This is a display cache only — never an authorization
 * input — and the billing page rewrites it from fresh server truth after billing actions.
 */

export const ENTITLEMENT_TTL_MS = 5 * 60_000;

let entry: { account: string; premium: boolean; at: number } | null = null;

export function readEntitlementCache(account: string): boolean | null {
   if (!entry || entry.account !== account) return null;
   if (Date.now() - entry.at > ENTITLEMENT_TTL_MS) return null;
   return entry.premium;
}

const listeners = new Set<() => void>();

/** Subscribe to cache writes (checkout confirmation, billing actions). Returns the unsubscribe. */
export function subscribeEntitlementCache(listener: () => void): () => void {
   listeners.add(listener);
   return () => {
      listeners.delete(listener);
   };
}

export function writeEntitlementCache(account: string, premium: boolean): void {
   entry = { account, premium, at: Date.now() };
   listeners.forEach((listener) => listener());
}

export function clearEntitlementCache(): void {
   entry = null;
}
