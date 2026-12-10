"use client";

import { createContext, useContext, useMemo, type ReactNode } from "react";
import type { ConsentClient } from "@/components/prepare/ai/consent/consentClient";
import { useConsentGate, type ConsentOutcome } from "@/components/prepare/ai/consent/useConsentGate";

export type BehavioralConsent = {
   /** True when a real consent client is wired (API mode). */
   active: boolean;
   /** Checks consent with the server and opens the shared ConsentDialog when needed. Never called on page load. */
   ask: () => Promise<ConsentOutcome>;
};

const PASS_THROUGH: BehavioralConsent = {
   active: false,
   ask: async () => "granted",
};

const BehavioralConsentContext = createContext<BehavioralConsent>(PASS_THROUGH);

/** User-facing message when an AI action stops because consent was not granted. */
export function consentOutcomeMessage(outcome: Exclude<ConsentOutcome, "granted">): string {
   switch (outcome) {
      case "declined":
         return "AI help was not used. Nothing was sent and nothing was saved. You will be asked again the next time you choose an AI action.";
      case "unavailable":
         return "AI help is not available right now. Nothing was sent and nothing was saved.";
      case "signin":
         return "Your session has ended. Sign in again, then try again. Nothing was saved.";
      case "failed":
         return "We couldn't check your AI consent right now, so nothing was sent. Try again in a moment.";
   }
}

function ActiveConsentProvider({ consentClient, children }: { consentClient: ConsentClient; children: ReactNode }) {
   const gate = useConsentGate(consentClient);
   const value = useMemo<BehavioralConsent>(() => ({ active: true, ask: gate.ask }), [gate.ask]);
   return (
      <BehavioralConsentContext.Provider value={value}>
         {children}
         {gate.dialog}
      </BehavioralConsentContext.Provider>
   );
}

/**
 * Provides inline AI consent gating for Behavioral V2 AI actions using the existing P7 ConsentDialog.
 * In local fake mode (`consentClient === null`), passes through without calling a consent endpoint.
 */
export function BehavioralConsentProvider({ consentClient, children }: { consentClient: ConsentClient | null; children: ReactNode }) {
   if (!consentClient) {
      return <BehavioralConsentContext.Provider value={PASS_THROUGH}>{children}</BehavioralConsentContext.Provider>;
   }
   return <ActiveConsentProvider consentClient={consentClient}>{children}</ActiveConsentProvider>;
}

export function useBehavioralConsent(): BehavioralConsent {
   return useContext(BehavioralConsentContext);
}
