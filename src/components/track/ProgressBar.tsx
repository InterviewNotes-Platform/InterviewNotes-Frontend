import { cn } from "@/lib/utils";

/** Floored, so 100% is only ever a finished set. */
export const percentOf = (done: number, total: number) => Math.floor((100 * done) / total);

/** The unit noun in the count's own number agreement. */
export const unitNoun = (unit: string, total: number) => (total === 1 ? unit : `${unit}s`);

/** How many of a set of steps are completed. The fill uses the Track's mark, so callers give the count in text too. */
export function ProgressBar({ done, total, label, className, unit = "step" }: { done: number; total: number; label: string; className?: string; unit?: string }) {
   return (
      <div
         role="progressbar"
         aria-label={label}
         aria-valuemin={0}
         aria-valuemax={total}
         aria-valuenow={done}
         aria-valuetext={`${done} of ${total} ${unitNoun(unit, total)} completed`}
         className={cn("h-1.5 overflow-hidden rounded-full bg-border", className)}
      >
         <div data-progress-fill="" className="h-full w-full origin-left bg-[var(--track-mark,var(--primary))]" style={{ transform: `scaleX(${percentOf(done, total) / 100})` }} />
      </div>
   );
}
