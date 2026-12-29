import Link from "next/link";
import { LinkPending } from "@/components/navigation/LinkPending";
import { Lock } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import type { CatalogAccess, CatalogItemType } from "@/lib/catalog/types";

export const TYPE_LABEL: Record<CatalogItemType, string> = {
   knowledge: "Knowledge",
   lesson: "Lesson",
   problem: "Problem",
};

export const DIFFICULTY_LABEL = { easy: "Easy", medium: "Medium", hard: "Hard" } as const;
export const LEVEL_LABEL = { foundational: "Foundational", intermediate: "Intermediate", advanced: "Advanced" } as const;

/** The API marks premium access; whether this reader holds it is decided only when the page loads. */
export function PremiumMark() {
   return (
      <Badge variant="outline" className="border-premium/40 bg-premium/10 font-semibold text-premium">
         <Lock aria-hidden="true" />
         Premium
      </Badge>
   );
}

interface EntryRowProps {
   entry: { title: string; type: CatalogItemType; access: CatalogAccess; summary?: string };
   /** A canonical route from `linkableEntries`. */
   href: string;
   current?: boolean;
   /** Visible text for the current entry, beside its link. */
   currentLabel?: string;
   /** `false` for a page that must not make the server read every target in view; free links otherwise prefetch. */
   prefetch?: false;
}

/** One link to a catalog item. A premium target is marked and never prefetched. */
export function EntryRow({ entry, href, current = false, currentLabel, prefetch }: EntryRowProps) {
   return (
      <li>
         <div className="flex min-h-11 flex-wrap items-center gap-x-3 gap-y-1">
            <Link
               href={href}
               prefetch={entry.access === "premium" ? false : prefetch}
               aria-current={current ? "page" : undefined}
               className={cn("relative inline-flex min-h-11 items-center text-body font-medium transition-micro hover:text-[var(--primary-text)]", current ? "text-[var(--primary-text)]" : "text-foreground")}
            >
               {entry.title}
               <LinkPending />
            </Link>
            <span className="text-supporting text-muted-foreground">{TYPE_LABEL[entry.type]}</span>
            {entry.access === "premium" ? <PremiumMark /> : null}
            {current && currentLabel ? <span className="text-supporting font-medium text-[var(--primary-text)]">{currentLabel}</span> : null}
         </div>
         {entry.summary ? <p className="mt-1 mb-0 text-supporting text-muted-foreground">{entry.summary}</p> : null}
      </li>
   );
}
