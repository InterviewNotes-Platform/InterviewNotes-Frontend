import { BookmarkPlus, CalendarDays, CircleDot, RotateCcw, Sparkles, UserRound, type LucideIcon } from "lucide-react";
import type { NextProblemItem, RecommendationReason, SkillLabelRow } from "@/lib/preparation/types";
import { S7_CATEGORY_TEXT, S7_REASON_TEXT, hueStyle, skillDisplayLabel, skillIcon } from "./presentation";
import { cn } from "@/lib/utils";
import type { CSSProperties } from "react";

const REASON_ICONS: Record<string, LucideIcon> = {
   mistake_revision_due: RotateCcw,
   category_balance: BookmarkPlus,
   interview_date_proximity: CalendarDays,
   low_self_reported_confidence: UserRound,
   unattempted_in_current_track: Sparkles,
};

export function weakSkillLabels(item: NextProblemItem): string[] {
   const labels: string[] = [];
   for (const reason of item.reasons) {
      if (reason.code !== "weak_dimension_evidence" || typeof reason.label !== "string" || reason.label.length === 0) continue;
      if (!labels.includes(reason.label)) labels.push(reason.label);
   }
   return labels;
}

export function candidateContentId(item: NextProblemItem): string | null {
   return item.resource.kind === "catalog_item" ? item.resource.id : null;
}

function displayDifficulty(difficulty: string | null): string | null {
   if (!difficulty) return null;
   return difficulty.charAt(0).toUpperCase() + difficulty.slice(1);
}

/** Candidate metadata exactly from the wire: category, optional difficulty, and the small Premium tag. */
export function CandidateMeta({ item, className }: { item: NextProblemItem; className?: string }) {
   const parts = [S7_CATEGORY_TEXT[item.category] ?? item.category, displayDifficulty(item.difficulty)].filter(Boolean).join(" · ");
   return (
      <p className={cn("m-0 text-supporting text-muted-foreground", className)}>
         {parts}
         {item.access === "premium" ? <span className="ml-2 inline-flex rounded border border-premium/40 px-1.5 py-0.5 align-middle text-xs font-semibold text-premium">Premium</span> : null}
      </p>
   );
}

function displayable(reason: RecommendationReason): boolean {
   if (reason.code === "weak_dimension_evidence") return typeof reason.label === "string" && reason.label.length > 0;
   return reason.code in S7_REASON_TEXT;
}

export function hasOnlyNoEvidenceReasons(item: NextProblemItem): boolean {
   return item.reasons.every((reason) => reason.code === "not_enough_evidence");
}

export function noReasonFallback(hasPracticeAttempt: boolean): string {
   return hasPracticeAttempt ? "Not enough evidence yet, so any start is good." : "No practice yet, so any start is good.";
}

/** The server-ordered visible reasons. Weak-skill chips are the only ones that open a topic. */
export function ReasonChips({ item, onOpenSkill, rows = "chips" }: { item: NextProblemItem; onOpenSkill: (label: string) => void; rows?: "chips" | "list" | "mini" }) {
   const reasons = item.reasons.filter(displayable);
   if (reasons.length === 0) return null;
   if (rows === "mini") {
      return (
         <div aria-label="Why this one" className="m-0 mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted-foreground">
            {reasons.map((reason, index) => {
               const weak = reason.code === "weak_dimension_evidence" && typeof reason.label === "string";
               const label = weak ? skillDisplayLabel(reason.label as string) : S7_REASON_TEXT[reason.code];
               const Icon = weak ? skillIcon(reason.label as string) : (REASON_ICONS[reason.code] ?? CircleDot);
               if (!weak) {
                  return (
                     <span key={`${reason.code}-${reason.label ?? "none"}-${index}`} className="inline-flex items-center gap-1">
                        <Icon aria-hidden="true" className="size-4" />
                        {label}
                     </span>
                  );
               }
               return (
                  <span key={`${reason.code}-${reason.label ?? "none"}-${index}`} style={hueStyle(reason.label as string) as CSSProperties} className="inline-flex items-center gap-1 font-medium text-(--s7-ink) dark:text-(--s7-dark-ink)">
                     <Icon aria-hidden="true" className="size-4" />
                     {label}
                  </span>
               );
            })}
         </div>
      );
   }
   const listClass = rows === "chips" ? "m-0 mt-3 flex list-none flex-wrap gap-2 p-0" : "m-0 mt-3 list-none border-t border-border/70 p-0";
   return (
      <ul aria-label="Why this one" className={listClass}>
         {reasons.map((reason, index) => {
            const weak = reason.code === "weak_dimension_evidence" && typeof reason.label === "string";
            const label = weak ? skillDisplayLabel(reason.label as string) : S7_REASON_TEXT[reason.code];
            const Icon = weak ? skillIcon(reason.label as string) : (REASON_ICONS[reason.code] ?? CircleDot);
            if (rows === "list") {
               return (
                  <li key={`${reason.code}-${reason.label ?? "none"}-${index}`} className="border-b border-border/70 last:border-b-0">
                     {weak ? (
                        <button
                           type="button"
                           onClick={() => onOpenSkill(reason.label as string)}
                           style={hueStyle(reason.label as string) as CSSProperties}
                           className="flex min-h-11 w-full items-center gap-2.5 px-1 py-2 text-left text-[15px] font-semibold text-foreground transition-micro hover:bg-(--s7-tint) dark:hover:bg-(--s7-dark-tint)"
                        >
                           <Icon aria-hidden="true" className="size-5 text-(--s7-mark) dark:text-(--s7-dark-mark)" />
                           {label}
                           <span className="ml-auto text-sm font-normal text-muted-foreground">Needs work</span>
                        </button>
                     ) : (
                        <span className="flex min-h-11 items-center gap-2.5 px-1 py-2 text-[15px] font-semibold text-foreground">
                           <Icon aria-hidden="true" className="size-5 text-muted-foreground" />
                           {label}
                        </span>
                     )}
                  </li>
               );
            }
            return (
               <li key={`${reason.code}-${reason.label ?? "none"}-${index}`}>
                  {weak ? (
                     <button
                        type="button"
                        onClick={() => onOpenSkill(reason.label as string)}
                        style={hueStyle(reason.label as string) as CSSProperties}
                        className="inline-flex min-h-11 items-center gap-2 rounded-full border border-(--s7-mark) bg-(--s7-tint) px-3 py-1 text-sm font-semibold text-(--s7-ink) transition-micro hover:bg-muted dark:border-(--s7-dark-mark) dark:bg-(--s7-dark-tint) dark:text-(--s7-dark-ink)"
                     >
                        <Icon aria-hidden="true" className="size-4" />
                        {label}
                     </button>
                  ) : (
                     <span className="inline-flex min-h-11 items-center gap-2 rounded-full border border-dashed border-border px-3 py-1 text-sm font-semibold text-muted-foreground">
                        <Icon aria-hidden="true" className="size-4" />
                        {label}
                     </span>
                  )}
               </li>
            );
         })}
      </ul>
   );
}

export function stateOfSkill(rows: SkillLabelRow[], label: string): SkillLabelRow | null {
   return rows.find((row) => row.label === label) ?? null;
}
