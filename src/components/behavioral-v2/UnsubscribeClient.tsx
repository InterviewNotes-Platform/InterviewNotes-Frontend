"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { createBehavioralClient } from "@/lib/behavioral-v2/client";
import { PREPARE_BEHAVIORAL_HREF } from "@/app/prepare/behavioral/href";

type State = "ready" | "pending" | "success" | "invalid" | "unavailable";

/**
 * Public tokenized unsubscribe confirmation. The click is deliberate: the page does not POST on load, so a mail
 * scanner or prefetch cannot opt the owner out. The token stays only in this in-flight request and is never stored.
 */
export function UnsubscribeClient({ token, apiUrl }: { token: string | null; apiUrl: string | null }) {
   const [state, setState] = useState<State>(token ? "ready" : "invalid");
   const client = useMemo(() => {
      if (!apiUrl) return null;
      return createBehavioralClient({ baseUrl: apiUrl, getAccessToken: async () => null });
   }, [apiUrl]);

   const unsubscribe = async () => {
      if (!token || !client) {
         setState("unavailable");
         return;
      }
      setState("pending");
      const result = await client.unsubscribeEmail(token);
      if (result.status === "ok") setState("success");
      else if (result.status === "invalid") setState("invalid");
      else setState("unavailable");
   };

   return (
      <section className="mx-auto max-w-xl rounded-2xl border border-border bg-card p-6 shadow-sm md:p-8" aria-labelledby="email-unsubscribe-title">
         <div className="space-y-3 text-center">
            <p className="text-muted-foreground text-sm">InterviewNotes</p>
            <h1 id="email-unsubscribe-title" className="text-h3 font-semibold">
               Weekly check-in email
            </h1>
            {state === "success" ? (
               <div className="space-y-5 pt-2">
                  <p className="text-body">You are unsubscribed from weekly check-in email.</p>
                  <p className="text-muted-foreground text-sm">Your in-app check-in and saved preparation data are unchanged.</p>
                  <Button asChild variant="outline">
                     <Link href={PREPARE_BEHAVIORAL_HREF}>Open Behavioral preparation</Link>
                  </Button>
               </div>
            ) : state === "invalid" ? (
               <div className="space-y-5 pt-2">
                  <p className="text-body">This unsubscribe link is invalid or incomplete.</p>
                  <p className="text-muted-foreground text-sm">You can change email notification preferences inside Behavioral preparation.</p>
                  <Button asChild variant="outline">
                     <Link href={PREPARE_BEHAVIORAL_HREF}>Open Behavioral preparation</Link>
                  </Button>
               </div>
            ) : (
               <div className="space-y-5 pt-2">
                  <p className="text-body">Stop weekly check-in email notifications?</p>
                  <p className="text-muted-foreground text-sm">This only changes the email preference. It does not delete your check-in, experiences or facts.</p>
                  {state === "unavailable" ? (
                     <p role="alert" className="rounded-lg border border-destructive/40 p-3 text-sm">
                        The preference could not be updated right now. Try again later.
                     </p>
                  ) : null}
                  <div className="flex flex-wrap justify-center gap-2">
                     <Button type="button" disabled={state === "pending" || !client} onClick={() => void unsubscribe()}>
                        {state === "pending" ? "Unsubscribing…" : "Unsubscribe"}
                     </Button>
                     <Button asChild variant="outline">
                        <Link href={PREPARE_BEHAVIORAL_HREF}>Keep email notifications</Link>
                     </Button>
                  </div>
               </div>
            )}
         </div>
      </section>
   );
}
