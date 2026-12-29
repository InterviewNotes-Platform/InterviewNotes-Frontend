"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/hooks/use-auth";
import { useSignOut } from "@/hooks/use-sign-out";
import { createBillingClient } from "@/lib/billing/client";
import { practiceEnabled } from "@/lib/practice-flag";
import type { BillingStatus } from "@/lib/billing/types";
import { createPrepClient } from "@/lib/prep/client";
import { createClient } from "@/lib/supabase/client";

async function sessionToken(): Promise<string | null> {
   const { data } = await createClient().auth.getSession();
   return data.session?.access_token ?? null;
}

/**
 * The account page's panel (owner-chosen design "Account A", 24 Dec 2026): one list of rows in
 * groups. Every read is its own row with its own failure and retry — a failed row never blanks
 * the page. The Problem practice AI row is absent on purpose: no consent read endpoint exists
 * for it today, and the row would have to guess. Account deletion is not rendered: there is no
 * endpoint, and its wording is an owner policy decision.
 */

type Row<T> =
   | { state: "loading" }
   | { state: "failed" }
   | { state: "ok"; value: T };

type MeRead = { email: string | null };
type ConsentRead = { accepted: boolean; accepted_at: string | null };

const PLAN_NAMES: Record<string, string> = {
   annual: "Annual",
   three_year: "3-year",
   lifetime: "Lifetime",
   manual: "Premium",
};

function useRow<T>(read: (() => Promise<T | null>) | null, deps: readonly unknown[]): Row<T> & { retry: () => void } {
   const [row, setRow] = useState<Row<T>>({ state: "loading" });
   const [round, setRound] = useState(0);
   const retry = useCallback(() => {
      setRow({ state: "loading" });
      setRound((value) => value + 1);
   }, []);
   useEffect(() => {
      if (!read) return;
      let current = true;
      void read().then((value) => {
         if (!current) return;
         setRow(value === null ? { state: "failed" } : { state: "ok", value });
      });
      return () => {
         current = false;
      };
      // eslint-disable-next-line react-hooks/exhaustive-deps
   }, [round, read !== null, ...deps]);
   return { ...row, retry };
}

const GROUP_LABEL = "m-0 text-supporting font-medium uppercase tracking-wider text-muted-foreground";
const ROW_CLASS = "flex min-h-16 flex-wrap items-center gap-x-4 gap-y-1 py-2";
const ROW_NAME = "text-body font-semibold text-foreground";
const ROW_LINE = "text-supporting text-muted-foreground";

function RowFailure({ what, onRetry }: { what: string; onRetry: () => void }) {
   return (
      <div className={ROW_CLASS}>
         <p className="m-0 flex-1 text-body text-muted-foreground">{what} could not be loaded just now.</p>
         <Button type="button" variant="outline" className="min-h-11" onClick={onRetry}>
            Try again
         </Button>
      </div>
   );
}

function downloadJson(data: unknown, filename: string) {
   const blob = new Blob([`${JSON.stringify(data, null, 2)}\n`], { type: "application/json" });
   const url = URL.createObjectURL(blob);
   const link = document.createElement("a");
   link.href = url;
   link.download = filename;
   link.click();
   URL.revokeObjectURL(url);
}

export function AccountPanel({ apiUrl }: { apiUrl: string | null }) {
   const { user, loading } = useAuth();
   const signOut = useSignOut();
   const router = useRouter();
   const signedOut = !loading && !user;

   useEffect(() => {
      if (signedOut) router.replace("/login?redirect=%2Faccount");
   }, [signedOut, router]);

   const billing = useMemo(
      () => (apiUrl && user ? createBillingClient({ baseUrl: apiUrl, getAccessToken: sessionToken }) : null),
      [apiUrl, user],
   );
   const prep = useMemo(
      () => (apiUrl && user ? createPrepClient({ baseUrl: apiUrl, getAccessToken: sessionToken }) : null),
      [apiUrl, user],
   );

   const meRead = useCallback(async (): Promise<MeRead | null> => {
      if (!apiUrl) return null;
      const token = await sessionToken().catch(() => null);
      if (!token) return null;
      try {
         const response = await fetch(`${apiUrl.replace(/\/$/, "")}/auth/me`, { headers: { Authorization: `Bearer ${token}` } });
         if (!response.ok) return null;
         const body = (await response.json()) as { email?: unknown };
         return { email: typeof body.email === "string" ? body.email : null };
      } catch {
         return null;
      }
   }, [apiUrl]);

   const me = useRow(user ? meRead : null, [meRead]);
   // A signed-in learner with no API URL gets the row's failure state, never a spinner that outlives
   // the truth: the reads fail fast when their client cannot exist. While signed out the rows stay
   // pending for the redirect, as before.
   const planRow = useRow(
      user
          ? async (): Promise<BillingStatus | null> => {
               if (!billing) return null;
               const result = await billing.getStatus();
               return result.status === "ok" ? result.data : null;
            }
          : null,
      [billing, user],
   );
   const consentRow = useRow(
      user
          ? async (): Promise<ConsentRead | null> => {
               if (!prep) return null;
               const result = await prep.consentStatus();
               return result.status === "ok" ? { accepted: result.data.accepted, accepted_at: result.data.accepted_at } : null;
            }
          : null,
      [prep, user],
   );

   const [confirmingWithdraw, setConfirmingWithdraw] = useState(false);
   const [withdrawing, setWithdrawing] = useState(false);
   const [withdrawError, setWithdrawError] = useState(false);
   const confirmRef = useRef<HTMLButtonElement>(null);

   useEffect(() => {
      if (confirmingWithdraw) confirmRef.current?.focus();
   }, [confirmingWithdraw]);

   const withdraw = async () => {
      if (!prep) return;
      setWithdrawing(true);
      setWithdrawError(false);
      const result = await prep.withdrawConsent();
      setWithdrawing(false);
      if (result.status === "ok") {
         setConfirmingWithdraw(false);
         consentRow.retry();
      } else {
         setWithdrawError(true);
      }
   };

   const [downloadError, setDownloadError] = useState<string | null>(null);
   const download = async (which: "prep" | "billing") => {
      setDownloadError(null);
      if (which === "prep" && !prep) {
         setDownloadError("prep");
         return;
      }
      if (which === "billing" && !billing) {
         setDownloadError("billing");
         return;
      }
      if (which === "prep" && prep) {
         const result = await prep.exportJson();
         if (result.status === "ok") downloadJson(result.data, "interviewnotes-behavioral-export.json");
         else setDownloadError("prep");
      }
      if (which === "billing" && billing) {
         const result = await billing.getExport();
         if (result.status === "ok") downloadJson(result.data, "interviewnotes-billing-export.json");
         else setDownloadError("billing");
      }
   };

   if (signedOut) return null;
   if (loading || !user) return <div className="py-12" />;

   const plan = planRow.state === "ok" ? planRow.value : null;
   // The server's `premium` flag is the entitlement truth: it already knows manual grants, grace and
   // lapse, which a client-side plan/state list cannot (a manual grant is no plan key at all).
   const paid = planRow.state === "ok" && planRow.value.premium;

   return (
      <div className="grid gap-8">
         <section aria-label="Profile">
            <p className={GROUP_LABEL}>Profile</p>
            {me.state === "failed" ? (
               <RowFailure what="Your profile" onRetry={me.retry} />
            ) : (
               <div className={ROW_CLASS}>
                  <div className="min-w-0 flex-1">
                     <p className={`m-0 ${ROW_NAME}`}>Signed in with Google</p>
                     <p className={`m-0 truncate ${ROW_LINE}`}>{me.state === "ok" ? (me.value.email ?? user.email ?? "") : (user.email ?? "")}</p>
                  </div>
                  <Button type="button" variant="outline" className="min-h-11" onClick={() => void signOut()}>
                     Log out
                  </Button>
               </div>
            )}
         </section>

         <section aria-label="Plan">
            <p className={GROUP_LABEL}>Plan</p>
            {planRow.state === "failed" ? (
               <RowFailure what="Your plan" onRetry={planRow.retry} />
            ) : planRow.state === "loading" ? (
               // No plan name and no action while the read is out: a paying member must never be
               // told "Free", even for the seconds a cold backend takes.
               <div className={ROW_CLASS}>
                  <div className="min-w-0 flex-1">
                     <p className={`m-0 ${ROW_NAME}`}>…</p>
                     <p className={`m-0 ${ROW_LINE}`}>Reading your plan</p>
                  </div>
               </div>
            ) : (
               <div className={ROW_CLASS}>
                  <div className="min-w-0 flex-1">
                     <p className={`m-0 ${ROW_NAME}`}>{paid ? (plan?.plan ? (PLAN_NAMES[plan.plan] ?? "Premium") : "Premium") : "Free"}</p>
                     <p className={`m-0 ${ROW_LINE}`}>{paid ? "Premium membership" : "Free Lessons and their quizzes"}</p>
                  </div>
                  {paid ? (
                     <Button asChild variant="outline" className="min-h-11">
                        <Link href="/account/billing" prefetch={false}>
                           Billing
                        </Link>
                     </Button>
                  ) : (
                     <Button asChild variant="outline" className="min-h-11">
                        <Link href="/pricing" prefetch={false}>
                           See plans
                        </Link>
                     </Button>
                  )}
               </div>
            )}
         </section>

         <section aria-label="AI features">
            <p className={GROUP_LABEL}>AI features</p>
            {consentRow.state === "failed" ? (
               <RowFailure what="Your AI choices" onRetry={consentRow.retry} />
            ) : (
               <div className={ROW_CLASS}>
                  <div className="min-w-0 flex-1">
                     <p className={`m-0 ${ROW_NAME}`}>Behavioral answers: Draft and Review</p>
                     <p className={`m-0 ${ROW_LINE}`}>
                        {consentRow.state !== "ok" ? (
                           "…"
                        ) : consentRow.value.accepted ? (
                           <>Accepted {consentRow.value.accepted_at ? new Date(consentRow.value.accepted_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" }) : ""}</>
                        ) : (
                           <>
                              You&rsquo;re asked the first time you use it ·{" "}
                              <Link href="/how-ai-works" prefetch={false} className="font-medium text-foreground underline underline-offset-4">
                                 How AI works
                              </Link>
                           </>
                        )}
                     </p>
                  </div>
                  {consentRow.state === "ok" && consentRow.value.accepted && !confirmingWithdraw ? (
                     <Button type="button" variant="outline" className="min-h-11" onClick={() => setConfirmingWithdraw(true)}>
                        Withdraw
                     </Button>
                  ) : null}
               </div>
            )}
            {confirmingWithdraw ? (
               <div role="group" aria-label="Confirm withdrawal" className="mt-2 rounded-md border border-border bg-surface p-4">
                  <p className="m-0 text-body text-foreground">Withdraw consent for Behavioral Draft and Review? Your saved answers stay. Draft and Review stop until you accept again.</p>
                  {withdrawError ? <p className="m-0 mt-2 text-supporting text-destructive">The withdrawal could not be saved just now. Try again.</p> : null}
                  <div className="mt-3 flex flex-wrap gap-3">
                     <Button type="button" variant="outline" className="min-h-11" ref={confirmRef} onClick={() => setConfirmingWithdraw(false)} disabled={withdrawing}>
                        Keep consent
                     </Button>
                     <Button type="button" variant="destructive" className="min-h-11" onClick={() => void withdraw()} disabled={withdrawing}>
                        {withdrawing ? "Withdrawing…" : "Withdraw consent"}
                     </Button>
                  </div>
               </div>
            ) : null}
         </section>

         <section aria-label="Your data">
            <p className={GROUP_LABEL}>Your data</p>
            <div className={ROW_CLASS}>
               <div className="min-w-0 flex-1">
                  <p className={`m-0 ${ROW_NAME}`}>Behavioral answers and stories</p>
               </div>
               <Button type="button" variant="outline" className="min-h-11" onClick={() => void download("prep")}>
                  Download
               </Button>
            </div>
            {downloadError === "prep" ? <p className="m-0 text-supporting text-destructive">The download could not be prepared just now. Try again.</p> : null}
            <div className={ROW_CLASS}>
               <div className="min-w-0 flex-1">
                  <p className={`m-0 ${ROW_NAME}`}>Billing records</p>
               </div>
               <Button type="button" variant="outline" className="min-h-11" onClick={() => void download("billing")}>
                  Download
               </Button>
            </div>
            {downloadError === "billing" ? <p className="m-0 text-supporting text-destructive">The download could not be prepared just now. Try again.</p> : null}
            {practiceEnabled() ? (
               <div className={ROW_CLASS}>
                  <div className="min-w-0 flex-1">
                     <p className={`m-0 ${ROW_NAME}`}>Practice history</p>
                     <p className={`m-0 ${ROW_LINE}`}>Where you can delete an attempt</p>
                  </div>
                  <Button asChild variant="outline" className="min-h-11">
                     <Link href="/practice/history" prefetch={false}>
                        Open
                     </Link>
                  </Button>
               </div>
            ) : null}
         </section>
      </div>
   );
}
