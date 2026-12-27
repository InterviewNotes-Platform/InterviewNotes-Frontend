import Link from "next/link";
import { PremiumMark } from "@/components/catalog/EntryRow";
import type { CatalogLockedParts } from "@/lib/catalog/types";

function partLine(entry: CatalogLockedParts): string {
   const parts = `${entry.section_count} part${entry.section_count === 1 ? "" : "s"}`;
   return `${parts} · about ${entry.approx_words.toLocaleString("en-US")} words`;
}

/** The public name of a spine position, exactly as the reader already names its chapters. Positions are public —
    a Free reader watches them compose the page — so naming one discloses nothing §2.3 protects (integrator, 8087467208). */
export const POSITION_NAMES: Record<string, string> = {
   frame: "Problem statement",
   requirements: "Requirements",
   design: "Design",
   ml_reasoning: "ML reasoning",
   evaluate_and_scale: "Evaluation and scale",
   object_model: "Object model",
   interfaces_and_contracts: "Interfaces and contracts",
   behavior_and_state: "Behavior and state",
   verification: "Verification",
   depth_and_trade_offs: "Depth and trade-offs",
   follow_ups: "Follow-ups",
   reference_solution: "Reference solution",
   self_review: "Self-review",
};

/**
 * The X-3 locked-part disclosure (R-04, reading-depth amendment §2.2): a gold Premium chip, the count and approximate
 * size, the authored titles the server disclosed as an ordered list, and the one link to the plans. A title the author
 * never wrote is null in the payload and simply absent from the list — never replaced by a type-derived label, because
 * the type is not disclosed. When no disclosed title exists at all the count stands alone, exactly the "count without
 * the list" the specification asks for until titles are served.
 */
export function LockedPartsNote({ entry, positionName = null }: { entry: CatalogLockedParts; positionName?: string | null }) {
   const titles = entry.section_titles.filter((title): title is string => typeof title === "string" && title.trim().length > 0);
   return (
      <div role="note" data-locked-parts="" className="mt-4 mb-0 rounded-lg border border-border bg-surface p-4">
         <p className="m-0 flex flex-wrap items-center gap-x-3 gap-y-1">
            <PremiumMark />
            {positionName ? <span className="text-supporting font-semibold text-foreground">{positionName}</span> : null}
            <span className={positionName ? "text-supporting text-muted-foreground" : "text-supporting font-semibold text-foreground"}>{partLine(entry)}</span>
         </p>
         {titles.length > 0 ? (
            <ol className="m-0 mt-3 list-decimal space-y-1 pl-5 text-supporting text-muted-foreground">
               {titles.map((title, index) => (
                  <li key={index}>{title}</li>
               ))}
            </ol>
         ) : null}
         <p className="m-0 mt-3 text-supporting">
            {/* The block's one action is a 44 px tap target: vertical padding with an equal negative margin grows
                the hit area without moving a pixel of how it reads (design lane, 8088651075). */}
            <Link href="/pricing" prefetch={false} className="inline-block py-3 -my-3 font-medium text-foreground underline underline-offset-4">
               See Premium plans
            </Link>
         </p>
      </div>
   );
}

/** Every disclosure entry for one place in the page, in the server-sent order. `withPositionNames` names each entry's
    position: an entry rendered outside its chapter — a fully locked review surface at the top of the page — otherwise
    reads as an unnamed count, and two of them look the same (integrator, 8087467208). Entries inside their chapter
    need no name: the chapter heading already says where the reader is. */
export function LockedParts({ entries, withPositionNames = false }: { entries: readonly CatalogLockedParts[]; withPositionNames?: boolean }) {
   if (entries.length === 0) return null;
   return (
      <>
         {entries.map((entry, index) => (
            <LockedPartsNote key={`${entry.spine_position ?? "k"}-${index}`} entry={entry} positionName={withPositionNames && entry.spine_position ? (POSITION_NAMES[entry.spine_position] ?? null) : null} />
         ))}
      </>
   );
}
