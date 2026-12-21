import { X, Check, AlertTriangle } from "lucide-react";
import { cn } from "@/lib/utils";

interface MisconceptionCalloutProps {
   /** The belief learners actually hold — never a strawman (FE-3L §5.2). Rendered markdown. */
   tempting: React.ReactNode;
   /** What actually happens. Rendered markdown. */
   actual: React.ReactNode;
   className?: string;
}

/**
 * The N2 "Common misunderstanding" callout (approved FE-3L §5.2, artifact
 * refresh-premium-performance/design-approved-2026-12-21-fe3l/fe3l-lesson-extension.html):
 * two labelled halves — "It's tempting to think" and "What actually happens" — side by side,
 * stacked below 640 px, warning-ink left border on a raised surface. The icons are decorative;
 * every state is carried by the text labels.
 */
export function MisconceptionCallout({ tempting, actual, className }: MisconceptionCalloutProps) {
   return (
      <aside
         role="note"
         aria-label="Common misunderstanding"
         className={cn(
            "my-6 overflow-hidden rounded-xl border border-border bg-[var(--raised)]",
            "border-l-4 border-l-[var(--warning-ink)]",
            "grid grid-cols-1 min-[640px]:grid-cols-2",
            className,
         )}
      >
         <div className="col-span-full flex items-center gap-2 px-4 pt-3 text-xs font-bold uppercase tracking-wider text-[var(--warning-ink)]">
            <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
            Common misunderstanding
         </div>
         <div className="px-4 pb-4 pt-2">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
               <X aria-hidden="true" className="h-3.5 w-3.5" />
               It&rsquo;s tempting to think
            </div>
            <div className="text-sm leading-relaxed text-foreground [&_p:last-child]:mb-0">{tempting}</div>
         </div>
         <div className="border-t border-dashed border-border px-4 pb-4 pt-2 min-[640px]:border-l min-[640px]:border-t-0">
            <div className="mb-1 flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[var(--success-ink)]">
               <Check aria-hidden="true" className="h-3.5 w-3.5" />
               What actually happens
            </div>
            <div className="text-sm leading-relaxed text-foreground [&_p:last-child]:mb-0">{actual}</div>
         </div>
      </aside>
   );
}
