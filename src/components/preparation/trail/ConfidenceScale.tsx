"use client";

import { CONFIDENCE_WORDS, ConfidenceTone } from "./presentation";

/** The five-word confidence choice: integer levels on the wire, words and one untangling line on screen. */
export function ConfidenceScale({
   label,
   selected,
   onSelect,
   subtitle,
   disabled = false,
   busyLevel = null,
}: {
   label: string;
   selected: number | null;
   onSelect: (level: 1 | 2 | 3 | 4 | 5) => void;
   subtitle?: (level: 1 | 2 | 3 | 4 | 5) => string | null;
   disabled?: boolean;
   busyLevel?: number | null;
}) {
   return (
      <div role="group" aria-label={label} className="grid grid-cols-3 gap-1.5 sm:grid-cols-5 sm:gap-2">
         {CONFIDENCE_WORDS.map((word, index) => {
            const level = (index + 1) as 1 | 2 | 3 | 4 | 5;
            const sub = subtitle?.(level);
            return (
               <button
                  key={word}
                  type="button"
                  aria-pressed={selected === level}
                  aria-disabled={disabled}
                  onClick={() => {
                     if (!disabled) onSelect(level);
                  }}
                  className="flex min-h-[78px] min-w-0 flex-col items-center justify-start gap-1.5 rounded-xl border-[1.5px] border-transparent px-1 py-2 text-center text-supporting text-primary transition-micro hover:bg-primary/10 aria-disabled:cursor-progress aria-disabled:opacity-70 aria-pressed:border-primary aria-pressed:bg-primary/15 aria-pressed:font-semibold"
               >
                  <ConfidenceTone level={level} className={`max-w-full ${busyLevel === level ? "animate-pulse" : ""}`} />
                  <span className="text-foreground">{word}</span>
                  {sub ? <span className="text-xs leading-4 font-normal text-muted-foreground">{sub}</span> : null}
               </button>
            );
         })}
      </div>
   );
}
