"use client";

import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Button } from "@/components/ui/button";
import { CHECKOUT_COPY } from "@/lib/billing/copy";
import type { BillingClient } from "@/lib/billing/client";
import type { BillingStatus, PlanKey } from "@/lib/billing/types";
import { useBillingClient } from "@/lib/billing/useBillingClient";
import { PLANS } from "@/lib/pricing";
import { TRACKS_ENTRY } from "@/lib/primary-navigation";
import { LegalDisclosureSlot } from "@/components/legal/LegalDisclosureSlot";
import { DISCLOSURE_SLOTS, lifetimePurchaseOpen } from "@/lib/legal/legalDocuments";

type View =
   | { kind: "idle" }
   | { kind: "starting" }
   | { kind: "redirecting" }
   | { kind: "failed"; reason: "signIn" | "disabled" | "entitled" | "entitledAnnual" | "subscription" | "manual" | "pending" | "disputed" | "transition" | "rateLimited" | "lifetimeClosed" | "unavailable" | "ambiguous" | "invalid" | "notConfigured"; retryAfterSeconds?: number };

interface Props {
   apiUrl: string | null;
   client?: BillingClient;
   /** Where the browser is sent; a test replaces it. */
   navigate?: (url: string) => void;
}

const defaultNavigate = (url: string) => window.location.assign(url);
const noSubscription = () => () => undefined;
// The cancel route only selects wording; it asserts nothing about payment. The server render never sees it.
const checkoutParam = () => new URLSearchParams(window.location.search).get("checkout");

/** The operative purchase entry (P8-T33), mounted only when `NEXT_PUBLIC_PURCHASE_ENABLED` is on. It asks the API for a hosted URL and never takes a payment. */
export function CheckoutPanel({ apiUrl, client: injected, navigate = defaultNavigate }: Props) {
   const client = useBillingClient(apiUrl, injected);
   const [view, setView] = useState<View>({ kind: "idle" });
   const [dismissed, setDismissed] = useState(false);
   const cancelled = useSyncExternalStore(noSubscription, checkoutParam, () => null) === "cancelled" && !dismissed;
   const busy = useRef(false);
   const [entitlement, setEntitlement] = useState<BillingStatus | null>(null);

   useEffect(() => {
      if (!client) return;
      let active = true;
      void client.getStatus().then((result) => {
         if (active && result.status === "ok") setEntitlement(result.data);
      });
      return () => {
         active = false;
      };
   }, [client]);

   useEffect(() => {
      // Returning with Back from the hosted page restores this page as it was left, so unlock it.
      const unlock = (event: PageTransitionEvent) => {
         if (event.persisted) {
            busy.current = false;
            setView({ kind: "idle" });
         }
      };
      window.addEventListener("pageshow", unlock);
      return () => window.removeEventListener("pageshow", unlock);
   }, []);

   async function start(plan: PlanKey) {
      if (busy.current) return;
      if (plan === "annual" && annualRunning) return;
      busy.current = true;
      setDismissed(true);
      if (!client) {
         busy.current = false;
         return setView({ kind: "failed", reason: "notConfigured" });
      }
      setView({ kind: "starting" });
      const result = await client.startCheckout(plan);
      if (result.status === "ok") {
         setView({ kind: "redirecting" });
         return navigate(result.data.checkoutUrl);
      }
      busy.current = false;
      setView({ kind: "failed", reason: reasonOf(result), retryAfterSeconds: result.status === "refused" ? result.retryAfterSeconds : undefined });
   }

   const locked = view.kind === "starting" || view.kind === "redirecting";
   // Paid-through compares against the time the panel mounted: reading the clock during render is impure,
   // and a mounted panel does not need to watch the second hand for a days-long entitlement window.
   const [mountedAt] = useState(() => Date.now());
   const paidThrough = entitlement?.active_until ? new Date(entitlement.active_until).getTime() > mountedAt : false;
   const annualRunning = entitlement?.premium === true && entitlement.plan === "annual" && paidThrough;
   return (
      <section aria-labelledby="checkout-heading" data-purchase-entry="on" className="flex flex-col gap-4 rounded-lg border border-border bg-surface px-5 py-5">
         <div>
            <h2 id="checkout-heading" className="m-0 text-section">{CHECKOUT_COPY.heading}</h2>
            <p className="mt-2 mb-0 max-w-2xl text-body text-pretty text-muted-foreground">{CHECKOUT_COPY.lead}</p>
         </div>
         {/* Disclosures sit above the Buy buttons they describe (design review); the renewal one is Annual only.
             aria-describedby is wired only while the slot actually carries approved wording. */}
         <LegalDisclosureSlot slot="checkout_purchase_consent" />
         <ul aria-label="Buy a plan" className="m-0 grid list-none gap-3 p-0 md:grid-cols-3">
            {PLANS.map((plan) => {
               const renewalDescribed = plan.key === "annual" && DISCLOSURE_SLOTS.checkout_annual_renewal.paragraphs.length > 0;
               const consentDescribed = DISCLOSURE_SLOTS.checkout_purchase_consent.paragraphs.length > 0;
               const describedBy = [...(renewalDescribed ? ["legal-disclosure-checkout_annual_renewal"] : []), ...(consentDescribed ? ["legal-disclosure-checkout_purchase_consent"] : [])];
               // The Lifetime purchase path stays closed while its AI-allowance notice carries no wording
               // (design re-review): the control is disabled exactly as the other purchase locks. Once the billing
               // status read has answered, the server's `lifetime_purchase_enabled` decides too — closed is the safe
               // reading, and an older backend's missing field normalizes to false in the client. While the read has
               // not answered (a signed-out reader cannot answer it at all) the button stays as the local gate leaves
               // it: the server's own checkout gate is the final word and its refusal reads in words below.
               const serverClosed = entitlement !== null && entitlement.lifetime_purchase_enabled !== true;
               const lifetimeClosed = plan.key === "lifetime" && (!lifetimePurchaseOpen() || serverClosed);
               const planLocked = locked || (plan.key === "annual" && annualRunning) || lifetimeClosed;
               return (
                  <li key={plan.key}>
                     {plan.key === "annual" ? <LegalDisclosureSlot slot="checkout_annual_renewal" /> : null}
                     <Button
                        type="button"
                        aria-disabled={planLocked}
                        aria-describedby={describedBy.length > 0 ? describedBy.join(" ") : undefined}
                        onClick={() => (planLocked ? undefined : void start(plan.key))}
                        className="min-h-11 w-full whitespace-normal aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                     >
                        Buy {plan.name}, {plan.amount} {plan.unit}
                     </Button>
                  </li>
               );
            })}
         </ul>
         {annualRunning ? (
            <p className="m-0 text-supporting text-muted-foreground">
               Your paid Annual access already runs on this account, so a second Annual purchase is blocked.{" "}
               <Link href="/account/billing" className="font-medium text-foreground underline underline-offset-4">
                  Account Billing
               </Link>{" "}
               offers the upgrades that stay available.
            </p>
         ) : null}
         <div role="status" aria-live="polite" className="text-body text-foreground empty:hidden">
            {messageFor(view, cancelled)}
         </div>
         <Actions view={view} />
      </section>
   );
}

function reasonOf(result: Awaited<ReturnType<BillingClient["startCheckout"]>>): Extract<View, { kind: "failed" }>["reason"] {
   switch (result.status) {
      case "unauthenticated":
         return "signIn";
      case "refused":
         return result.code === "billing_disabled" ? "disabled" : result.code === "already_entitled" ? (result.current === "annual" ? "entitledAnnual" : "entitled") : result.code === "subscription_active" ? "subscription" : result.code === "manual_grant_exists" ? "manual" : result.code === "payment_pending" ? "pending" : result.code === "payment_disputed" ? "disputed" : result.code === "transition_not_available" ? "transition" : result.code === "billing_rate_limited" ? "rateLimited" : result.code === "lifetime_purchase_closed" ? "lifetimeClosed" : "unavailable";
      case "unavailable":
         return result.cause === "timeout" || result.cause === "transport" ? "ambiguous" : result.cause === "malformed" ? "invalid" : "unavailable";
      default:
         return "unavailable";
   }
}

function messageFor(view: View, cancelled: boolean): string {
   if (view.kind === "starting") return CHECKOUT_COPY.starting;
   if (view.kind === "redirecting") return CHECKOUT_COPY.redirecting;
   if (view.kind === "failed") return view.reason === "rateLimited" ? CHECKOUT_COPY.rateLimited(view.retryAfterSeconds) : CHECKOUT_COPY[view.reason];
   return cancelled ? CHECKOUT_COPY.cancelled : "";
}

const linkClass = "inline-flex min-h-6 items-center font-medium text-foreground underline underline-offset-4";

function Actions({ view }: { view: View }) {
   if (view.kind !== "failed") return null;
   if (view.reason === "signIn") return <Link href="/login?redirect=%2Fpricing" className={linkClass}>Sign in</Link>;
   if (view.reason === "entitledAnnual") return <Link href="/account/billing" className={linkClass}>Go to Billing</Link>;
   if (view.reason === "entitled" || view.reason === "subscription") return <Link href={TRACKS_ENTRY} className={linkClass}>Browse the Tracks</Link>;
   if (view.reason === "transition") return <Link href="/account/billing" className={linkClass}>Go to Billing</Link>;
   if (view.reason === "disputed") return <a href="mailto:support@interviewnotes.io" className={linkClass}>Contact billing support</a>;
   if (view.reason === "ambiguous") return <Link href="/pricing/return" className={linkClass}>Check my Premium status</Link>;
   return null;
}
