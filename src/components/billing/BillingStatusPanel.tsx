"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import type { BillingClient } from "@/lib/billing/client";
import { writeEntitlementCache } from "@/lib/billing/entitlementCache";
import { billingWaitText } from "@/lib/billing/copy";
import { duplicatePurchaseExplanation } from "@/lib/billing/presentation";
import type { BillingExport, BillingPurchaseHistory, BillingStatus, CheckoutIntent, PlanKey } from "@/lib/billing/types";
import { useBillingClient } from "@/lib/billing/useBillingClient";
import { LegalDisclosureSlot } from "@/components/legal/LegalDisclosureSlot";
import { useAuth } from "@/hooks/use-auth";
import { PRICING_HREF, TRACKS_ENTRY } from "@/lib/primary-navigation";
import { purchaseEnabled } from "@/lib/purchase-flag";
import { lifetimePurchaseOpen } from "@/lib/legal/legalDocuments";

type View =
   | { kind: "loading" }
   | { kind: "notConfigured" }
   | { kind: "signIn" }
   | { kind: "unavailable" }
   | { kind: "ready"; status: BillingStatus };

interface Props {
   apiUrl: string | null;
   client?: BillingClient;
   /** Where the browser is sent; a test replaces it. */
   navigate?: (url: string) => void;
}

const linkClass = "inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4";
const buttonLinkClass = "inline-flex min-h-11 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground";
const defaultNavigate = (url: string) => window.location.assign(url);

function formatDate(value: string | null): string | null {
   if (!value) return null;
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return null;
   return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(date);
}

function planName(plan: BillingStatus["plan"]): string {
   if (plan === "annual") return "Annual";
   if (plan === "three_year") return "3-year";
   if (plan === "lifetime") return "Lifetime";
   if (plan === "manual") return "Manual Premium";
   return "No paid plan";
}

function stateText(status: BillingStatus): { title: string; body: string } {
   const activeUntil = formatDate(status.active_until);
   const graceUntil = formatDate(status.grace_until);
   if (status.dispute === "open" && !status.premium) {
      return {
         title: "Payment under review",
         body: "A payment dispute is being reviewed. Premium is not active while the affected grant is paused.",
      };
   }
   if (status.dispute === "lost" && !status.premium && status.state !== "pending" && status.state !== "failed") {
      return {
         title: "Premium has ended",
         body: "The dispute outcome ended this billing grant, so Premium is not active.",
      };
   }
   switch (status.state) {
      case "manual":
         return { title: "Premium is active", body: "InterviewNotes has provided Premium on this account." };
      case "active":
         return {
            title: "Premium is active",
            body: status.cancellation_pending
               ? "Cancellation or renewal-stop recovery is still being confirmed."
               : status.renews && activeUntil
                  ? `Your Annual plan renews automatically. The current paid period ends ${activeUntil}.`
                  : status.plan === "annual" && activeUntil
                     ? `Your paid Annual access runs until ${activeUntil}. No active subscription renews it.`
                     : activeUntil
                        ? `Your paid access ends ${activeUntil}.`
                        : "Your Premium access does not have an end date.",
         };
      case "canceling":
         return {
            title: "Cancellation is scheduled",
            body: status.cancellation_pending
               ? "Cancellation or renewal-stop recovery is still being confirmed."
               : activeUntil
                  ? `Premium stays active until ${activeUntil}. The plan does not renew after that date.`
                  : "Premium stays active until the end of the paid period. The plan does not renew.",
         };
      case "past_due":
         return { title: "A renewal payment needs attention", body: graceUntil ? `The latest renewal payment is not confirmed. Premium stays active during the grace period until ${graceUntil}. If you received a secure payment-update link from the payment provider, use it; never send card details by email.` : "The latest renewal payment is not confirmed. Never send card details by email." };
      case "pending":
         return { title: "A payment is being confirmed", body: "Premium appears here only after InterviewNotes confirms the payment." };
      case "failed":
         return { title: "The payment did not complete", body: "Premium is not active. You can choose a plan again from Pricing." };
      case "expired":
         return { title: "Premium has ended", body: "Your paid access period has ended." };
      case "refunded":
         return {
            title: "Premium has ended",
            body: status.purchase_enabled && purchaseEnabled()
               ? "A processed refund ended this billing grant. You can choose a plan again from Pricing; for refund questions, email support@interviewnotes.io."
               : "A processed refund ended this billing grant. For refund questions, email support@interviewnotes.io; never send card details.",
         };
      default:
         return { title: "Premium is not active", body: status.purchase_enabled ? "This account does not currently include Premium." : "Purchase is not available right now. Nothing is for sale in this environment." };
   }
}

function managementText(status: BillingStatus): string {
   const portalStopped = hasPortalHistory(status) && !status.purchase_enabled;
   if (status.cancellation_pending) return "A cancellation or renewal-stop action is still being confirmed. The subscription may still renew until the payment provider confirms it, so this page does not treat future billing as stopped yet. If this remains pending, email support@interviewnotes.io; never send card details.";
   if (portalStopped) return "Billing management is temporarily stopped. Contact support@interviewnotes.io for cancellation, payment-method or invoice help; never send card details by email. This does not change your current paid access.";
   if (status.plan === "annual" && status.state === "active" && status.renews) {
      return "Cancellation stops the next renewal; Premium stays active to the end of the paid period. The secure billing portal hosts cancellation, payment-method and invoice actions available for this environment.";
   }
   if (status.plan === "annual" && status.state === "canceling") return "The Annual subscription is already set not to renew. You can resume renewal here if it was stopped by mistake. The secure billing portal still hosts invoice history.";
   if (status.plan === "annual" && status.state === "past_due") return "The Annual subscription is in its renewal recovery period. Use the secure billing portal for any payment-method action; never send card details by email.";
   if (status.plan === "three_year" || status.plan === "lifetime") return "This plan is a one-time payment and does not renew, so there is no renewal to cancel. The secure billing portal hosts invoice history.";
   if (status.plan === "manual" && status.premium) return "This Premium grant is managed by InterviewNotes, not by a checkout subscription.";
   return "No active subscription is available to manage.";
}

function hasPortalHistory(status: BillingStatus): boolean {
   return status.source === "stripe" && (status.plan === "annual" || status.plan === "three_year" || status.plan === "lifetime");
}

interface TransitionAction {
   plan: PlanKey;
   intent: CheckoutIntent;
   label: string;
}

function transitionActions(status: BillingStatus): TransitionAction[] {
   if (!status.premium || !status.purchase_enabled || !purchaseEnabled() || status.source !== "stripe" || status.dispute === "open") return [];
   // The Lifetime purchase path stays closed everywhere while its allowance terms are unreadable —
   // the upgrade transition is the same purchase as the pricing-page checkout (design re-check), so it
   // carries the same double gate: the static legal gate AND the server's lifetime_purchase_enabled, with
   // a missing field closed exactly as on Pricing (older backends never open what they cannot know).
   const lifetimeUpgrade: TransitionAction[] = lifetimePurchaseOpen() && status.lifetime_purchase_enabled === true ? [{ plan: "lifetime", intent: "upgrade", label: "Upgrade to Lifetime" }] : [];
   if (status.plan === "annual") {
      return [{ plan: "three_year", intent: "upgrade", label: "Upgrade to 3-year" }, ...lifetimeUpgrade];
   }
   if (status.plan === "three_year" && status.state === "active") {
      return [{ plan: "three_year", intent: "renewal", label: "Renew 3-year access" }, ...lifetimeUpgrade];
   }
   return [];
}

function canResumeAnnual(status: BillingStatus): boolean {
   return status.source === "stripe" && status.plan === "annual" && status.state === "canceling" && status.purchase_enabled && !status.cancellation_pending;
}

function statusBadge(status: BillingStatus): { label: string; variant: "default" | "secondary" | "destructive" | "outline" } {
   if (status.dispute === "open") return { label: "Payment under review", variant: "destructive" };
   if (status.dispute === "lost") return { label: "Dispute lost", variant: "outline" };
   if (status.cancellation_pending) return { label: "Renewal stop pending", variant: "outline" };
   switch (status.state) {
      case "active":
      case "manual":
         return { label: "Active", variant: "secondary" };
      case "canceling":
         return { label: "Cancellation scheduled", variant: "outline" };
      case "past_due":
         return { label: "Payment needs attention", variant: "destructive" };
      case "pending":
         return { label: "Payment confirming", variant: "outline" };
      case "failed":
         return { label: "Payment failed", variant: "destructive" };
      case "expired":
         return { label: "Ended", variant: "outline" };
      case "refunded":
         return { label: "Refunded", variant: "outline" };
      default:
         return { label: "Free", variant: "outline" };
   }
}

function renewalSummary(status: BillingStatus): string {
   if (status.cancellation_pending) return "Renewal stop unconfirmed";
   if (!status.premium) return "None";
   if (status.plan === "annual") {
      if (status.state === "canceling") return "Ends at period close";
      if (status.state === "past_due") return "Recovery period";
      return status.renews ? "Auto-renewing yearly" : "Ends at period close";
   }
   if (status.plan === "three_year" || status.plan === "lifetime") return "One-time payment";
   if (status.plan === "manual") return "Direct grant";
   return "None";
}

function purchaseStatusLabel(status: BillingPurchaseHistory["status"]): string {
   switch (status) {
      case "fulfilled":
         return "Confirmed";
      case "processing":
         return "Confirming";
      case "open":
         return "Open checkout";
      case "creating":
         return "Starting";
      case "expired":
         return "Expired";
      case "failed":
         return "Failed";
   }
}

function actionError(action: "portal" | "export"): string {
   return action === "portal"
      ? "Billing management is temporarily unavailable. This does not say whether a payment completed; try again or contact support."
      : "Billing history is temporarily unavailable. Try again; no payment action was taken.";
}

export function BillingStatusPanel({ apiUrl, client: injected, navigate = defaultNavigate }: Props) {
   const client = useBillingClient(apiUrl, injected);
   const { user } = useAuth();
   const [view, setView] = useState<View>(client ? { kind: "loading" } : { kind: "notConfigured" });
   const [attempt, setAttempt] = useState(0);
   const [wakeNoticeAttempt, setWakeNoticeAttempt] = useState<number | null>(null);
   const [busyAction, setBusyAction] = useState<"portal" | "export" | "history" | "resume" | `checkout-${PlanKey}` | null>(null);
   const [actionMessage, setActionMessage] = useState<string | null>(null);
   const [transitionMessage, setTransitionMessage] = useState<string | null>(null);
   const [historyExport, setHistoryExport] = useState<BillingExport | null>(null);
   const [historyOpen, setHistoryOpen] = useState(false);
   const heading = useRef<HTMLHeadingElement>(null);
   const reload = () => {
      setHistoryExport(null);
      setHistoryOpen(false);
      setView({ kind: "loading" });
      setAttempt((count) => count + 1);
   };

   useEffect(() => {
      if (!client) return;
      let active = true;
      void client.getStatus().then((result) => {
         if (!active) return;
         // This page is the mutation surface for billing, so its fresh server truth is also written to the tab-local
         // entitlement cache the shell badge reads; every other page can then trust the cache until the next visit here.
         if (result.status === "ok") {
            if (user?.email) writeEntitlementCache(user.email, result.data.premium);
            setView({ kind: "ready", status: result.data });
         }
         else if (result.status === "unauthenticated") setView({ kind: "signIn" });
         else setView({ kind: "unavailable" });
      });
      return () => {
         active = false;
      };
   }, [client, attempt, user]);

   useEffect(() => {
      if (view.kind !== "loading") return;
      const loadingAttempt = attempt;
      const timer = window.setTimeout(() => setWakeNoticeAttempt(loadingAttempt), 8_000);
      return () => window.clearTimeout(timer);
   }, [view.kind, attempt]);

   useEffect(() => {
      const changed = (event: StorageEvent) => {
         if (event.key?.includes("auth-token")) reload();
      };
      window.addEventListener("storage", changed);
      return () => window.removeEventListener("storage", changed);
   }, []);

   useEffect(() => {
      // Returning with Back from the hosted portal restores this page as it was left, so unlock it.
      const unlock = (event: PageTransitionEvent) => {
         if (event.persisted) setBusyAction(null);
      };
      window.addEventListener("pageshow", unlock);
      return () => window.removeEventListener("pageshow", unlock);
   }, []);

   useEffect(() => {
      if (view.kind !== "loading") heading.current?.focus();
   }, [view.kind]);

   const openPortal = async () => {
      if (!client || busyAction) return;
      setBusyAction("portal");
      setActionMessage(null);
      const result = await client.startPortal();
      if (result.status === "ok") {
         navigate(result.data.portalUrl);
         return; // navigation is in progress; do not arm a second portal creation
      }
      if (result.status === "notFound") setActionMessage("No Stripe billing history is available to manage for this account.");
      else if (result.status === "unauthenticated") setActionMessage("Sign in again before managing billing. No payment action was taken.");
      else if (result.status === "refused" && result.code === "billing_disabled") setActionMessage("Billing management is temporarily stopped. Contact support@interviewnotes.io; no payment action was taken.");
      else if (result.status === "refused" && result.code === "billing_rate_limited") setActionMessage(`Please wait ${billingWaitText(result.retryAfterSeconds)} before trying again. This request did not open billing management.`);
      else setActionMessage(actionError("portal"));
      setBusyAction(null);
   };

   const startTransition = async (action: TransitionAction) => {
      if (!client || busyAction) return;
      setBusyAction(`checkout-${action.plan}`);
      setTransitionMessage(null);
      const result = await client.startCheckout(action.plan, action.intent);
      if (result.status === "ok") {
         navigate(result.data.checkoutUrl);
         return; // navigation is in progress; do not arm a second checkout
      }
      if (result.status === "unauthenticated") setTransitionMessage("Sign in again before changing billing. No payment action was taken.");
      else if (result.status === "refused" && result.code === "billing_disabled") setTransitionMessage("Purchase is not available right now. No checkout was started.");
      else if (result.status === "refused" && result.code === "transition_not_available") setTransitionMessage("That billing change is not available for this account. Refresh your status before trying again.");
      else if (result.status === "refused" && result.code === "payment_pending") setTransitionMessage("A payment is still being confirmed, so another checkout cannot start yet.");
      else if (result.status === "refused" && result.code === "payment_disputed") setTransitionMessage("A payment dispute is under review, so checkout is unavailable. Contact support@interviewnotes.io; never send card details.");
      else if (result.status === "refused" && result.code === "billing_rate_limited") setTransitionMessage(`Please wait ${billingWaitText(result.retryAfterSeconds)} before trying again. This request did not start checkout.`);
      else if (result.status === "unavailable" && (result.cause === "timeout" || result.cause === "transport")) setTransitionMessage("We could not confirm whether checkout started. Refresh your billing status before trying again.");
      else setTransitionMessage("Checkout is temporarily unavailable. This does not say whether a payment completed; try again or contact support.");
      setBusyAction(null);
   };

   const resumeRenewal = async () => {
      if (!client || busyAction) return;
      setBusyAction("resume");
      setActionMessage(null);
      const result = await client.resumeRenewal();
      if (result.status === "ok") {
         if (user?.email) writeEntitlementCache(user.email, result.data.premium);
         setView({ kind: "ready", status: result.data });
      } else if (result.status === "unauthenticated") setActionMessage("Sign in again before resuming renewal. No billing change was confirmed.");
      else if (result.status === "refused" && result.code === "subscription_not_resumable") setActionMessage("Annual renewal cannot be resumed for this account. Refresh your billing status.");
      else if (result.status === "refused" && result.code === "billing_disabled") setActionMessage("Billing management is temporarily stopped. No renewal change was made.");
      else if (result.status === "refused" && result.code === "billing_rate_limited") setActionMessage(`Please wait ${billingWaitText(result.retryAfterSeconds)} before trying again. This request did not resume renewal.`);
      else setActionMessage("We could not confirm whether Annual renewal resumed. Refresh your billing status before trying again.");
      setBusyAction(null);
   };

   const downloadExport = async () => {
      if (!client || busyAction) return;
      setBusyAction("export");
      setActionMessage(null);
      const result = await client.getExport();
      if (result.status === "ok") {
         setHistoryExport(result.data);
         const blob = new Blob([`${JSON.stringify(result.data, null, 2)}\n`], { type: "application/json" });
         const url = URL.createObjectURL(blob);
         const link = document.createElement("a");
         link.href = url;
         link.download = "interviewnotes-billing-export.json";
         document.body.appendChild(link);
         link.click();
         link.remove();
         window.setTimeout(() => URL.revokeObjectURL(url), 0);
      } else {
         setActionMessage(actionError("export"));
      }
      setBusyAction(null);
   };

   const toggleHistory = async () => {
      if (historyOpen) {
         setHistoryOpen(false);
         return;
      }
      if (historyExport) {
         setHistoryOpen(true);
         return;
      }
      if (!client || busyAction) return;
      setBusyAction("history");
      setActionMessage(null);
      const result = await client.getExport();
      if (result.status === "ok") {
         setHistoryExport(result.data);
         setHistoryOpen(true);
      } else {
         setActionMessage(actionError("export"));
      }
      setBusyAction(null);
   };

   if (view.kind === "notConfigured") return <Shell heading="Billing status is not available" body="Billing status is not set up in this environment." />;
   if (view.kind === "signIn") {
      return <Shell heading="Sign in to see billing" body="Your billing status belongs to your signed-in account." actions={<Link href="/login?redirect=%2Faccount%2Fbilling" className={buttonLinkClass}>Sign in</Link>} />;
   }
   if (view.kind === "unavailable") {
      return <Shell heading="Billing status is temporarily unavailable" body="We could not read your billing status. This does not say whether a payment completed. No payment action was taken or retried." actions={<Button type="button" onClick={reload} className="min-h-11 px-5">Retry</Button>} />;
   }
   if (view.kind === "loading") return <Shell heading="Billing" body={wakeNoticeAttempt === attempt ? "Waking the billing service; the first read can take up to a minute…" : "Reading your billing status…"} live />;

   const status = view.status;
   const state = stateText(status);
   const badge = statusBadge(status);
   const activeUntil = formatDate(status.active_until);
   const graceUntil = formatDate(status.grace_until);
   const transitions = transitionActions(status);
   const supportNeeded = !(hasPortalHistory(status) && !status.purchase_enabled) && (status.state === "refunded" || status.dispute !== null || status.cancellation_pending);
   return (
      <div data-billing-status={status.state} className="flex max-w-3xl flex-col gap-8">
         <header>
            <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">Account</p>
            <h1 ref={heading} tabIndex={-1} className="m-0 mt-3 text-title text-balance outline-none">Billing</h1>
         </header>
         <section aria-labelledby="plan-state" className="rounded-lg border border-border bg-surface p-5">
            <div className="flex flex-wrap items-start justify-between gap-4">
               <div className="min-w-60 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                     <h2 id="plan-state" className="m-0 text-section">{state.title}</h2>
                     <Badge variant={badge.variant}>{badge.label}</Badge>
                  </div>
                  <p className="mt-2 mb-0 text-body text-pretty text-muted-foreground">{state.body}</p>
               </div>
               <dl className="m-0 grid min-w-44 grid-cols-1 gap-2 text-sm sm:grid-cols-2">
                  <div>
                     <dt className="text-muted-foreground">Plan</dt>
                     <dd className="m-0 font-medium text-foreground">{status.plan === "manual" && !status.premium ? "No active paid plan" : planName(status.plan)}</dd>
                  </div>
                  <div>
                     <dt className="text-muted-foreground">Premium</dt>
                     <dd className="m-0 font-medium text-foreground">{status.premium ? "Active" : "Not active"}</dd>
                  </div>
                  <div>
                     <dt className="text-muted-foreground">Access through</dt>
                     <dd className="m-0 font-medium text-foreground">
                        {status.premium
                           ? (status.state === "past_due" && graceUntil ? graceUntil : activeUntil) ?? "No end date"
                           : "—"}
                     </dd>
                  </div>
                  <div>
                     <dt className="text-muted-foreground">Renewal</dt>
                     <dd className="m-0 font-medium text-foreground">{renewalSummary(status)}</dd>
                  </div>
               </dl>
            </div>
         </section>
         {status.state === "past_due" && (
            <section aria-labelledby="payment-recovery" data-payment-recovery="past_due" className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-surface p-5">
               <h2 id="payment-recovery" className="m-0 text-subsection text-foreground">Failed-payment recovery</h2>
               <p className="m-0 text-body text-pretty text-muted-foreground">
                  {hasPortalHistory(status) && status.purchase_enabled
                     ? graceUntil
                        ? `Your access stays available through the grace period ending ${graceUntil}. Open Manage billing below to update your payment method in the hosted portal before the grace period closes.`
                        : "Open Manage billing below to update your payment method in the hosted portal."
                     : graceUntil
                        ? `Your access stays available through the grace period ending ${graceUntil}. Billing management is currently disabled; use Contact billing support below before the grace period closes.`
                        : "Billing management is currently disabled; use Contact billing support below for help updating your payment method."}
               </p>
            </section>
         )}
         {status.state === "pending" && (
            <section aria-labelledby="pending-info" data-payment-recovery="pending" className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
               <h2 id="pending-info" className="m-0 text-subsection text-foreground">Why checkout is paused while confirming</h2>
               <p className="m-0 text-supporting text-pretty text-muted-foreground">{duplicatePurchaseExplanation(status)}</p>
            </section>
         )}
         {status.dispute !== null && (
            <section aria-labelledby="dispute-info" data-payment-dispute={status.dispute} className="flex flex-col gap-2 rounded-lg border border-border bg-surface p-5">
               <h2 id="dispute-info" className="m-0 text-subsection text-foreground">{status.dispute === "open" ? "Payment under review" : "Payment dispute closed"}</h2>
               <p className="m-0 text-supporting text-pretty text-muted-foreground">
                  {status.dispute === "open"
                     ? status.premium
                        ? "A payment dispute is under review. Your current Premium access is shown above, but checkout is unavailable while the dispute is unresolved. For billing help, email support@interviewnotes.io; never send card details."
                        : "The dispute review is unresolved. The affected Premium access is paused and checkout is unavailable until the dispute closes. For billing help, email support@interviewnotes.io; never send card details."
                     : `The dispute closed against this payment, so the related Premium access has ended.${status.purchase_enabled && purchaseEnabled() && status.state !== "pending" ? " You can choose a plan again from Pricing." : ""} For billing questions, email support@interviewnotes.io; never send card details.`}
               </p>
            </section>
         )}
         {transitions.length > 0 && (
            <section aria-labelledby="change-plan" className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
               <h2 id="change-plan" className="m-0 text-section">Upgrade or renew</h2>
               <p className="m-0 text-body text-pretty text-muted-foreground">
                  Upgrades and renewals are separate full-price payments. No proration, credit or plan switch is applied. A 3-year renewal adds 36 months to the end of your paid 3-year access.
               </p>
               <p className="m-0 text-supporting text-pretty text-muted-foreground">{duplicatePurchaseExplanation(status)}</p>
               <div className="flex flex-wrap items-center gap-3">
                  {transitions.map((action) => (
                     <Button key={`${action.intent}-${action.plan}`} type="button" variant={action.intent === "renewal" ? "outline" : "default"} onClick={() => void startTransition(action)} disabled={busyAction !== null} className="min-h-11 px-5">
                        {busyAction === `checkout-${action.plan}` ? "Starting checkout…" : action.label}
                     </Button>
                  ))}
               </div>
               {transitionMessage && <p role="alert" className="m-0 text-supporting text-destructive">{transitionMessage}</p>}
            </section>
         )}
         {transitions.length === 0 && status.premium && (status.plan === "lifetime" || status.plan === "manual") && (
            <div data-duplicate-protection="active" className="rounded-lg border border-border bg-surface px-5 py-4 text-supporting text-muted-foreground">
               {duplicatePurchaseExplanation(status)}
            </div>
         )}
         <section aria-labelledby="manage-billing" data-cancellation-pending={status.cancellation_pending ? "true" : undefined} className="flex flex-col gap-3">
            <h2 id="manage-billing" className="m-0 text-section">Cancellation and billing management</h2>
            <p className="m-0 text-body text-pretty text-muted-foreground">{managementText(status)}</p>
            {/* The cancellation disclosure belongs beside the action it describes (design review). */}
            <LegalDisclosureSlot slot="account_billing_cancellation" />
            <div className="flex flex-wrap items-center gap-3">
               {hasPortalHistory(status) && status.purchase_enabled && (
                  <Button type="button" onClick={() => void openPortal()} disabled={busyAction !== null} className="min-h-11 px-5">
                     {busyAction === "portal" ? "Opening billing…" : "Manage billing"}
                  </Button>
               )}
               {canResumeAnnual(status) && (
                  <Button type="button" variant="outline" onClick={() => void resumeRenewal()} disabled={busyAction !== null} className="min-h-11 px-5">
                     {busyAction === "resume" ? "Resuming renewal…" : "Resume Annual renewal"}
                  </Button>
               )}
               {hasPortalHistory(status) && !status.purchase_enabled && (
                  <a href="mailto:support@interviewnotes.io" className={linkClass}>Contact billing support</a>
               )}
               <Button type="button" variant="outline" onClick={() => void downloadExport()} disabled={busyAction !== null} className="min-h-11 px-5">
                  {busyAction === "export" ? "Preparing export…" : "Download billing history"}
               </Button>
               <Button type="button" variant="outline" onClick={() => void toggleHistory()} disabled={busyAction !== null} aria-expanded={historyOpen} className="min-h-11 px-5">
                  {busyAction === "history" ? "Loading history…" : historyOpen ? "Hide billing history" : "View billing history"}
               </Button>
            </div>
            {actionMessage && <p role="alert" className="m-0 text-supporting text-destructive">{actionMessage}</p>}
            {historyOpen && historyExport ? (
               <div data-billing-history-table className="mt-2 rounded-lg border border-border bg-surface p-4">
                  <p className="m-0 text-supporting font-semibold text-foreground">Account billing history</p>
                  <p className="mt-1 mb-3 text-supporting text-muted-foreground">
                     Local records contain plan, status, dates, and refund/dispute states without card numbers, amounts, or provider IDs. For itemized PDF invoices, open Manage billing when available.
                  </p>
                  {historyExport.purchases.length === 0 ? (
                     <p className="m-0 text-supporting text-muted-foreground">No recorded checkout purchases on this account.</p>
                  ) : (
                     <div className="overflow-x-auto">
                        <table className="w-full min-w-[30rem] border-collapse text-left text-supporting">
                           <thead>
                              <tr className="border-b border-border">
                                 <th scope="col" className="py-2 pr-3 font-semibold text-foreground">Plan</th>
                                 <th scope="col" className="py-2 pr-3 font-semibold text-foreground">Status</th>
                                 <th scope="col" className="py-2 pr-3 font-semibold text-foreground">Paid</th>
                                 <th scope="col" className="py-2 pr-3 font-semibold text-foreground">Access until</th>
                                 <th scope="col" className="py-2 font-semibold text-foreground">Refund / Dispute</th>
                              </tr>
                           </thead>
                           <tbody>
                              {historyExport.purchases.map((row, idx) => (
                                 <tr key={`${row.plan}-${row.created_at ?? idx}`} className="border-b border-border/60 last:border-b-0">
                                    <th scope="row" className="py-2 pr-3 font-medium text-foreground">{planName(row.plan)}</th>
                                    <td className="py-2 pr-3 text-muted-foreground">{purchaseStatusLabel(row.status)}</td>
                                    <td className="py-2 pr-3 text-muted-foreground">{formatDate(row.paid_at) ?? "—"}</td>
                                    <td className="py-2 pr-3 text-muted-foreground">
                                       {formatDate(row.access_until) ??
                                          (row.plan === "lifetime" && row.status === "fulfilled" && row.refund_state !== "full"
                                             ? "Permanent"
                                             : "—")}
                                    </td>
                                    <td className="py-2 text-muted-foreground">
                                       {[
                                          row.refund_state !== "none" ? `Refund: ${row.refund_state}` : null,
                                          row.dispute_state !== "none" ? `Dispute: ${row.dispute_state}` : null,
                                       ]
                                          .filter(Boolean)
                                          .join(" · ") || "None"}
                                    </td>
                                 </tr>
                              ))}
                           </tbody>
                        </table>
                     </div>
                  )}
                  {historyExport.purchases.some((row) => row.refund_state !== "none" || row.dispute_state !== "none") && (
                     <p data-billing-support-guidance className="mt-3 mb-0 text-supporting text-muted-foreground">
                        Refund and dispute entries are server-verified billing evidence, not actions to reverse here. For refund, dispute or renewal questions, email support@interviewnotes.io; never include card details.
                     </p>
                  )}
               </div>
            ) : null}
            <p className="m-0 text-supporting text-muted-foreground">InterviewNotes never shows or stores card numbers here. The billing history export contains no card, payment-method, Stripe object ID, email, name, address or amount.</p>
         </section>
         <div className="flex flex-wrap items-center gap-4">
            {status.premium && <Link href={TRACKS_ENTRY} className={buttonLinkClass}>Continue reading</Link>}
            {!status.premium && status.dispute !== "open" && status.purchase_enabled && purchaseEnabled() && <Link href={PRICING_HREF} className={buttonLinkClass}>See plans</Link>}
            {supportNeeded && <a href="mailto:support@interviewnotes.io" className={linkClass}>Contact billing support</a>}
            <Button type="button" variant="outline" onClick={reload} className="min-h-11 px-5">Refresh status</Button>
            <Link href={PRICING_HREF} className={linkClass}>Pricing</Link>
         </div>
         <div className="border-t border-border pt-4">
            <Disclosure title="How renewals, cancellation, upgrades, and support work" compact level="h2">
               <dl className="m-0 grid gap-3 pb-4 text-supporting text-muted-foreground">
                  <div>
                     <dt className="font-semibold text-foreground">Access duration & renewal</dt>
                     <dd className="m-0 mt-1">Annual ($50 USD/year) bills each year until canceled; 3-year ($100 USD, 36 months) and Lifetime ($150 USD, permanent) are single payments without renewal.</dd>
                  </div>
                  <div>
                     <dt className="font-semibold text-foreground">Upgrades & duplicate purchases</dt>
                     <dd className="m-0 mt-1">Plan upgrades and 3-year extensions are billed at full price from this page without proration or credit. Pricing blocks overlapping purchases while an account already has active or pending access.</dd>
                  </div>
                  <div>
                     <dt className="font-semibold text-foreground">Billing &amp; refund inquiries</dt>
                     <dd className="m-0 mt-1">For billing or refund inquiries, email support@interviewnotes.io (never include card numbers).</dd>
                  </div>
               </dl>
            </Disclosure>
         </div>
      </div>
   );
}

function Shell({ heading, body, actions, live = false }: { heading: string; body: string; actions?: ReactNode; live?: boolean }) {
   return (
      <div className="flex max-w-2xl flex-col gap-4">
         <header>
            <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">Account</p>
            <h1 className="m-0 mt-3 text-title text-balance">{heading}</h1>
         </header>
         <p role={live ? "status" : undefined} aria-live={live ? "polite" : undefined} className="m-0 text-body text-pretty text-muted-foreground">{body}</p>
         {actions && <div className="flex flex-wrap items-center gap-4">{actions}</div>}
      </div>
   );
}
