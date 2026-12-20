import { cn } from "@/lib/utils";

/** Floored, so 100% is only ever a finished set. */
export const percentOf = (done: number, total: number) => Math.floor((100 * done) / total);

/** How many of a set of steps are completed. The fill uses the Track's mark, so callers give the count in text too. */
export function ProgressBar({ done, total, label, className, unit = "step" }: { done: number; total: number; label: string; className?: string; unit?: string }) {
   return (
      <div
         role="progressbar"
         aria-label={label}
         aria-valuemin={0}
         aria-valuemax={total}
         aria-valuenow={done}
         aria-valuetext={`${done} of ${total} ${unit}s completed`}
         className={cn("h-1.5 overflow-hidden rounded-full bg-border", className)}
      >
         <div className="h-full bg-[var(--track-mark,var(--primary))]" style={{ width: `${percentOf(done, total)}%` }} />
      </div>
   );
}
