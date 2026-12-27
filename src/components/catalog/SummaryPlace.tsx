import { CatalogBody } from "@/components/catalog/CatalogBody";
import type { CatalogSection } from "@/lib/catalog/types";

/**
 * The closed summary place (RD-1, owner-approved 2026-12-25; reading-depth amendment §4): the Problem's one
 * summary — the worked answer in short — at the top of the Problem, closed so a learner who practises first
 * chooses their spoiler. A native disclosure: closed in the server-rendered page, openable without JavaScript.
 * It is a review surface only; practice never carries it, wherever it is released.
 */
export function SummaryPlace({ section, stayOnDeployment }: { section: CatalogSection; stayOnDeployment: boolean }) {
   return (
      <details className="group mt-8 rounded-lg border border-border bg-surface" data-summary-place="">
         <summary className="relative block min-h-11 cursor-pointer list-none rounded-lg px-4 py-3 pr-12 text-left text-body font-semibold transition-micro -outline-offset-2 hover:text-[var(--primary-text)] [&::-webkit-details-marker]:hidden">
            Show the answer in short
            <span className="sr-only"> — the worked answer in at most five lines, before you practise</span>
            <span aria-hidden="true" className="absolute top-1/2 right-4 -translate-y-1/2 text-muted-foreground transition-transform duration-200 ease-standard group-open:rotate-180 motion-reduce:transition-none">▾</span>
         </summary>
         <div className="border-t border-border px-4 pt-3 pb-4">
            <CatalogBody body={section.body} stayOnDeployment={stayOnDeployment} />
         </div>
      </details>
   );
}
