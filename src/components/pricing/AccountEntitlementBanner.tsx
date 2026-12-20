"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import type { BillingClient } from "@/lib/billing/client";
import { duplicatePurchaseExplanation } from "@/lib/billing/presentation";
import type { BillingStatus } from "@/lib/billing/types";
import { useBillingClient } from "@/lib/billing/useBillingClient";
import { TRACKS_ENTRY } from "@/lib/primary-navigation";

type BannerState =
   | { kind: "idle" }
   | { kind: "signedOut" }
   | { kind: "unavailable" }
   | { kind: "ready"; status: BillingStatus };

interface Props {
   apiUrl: string | null;
   client?: BillingClient;
   /** Route to return to after sign-in (defaults to `/pricing`). */
   signInRedirect?: string;
}

function formatDate(value: string | null): string | null {
   if (!value) return null;
   const date = new Date(value);
   if (Number.isNaN(date.getTime())) return null;
   return new Intl.DateTimeFormat("en", { dateStyle: "long", timeZone: "UTC" }).format(date);
}

function planLabel(status: BillingStatus): string {
   if (status.plan === "annual") return "Annual";
   if (status.plan === "three_year") return "3-year";
   if (status.plan === "lifetime") return "Lifetime";
   if (status.plan === "manual" && status.premium) return "Manual Premium";
   return "Free";
}

/**
 * Authenticated account entitlement banner for interactive Premium pages.
 * Clearly differentiates Free vs. existing Premium accounts, explains why duplicate
 * purchases are blocked, and routes existing Premium members to `/account/billing`.
 */
export function AccountEntitlementBanner({ apiUrl, client: injected, signInRedirect = "/pricing" }: Props) {
   const client = useBillingClient(apiUrl, injected);
   const [state, setState] = useState<BannerState>({ kind: "idle" });

   useEffect(() => {
      if (!client) return;
      let active = true;
      void client.getStatus().then((result) => {
         if (!active) return;
         if (result.status === "ok") setState({ kind: "ready", status: result.data });
         else if (result.status === "unauthenticated") setState({ kind: "signedOut" });
         else setState({ kind: "unavailable" });
      });
      return () => {
         active = false;
      };
   }, [client]);

   if (state.kind === "idle" || state.kind === "unavailable") return null;

   if (state.kind === "signedOut") {
      return (
         <section aria-label="Account status" data-account-entitlement="signed-out" className="rounded-lg border border-border bg-surface px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
               <div>
                  <p className="m-0 text-supporting font-semibold text-foreground">Browsing as a guest</p>
                  <p className="mt-1 mb-0 text-supporting text-muted-foreground">
                     Sign in to check whether your account already has Premium or to manage existing billing.
                  </p>
               </div>
               <Link
                  href={`/login?redirect=${encodeURIComponent(signInRedirect)}`}
                  className="inline-flex min-h-11 items-center rounded-md border border-border bg-background px-4 text-sm font-medium text-foreground transition-micro hover:bg-accent"
               >
                  Sign in
               </Link>
            </div>
         </section>
      );
   }

   const { status } = state;
   const activeUntil = formatDate(status.active_until);
   const graceUntil = formatDate(status.grace_until);

   if (status.premium || status.state === "pending") {
      return (
         <section aria-label="Current Premium status" data-account-entitlement={status.state} className="rounded-lg border border-border bg-surface px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
               <div className="max-w-2xl">
                  <div className="flex flex-wrap items-center gap-2">
                     <Badge variant={status.state === "past_due" || status.dispute === "open" ? "destructive" : "secondary"}>
                        {status.state === "pending"
                           ? "Payment confirming"
                           : status.dispute === "open"
                              ? "Payment under review"
                              : status.cancellation_pending
                                 ? "Renewal stop pending"
                                 : status.state === "past_due"
                                    ? "Renewal payment needs attention"
                                    : status.state === "canceling"
                                       ? "Cancellation scheduled"
                                       : `${planLabel(status)} · Active`}
                     </Badge>
                     {status.state === "past_due" ? (
                        <span className="text-supporting text-muted-foreground">
                           {graceUntil ? `Grace access until ${graceUntil}` : "Grace period active"}
                        </span>
                     ) : activeUntil ? (
                        <span className="text-supporting text-muted-foreground">
                           {status.renews ? `Current period ends ${activeUntil}` : `Active until ${activeUntil}`}
                        </span>
                     ) : status.premium ? (
                        <span className="text-supporting text-muted-foreground">No end date</span>
                     ) : null}
                  </div>
                  <p className="mt-2 mb-0 text-body text-pretty text-foreground">
                     {status.dispute === "open"
                        ? "A payment dispute is under review. Checkout is unavailable while it is unresolved; Account Billing shows the current access state."
                        : status.cancellation_pending
                           ? "Cancellation or renewal-stop recovery is still being confirmed. The subscription may still renew until confirmation."
                           : duplicatePurchaseExplanation(status)}
                  </p>
                  {status.state === "past_due" ? (
                     <p className="mt-1 mb-0 text-supporting text-destructive">
                        {graceUntil
                           ? `Grace period runs until ${graceUntil}. Update your payment method in Account Billing.`
                           : "Your renewal payment needs attention. Update your payment method in Account Billing."}
                     </p>
                  ) : null}
               </div>
               <div className="flex flex-wrap items-center gap-3">
                  <Link
                     href="/account/billing"
                     className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-micro hover:opacity-90"
                  >
                     Manage in Account Billing
                  </Link>
                  {status.premium ? (
                     <Link
                        href={TRACKS_ENTRY}
                        className="inline-flex min-h-11 items-center text-supporting font-medium text-foreground underline underline-offset-4"
                     >
                        Continue reading
                     </Link>
                  ) : null}
               </div>
            </div>
         </section>
      );
   }

   return (
      <section aria-label="Current account plan" data-account-entitlement="free" className="rounded-lg border border-border bg-surface px-5 py-4">
         <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="max-w-2xl">
               <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline">Current plan: Free</Badge>
                  {status.state === "failed" ? <Badge variant="destructive">Previous payment did not complete</Badge> : null}
                  {status.state === "expired" && status.dispute === null ? <Badge variant="outline">Previous access ended</Badge> : null}
                  {status.state === "refunded" ? <Badge variant="outline">Previous grant refunded</Badge> : null}
                  {status.dispute === "open" ? <Badge variant="destructive">Payment under review</Badge> : null}
                  {status.dispute === "lost" ? <Badge variant="outline">Payment dispute closed</Badge> : null}
               </div>
               <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                  {status.dispute === "open"
                     ? "A payment dispute is under review. The affected Premium access is paused and checkout is unavailable while the review is unresolved."
                     : status.dispute === "lost"
                        ? "A payment dispute closed against the related payment, so that Premium access has ended. You can choose a plan again when purchasing is open."
                        : "Your account has Free access to all published content not marked Premium. Choose any plan below when purchasing is open."}
               </p>
            </div>
            <Link
               href="/account/billing"
               className="inline-flex min-h-11 items-center text-supporting font-medium text-foreground underline underline-offset-4"
            >
               Account Billing
            </Link>
         </div>
      </section>
   );
}
