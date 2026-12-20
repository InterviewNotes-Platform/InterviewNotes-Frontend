"use client";

import { useEffect, useState } from "react";
import { useAuth } from "@/hooks/use-auth";
import { useBillingClient } from "@/lib/billing/useBillingClient";
import type { BillingClient } from "@/lib/billing/client";

export type PremiumEntitlement = "loading" | "signedOut" | "free" | "premium";

/**
 * Whether the signed-in account is premium-entitled, for display only. This is never an authorization decision: the
 * server enforces access on every payload either way. "loading" covers both auth resolution and the first status
 * fetch, so a paying member is never shown the purchase upsell even for a moment; the upsell appears only once the
 * state is known not to be premium.
 */
export function usePremiumEntitlement(injected?: BillingClient): PremiumEntitlement {
   const { user, loading } = useAuth();
   const client = useBillingClient(process.env.NEXT_PUBLIC_API_URL || null, injected);
   // The resolved state is keyed by account so switching users never shows the previous account's entitlement;
   // an entry that does not match the current account is simply ignored as still-loading.
   const [resolved, setResolved] = useState<{ accountId: string; premium: boolean } | null>(null);

   useEffect(() => {
      if (!user || !client) return;
      let active = true;
      void client.getStatus().then((result) => {
         if (!active) return;
         // A failed or refused status fetch falls back to the free presentation, which is exactly what the member
         // saw before this badge existed; access itself is unaffected either way.
         setResolved({ accountId: user.email ?? "", premium: result.status === "ok" && result.data.premium });
      });
      return () => {
         active = false;
      };
   }, [user, client]);

   if (loading) return "loading";
   if (!user) return "signedOut";
   if (!resolved || resolved.accountId !== (user.email ?? "")) return "loading";
   return resolved.premium ? "premium" : "free";
}
