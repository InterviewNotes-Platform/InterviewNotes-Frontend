"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useBillingClient } from "@/lib/billing/useBillingClient";
import { readEntitlementCache, subscribeEntitlementCache, writeEntitlementCache } from "@/lib/billing/entitlementCache";
import type { BillingClient } from "@/lib/billing/client";

export type PremiumEntitlement = "loading" | "signedOut" | "free" | "premium";

/**
 * Whether the signed-in account is premium-entitled, for display only. This is never an authorization decision: the
 * server enforces access on every payload either way. Visitors whose sign-in is still resolving get the signed-out
 * presentation, so the upsell never disappears from the server HTML or shifts for the signed-out majority; only a
 * known signed-in user with unresolved status sees neither upsell nor badge. Resolved entitlements are remembered in
 * tab memory keyed by account, so returning members never flash and navigation does not repeat the status request.
 */
export function usePremiumEntitlement(injected?: BillingClient): PremiumEntitlement {
   const { user } = useAuth();
   const client = useBillingClient(process.env.NEXT_PUBLIC_API_URL || null, injected);
   const account = user?.email ?? "";
   // The resolved state is keyed by account so switching users never shows the previous account's entitlement;
   // an entry that does not match the current account is simply ignored as still-loading.
   const [resolved, setResolved] = useState<{ account: string; premium: boolean } | null>(null);

   useEffect(() => {
      if (!user || !client) return;
      if (readEntitlementCache(account) !== null) return;
      let active = true;
      void client.getStatus().then((result) => {
         if (!active) return;
         // A failed or refused status fetch falls back to the free presentation, which is exactly what the member
         // saw before this badge existed; access itself is unaffected either way.
         const premium = result.status === "ok" && result.data.premium;
         writeEntitlementCache(account, premium);
         setResolved({ account, premium });
      });
      return () => {
         active = false;
      };
   }, [user, client, account]);

   // Fresh server truth written after checkout confirmation or billing actions must reach an already-mounted
   // shell: the resolved state otherwise keeps the pre-purchase presentation for the rest of the tab session.
   useEffect(() => {
      if (!account) return;
      return subscribeEntitlementCache(() => {
         const premium = readEntitlementCache(account);
         if (premium !== null) setResolved({ account, premium });
      });
   }, [account]);

   if (!user) return "signedOut";
   // A build without a billing API can never resolve the status; the free presentation is the same fallback a
   // failed fetch produces, rather than the neither-upsell-nor-mark limbo state forever.
   if (!client) return "free";
   if (resolved && resolved.account === account) return resolved.premium ? "premium" : "free";
   const cached = readEntitlementCache(account);
   if (cached !== null) return cached ? "premium" : "free";
   return "loading";
}
