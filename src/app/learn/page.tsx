import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { publicPageMetadata } from "@/lib/seo";

/**
 * Learn — the learning area's one entry (owner decision 2026-12-26, spec §5.6): it leads to Tracks and
 * Knowledge, each one step away. Both keep their own pages and URLs; nothing moves. The design lane
 * confirms this page's presentation on specs#479 before the look merges — this is the honest structure.
 */
export const metadata: Metadata = withPreviewRobots(
   publicPageMetadata({
      title: "Learn | InterviewNotes",
      description: "Tracks and Knowledge: the ordered curricula and the reusable concept explanations behind ML engineering interviews.",
      path: "/learn",
   })
);

export default function LearnPage() {
   return (
      <>
         <PreviewMarker />
         <PageContainer as="main" className="py-10 md:py-14">
            <div className="mx-auto max-w-reading">
               <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Learn</h1>
               <p className="mt-3 text-base leading-relaxed text-muted-foreground">
                  Everything you can study here, in two places. Tracks are the ordered curricula that walk you through ML, GenAI and system
                  design step by step. Knowledge holds the reusable explanations of the concepts behind them.
               </p>
               <div className="mt-8 grid gap-4 sm:grid-cols-2">
                  <Link
                     href="/tracks"
                     className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-[var(--gold)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gold)]"
                  >
                     <h2 className="text-lg font-semibold text-foreground">Tracks</h2>
                     <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        Ordered curricula of Problems, Lessons and Modules. Start at the beginning and know what comes next.
                     </p>
                  </Link>
                  <Link
                     href="/knowledge"
                     className="rounded-xl border border-border bg-card p-5 transition-colors hover:border-[var(--gold)]/50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--gold)]"
                  >
                     <h2 className="text-lg font-semibold text-foreground">Knowledge</h2>
                     <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        Reusable explanations of the concepts, technologies and patterns, each linked to the Lessons and Problems that use it.
                     </p>
                  </Link>
               </div>
            </div>
         </PageContainer>
         <Footer />
      </>
   );
}
