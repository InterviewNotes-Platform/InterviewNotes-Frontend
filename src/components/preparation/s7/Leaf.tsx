import type { CSSProperties } from "react";
import type { EvidenceState } from "@/lib/preparation/types";
import { hueStyle, skillHue } from "./presentation";
import { cn } from "@/lib/utils";

const HALF_TOP = "M118 48C92 10 48 2 14 22Q66 26 118 48z";
const HALF_BOTTOM = "M118 48C84 70 34 58 14 22Q66 26 118 48z";
const RIB = "M150 60Q130 55 118 48Q66 26 14 22";
const RIB_TIGHT = "M120 49L118 48Q66 26 14 22";
const VEINS_UP = "M98 39C92 30 84 22 74 17M76 31C70 24 63 18 54 14M52 25C47 20 42 17 35 15";
const VEINS_DOWN = "M98 39C90 46 80 53 68 56M76 31C68 40 58 46 48 48M52 25C46 31 40 35 32 36";

/**
 * The owner-approved specimen drawing: one leaf per skill. A half-dashed leaf needs work, a small bud is too
 * early to say, and two lightly drawn halves mean nothing was flagged. The drawing never carries the state alone:
 * every use also prints the state in words.
 */
export function SkillLeaf({ label, state, flip = false, compact = false, fine = false, className }: { label: string | null; state: EvidenceState; flip?: boolean; compact?: boolean; fine?: boolean; className?: string }) {
   const hue = label ? skillHue(label) : "teal";
   const tight = compact;
   const rib = tight ? RIB_TIGHT : RIB;
   return (
      <svg
         data-hue={hue}
         style={hueStyle(label ?? "__neutral") as CSSProperties}
         className={cn("block h-auto w-full [--s7-current-ink:var(--s7-ink)] [--s7-current-mark:var(--s7-mark)] dark:[--s7-current-ink:var(--s7-dark-ink)] dark:[--s7-current-mark:var(--s7-dark-mark)]", className)}
         viewBox={compact ? "8 4 114 58" : "0 0 150 66"}
         fill="none"
         stroke="var(--s7-current-ink)"
         strokeWidth={fine ? 1.3 : compact ? 2.6 : 1.8}
         strokeLinecap="round"
         strokeLinejoin="round"
         aria-hidden="true"
         focusable="false"
      >
         <g transform={flip ? "translate(150 0) scale(-1 1)" : undefined}>
            {state === "not_enough_evidence" ? (
               <>
                  <path d="M118 48C108 32 92 27 80 31C84 48 102 57 118 48z" fill="var(--s7-current-mark)" fillOpacity=".2" />
                  <path d={compact ? "M120 49L118 48Q100 38 80 31" : "M150 60Q130 55 118 48Q100 38 80 31"} />
               </>
            ) : state === "weak" ? (
               <>
                  <path d={HALF_BOTTOM} fill="var(--s7-current-mark)" fillOpacity=".36" />
                  <path d={HALF_TOP} strokeDasharray="4 5" fill="var(--s7-current-mark)" fillOpacity="0" />
                  <path d={rib} />
                  <path d={VEINS_DOWN} strokeWidth={fine ? 0.9 : 1.2} />
               </>
            ) : (
               <>
                  <path d={HALF_TOP} fill="var(--s7-current-mark)" fillOpacity=".1" />
                  <path d={HALF_BOTTOM} fill="var(--s7-current-mark)" fillOpacity=".1" />
                  <path d={rib} />
                  <path d={`${VEINS_UP}${VEINS_DOWN}`} strokeWidth={fine ? 0.9 : 1.2} />
               </>
            )}
         </g>
      </svg>
   );
}
