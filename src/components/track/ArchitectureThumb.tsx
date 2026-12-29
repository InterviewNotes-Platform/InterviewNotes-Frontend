import { cn } from "@/lib/utils";

/**
 * The Level 0 architecture preview: one neutral, Track-tinted node pattern used until the design's declarative
 * architecture contract supplies a real diagram. It is decorative; the surrounding link names the design.
 */
export function ArchitectureThumb({ className }: { className?: string }) {
   return (
      <div aria-hidden="true" data-slot="architecture-thumb" className={cn("overflow-hidden bg-[var(--track-tint)]", className)}>
         <svg viewBox="0 0 100 50" className="h-full w-full" preserveAspectRatio="xMidYMid meet" focusable="false">
            <g fill="none" stroke="var(--track-mark)" strokeWidth="1.4" opacity="0.65">
               <path d="M12 25h21" />
               <path d="M33 25l23-12" />
               <path d="M33 25l23 12" />
               <path d="M56 13l28 12" />
               <path d="M56 37l28-12" />
            </g>
            <g fill="var(--background)" stroke="var(--track-ink)" strokeWidth="1.2">
               <rect x="5" y="20.5" width="14" height="9" rx="2.5" />
               <rect x="26" y="20.5" width="14" height="9" rx="2.5" />
               <rect x="49" y="8.5" width="14" height="9" rx="2.5" />
               <rect x="49" y="32.5" width="14" height="9" rx="2.5" />
               <rect x="77" y="20.5" width="14" height="9" rx="2.5" />
            </g>
            <rect x="49" y="8.5" width="14" height="9" rx="2.5" fill="var(--track-ink)" stroke="var(--track-ink)" strokeWidth="1.2" />
         </svg>
      </div>
   );
}
