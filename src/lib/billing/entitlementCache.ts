/**
 * Tab-local memory of the resolved premium entitlement, keyed by account. `sessionStorage` survives full page loads
 * and refreshes inside the same tab but not other tabs or a new session, so navigation does not cost one status
 * request per page load. This is a display cache only — never an authorization input — so staleness is cosmetic and
 * the billing page rewrites it from fresh server truth on every visit.
 */

const KEY = "premium-entitlement";

type Entry = { account: string; premium: boolean };

export function readEntitlementCache(account: string): boolean | null {
   try {
      const raw = window.sessionStorage.getItem(KEY);
      if (!raw) return null;
      const entry = JSON.parse(raw) as Entry;
      if (entry && entry.account === account && typeof entry.premium === "boolean") return entry.premium;
      return null;
   } catch {
      return null;
   }
}

export function writeEntitlementCache(account: string, premium: boolean): void {
   try {
      window.sessionStorage.setItem(KEY, JSON.stringify({ account, premium } satisfies Entry));
   } catch {
      // Storage can be unavailable or full; the cache is an optimization and every reader tolerates a miss.
   }
}

export function clearEntitlementCache(): void {
   try {
      window.sessionStorage.removeItem(KEY);
   } catch {
      // As above.
   }
}
