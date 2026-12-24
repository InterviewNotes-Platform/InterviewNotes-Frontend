"use client";

import { Button } from "@/components/ui/button";

/* The support address is assembled client-side, as on the 404 page: no server-rendered prop carries
   a production-origin contact string into serialized payloads. */
const SUPPORT_INBOX = "support@interviewnotes.io";

export function HelpContactCard() {
   return (
      <div className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
         <h2 className="m-0 text-body font-bold text-foreground">Still stuck?</h2>
         <p className="m-0 mt-2 text-body text-foreground">Email us and include the page address if it&rsquo;s about something on the site.</p>
         <p className="m-0 mt-3 select-all font-mono text-body text-foreground">{SUPPORT_INBOX}</p>
         <Button asChild className="mt-4 min-h-11">
            <a href={`mailto:${SUPPORT_INBOX}`}>Email support</a>
         </Button>
      </div>
   );
}
