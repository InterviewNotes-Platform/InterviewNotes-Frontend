import type { CSSProperties } from "react";
import type { EvidenceState } from "@/lib/preparation/types";
import { SkillLeaf } from "./Leaf";
import { SKILL_STATE_TEXT, hueStyle, skillDisplayLabel } from "./presentation";
import { cn } from "@/lib/utils";

export type SkillPlateEntry = {
   label: string;
   state: EvidenceState;
};

/**
 * The specimen plate: one central stem with alternating leaves. The rows and their order are exactly the
 * response rows the caller supplies; an empty response draws only the two neutral buds of the approved empty state.
 */
export function SkillPlate({ entries, onOpenSkill, compact = false }: { entries: SkillPlateEntry[]; onOpenSkill?: (label: string) => void; compact?: boolean }) {
   if (entries.length === 0) {
      return (
         <div className="relative rounded-xl border border-border/70 bg-card p-4">
            <div aria-hidden="true" className="absolute top-4 bottom-0 left-1/2 border-l-2 border-[#a0714a]/70 dark:border-[#b08865]/70" />
            <div className="relative grid grid-cols-2">
               <SkillLeaf label={null} state="not_enough_evidence" compact={compact} />
               <SkillLeaf label={null} state="not_enough_evidence" flip compact={compact} />
            </div>
         </div>
      );
   }
   return (
      <div className="relative rounded-xl border border-border/70 bg-card px-2 py-4">
         <div aria-hidden="true" className="absolute top-4 bottom-0 left-1/2 border-l-2 border-[#a0714a]/70 dark:border-[#b08865]/70" />
         <ul className="relative m-0 grid list-none grid-cols-2 gap-y-2 p-0">
            {entries.map((entry, index) => {
               const content = (
                  <>
                     <SkillLeaf label={entry.label} state={entry.state} flip={index % 2 === 1} compact={compact} />
                     <span className={cn("grid px-3 pt-0.5 text-left text-[15px]/5 font-semibold text-foreground", index % 2 === 1 && "pl-8")}>
                        {skillDisplayLabel(entry.label)}
                        <span className={cn("text-sm font-normal text-muted-foreground", entry.state === "weak" && "font-semibold text-(--s7-ink) dark:text-(--s7-dark-ink)")}>{SKILL_STATE_TEXT[entry.state]}</span>
                     </span>
                  </>
               );
               return (
                  <li key={entry.label} style={hueStyle(entry.label) as CSSProperties}>
                     {onOpenSkill ? (
                        <button type="button" onClick={() => onOpenSkill(entry.label)} className="min-h-11 w-full rounded-lg px-1 py-1 text-left transition-micro hover:bg-(--s7-tint) dark:hover:bg-(--s7-dark-tint)" aria-label={`${skillDisplayLabel(entry.label)}: ${SKILL_STATE_TEXT[entry.state]}`}>
                           {content}
                        </button>
                     ) : (
                        <div className="px-1 py-1">{content}</div>
                     )}
                  </li>
               );
            })}
         </ul>
      </div>
   );
}
