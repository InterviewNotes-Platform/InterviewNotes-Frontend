"use client";

import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { PANEL } from "./ui";

export function PremiumBadge({ compact = false }: { compact?: boolean }) {
   return (
      <Badge variant="outline" className={`border-premium/30 bg-gold/15 text-premium ${compact ? "px-1.5 py-0 text-[10px] font-medium" : "text-xs font-medium"}`}>
         Premium
      </Badge>
   );
}

export function PricingLink({ label = "View plans" }: { label?: string }) {
   return (
      <Link href="/pricing" className="font-medium underline underline-offset-4">
         {label}
      </Link>
   );
}

/** Calm inline notice for a Premium-only capability that returned `ai_not_entitled` on background load (never a red error alert). */
export function EntitlementNotice({ message }: { message: string }) {
   return (
      <p className="rounded-lg border border-border bg-muted/40 p-3 text-sm text-muted-foreground">
         {message}{" "}
         <PricingLink />.
      </p>
   );
}

/** Calm panel when an entire Premium tab is opened by a Free user. */
export function PremiumLockedPanel({ title, description }: { title: string; description: string }) {
   return (
      <section className={`${PANEL} space-y-3`} aria-label={`${title} requires Premium`}>
         <div className="flex flex-wrap items-center gap-2">
            <h3 className="text-h4 font-semibold">{title}</h3>
            <PremiumBadge />
         </div>
         <p className="text-muted-foreground max-w-2xl text-sm">{description}</p>
         <p className="text-sm">
            <PricingLink label="Compare Free and Premium plans" />
         </p>
      </section>
   );
}
