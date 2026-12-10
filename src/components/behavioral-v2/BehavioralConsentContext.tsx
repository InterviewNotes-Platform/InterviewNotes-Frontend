"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { consentInForce, type ConsentClient } from "@/components/prepare/ai/consent/consentClient";
import type { ConsentOutcome } from "@/components/prepare/ai/consent/useConsentGate";
import { inertPage } from "@/lib/inertPage";
import { BehavioralConsentDialog } from "./BehavioralConsentDialog";

export type BehavioralConsent = {
   /** True when a real consent client is wired (API mode). */
   active: boolean;
   /** Checks consent with the server and opens the Behavioral V2 ConsentDialog when needed. Never called on page load. */
   ask: () => Promise<ConsentOutcome>;
};

type View = { open: boolean; version: string | null; busy: boolean; error: string | null };
const CLOSED: View = { open: false, version: null, busy: false, error: null };
const SAVE_FAILED = "We couldn't save your choice, so nothing was sent. You can try accepting again, or decline.";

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
   const [view, setView] = useState<View>(CLOSED);
   const settle = useRef<((outcome: ConsentOutcome) => void) | null>(null);
   const releasePage = useRef<(() => void) | null>(null);
   const accepting = useRef(false);
   const active = useRef(true);
   const version = useRef<string | null>(null);

   const finish = useCallback((outcome: ConsentOutcome) => {
      releasePage.current?.();
      releasePage.current = null;
      accepting.current = false;
      setView(CLOSED);
      const done = settle.current;
      settle.current = null;
      done?.(outcome);
   }, []);

   useEffect(() => {
      active.current = true;
      return () => {
         active.current = false;
         releasePage.current?.();
         releasePage.current = null;
         settle.current?.("declined");
         settle.current = null;
      };
   }, []);

   const ask = useCallback(async (): Promise<ConsentOutcome> => {
      if (settle.current) return "declined";
      const result = await consentClient.status();
      if (!active.current) return "declined";
      if (result.status === "unauthenticated") return "signin";
      if (result.status === "failed") return "failed";
      const status = result.data;
      // Do not gate on status.ai_available (the P7 Draft/Review hint); only consent fields decide consent UI.
      if (status.required_version === null) return "unavailable";
      if (consentInForce(status)) return "granted";

      return new Promise<ConsentOutcome>((resolve) => {
         settle.current = resolve;
         version.current = status.required_version;
         releasePage.current = inertPage();
         setView({ open: true, version: status.required_version, busy: false, error: null });
      });
   }, [consentClient]);

   const accept = useCallback(async () => {
      if (accepting.current || !settle.current || version.current === null) return;
      accepting.current = true;
      setView((current) => ({ ...current, busy: true, error: null }));
      const result = await consentClient.accept(version.current);
      if (!active.current || !settle.current) return;
      if (result.status === "ok" && consentInForce(result.data)) return finish("granted");
      if (result.status === "unauthenticated") return finish("signin");
      accepting.current = false;
      if (result.status === "failed" && result.code === "ai_disabled") return finish("unavailable");
      if (result.status === "failed" && result.code === "consent_version_stale") {
         const fresh = await consentClient.status();
         if (!active.current || !settle.current) return;
         if (fresh.status === "ok" && fresh.data.required_version !== null) {
            if (consentInForce(fresh.data)) return finish("granted");
            version.current = fresh.data.required_version;
            return setView({
               open: true,
               version: fresh.data.required_version,
               busy: false,
               error: "This notice changed while you were reading it. Please read the new version, then choose again.",
            });
         }
      }
      setView((current) => ({ ...current, busy: false, error: SAVE_FAILED }));
   }, [consentClient, finish]);

   const value = useMemo<BehavioralConsent>(() => ({ active: true, ask }), [ask]);
   return (
      <BehavioralConsentContext.Provider value={value}>
         {children}
         <BehavioralConsentDialog open={view.open} version={view.version} busy={view.busy} error={view.error} onAccept={() => void accept()} onDecline={() => finish("declined")} />
      </BehavioralConsentContext.Provider>
   );
}

/**
 * Provides inline AI consent gating for Behavioral V2 AI actions using the Behavioral V2-local consent dialog
 * backed by the existing `/me/prep/ai/consent` client and document/version contract.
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
