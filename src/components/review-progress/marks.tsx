

/* Field-notebook marks. Own review is square; final feedback is circular blue-neutral. Neither implies a score,
   and forward/back movement intentionally looks the same. */
export function OwnMark({ mark, className = "h-3.5 w-3.5" }: { mark: "met" | "partly" | "not_yet" | null | undefined; className?: string }) {
   const label = mark === "met" ? "Met" : mark === "partly" ? "Partly" : mark === "not_yet" ? "Not yet" : "No own review";
   return (
      <svg viewBox="0 0 16 16" role="img" aria-label={label} className={className}>
         <title>{label}</title>
         {mark === "met" ? <rect x="3" y="3" width="10" height="10" fill="currentColor" /> : null}
         {mark === "partly" ? (
            <>
               <rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" />
               <path d="M3 3L13 13" stroke="currentColor" strokeWidth="1.8" />
            </>
         ) : null}
         {mark === "not_yet" ? <rect x="3" y="3" width="10" height="10" fill="none" stroke="currentColor" strokeWidth="1.8" /> : null}
         {mark == null ? <rect x="4" y="4" width="8" height="8" fill="none" stroke="currentColor" strokeWidth="1.4" strokeDasharray="2 2" opacity="0.45" /> : null}
      </svg>
   );
}

export function FeedbackStatusMark({ status, className = "h-3.5 w-3.5" }: { status: "assessed" | "ambiguous" | "unassessable" | "missing" | null | undefined; className?: string }) {
   const label = status === "assessed" ? "Written feedback assessed" : status === "ambiguous" ? "Written feedback unclear" : status === "unassessable" ? "Written feedback could not assess" : "No written feedback";
   return (
      <svg viewBox="0 0 16 16" role="img" aria-label={label} className={className}>
         <title>{label}</title>
         {status === "assessed" ? <circle cx="8" cy="8" r="5" fill="currentColor" opacity="0.72" /> : null}
         {status === "ambiguous" ? <circle cx="8" cy="8" r="5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeDasharray="2 2" /> : null}
         {status === "unassessable" ? <path d="M4 8h8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /> : null}
         {status == null || status === "missing" ? <circle cx="8" cy="8" r="4" fill="none" stroke="currentColor" strokeWidth="1.4" opacity="0.45" /> : null}
      </svg>
   );
}

export function markWords(mark: "met" | "partly" | "not_yet" | null | undefined): string {
   return mark === "met" ? "Met" : mark === "partly" ? "Partly" : mark === "not_yet" ? "Not yet" : "No own review";
}

export function feedbackWords(status: "assessed" | "ambiguous" | "unassessable" | "missing" | null | undefined): string {
   return status === "assessed" ? "Assessed" : status === "ambiguous" ? "Unclear" : status === "unassessable" ? "Could not assess" : "No written feedback";
}
