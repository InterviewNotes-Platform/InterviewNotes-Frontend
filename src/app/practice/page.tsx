import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { PageContainer } from "@/components/layout/PageContainer";
import { PracticeNextStep } from "@/components/next-step/AreaNextStep";
import { Footer } from "@/components/layout/Footer";
import { practiceRedirectQuery } from "@/lib/catalog/practice";
import { publicPageMetadata } from "@/lib/seo";

// The big card resolves in the browser from reads that already exist; the shell is static.
export const dynamic = "force-dynamic";

const DESCRIPTION = "Practice, one Problem at a time: your next step, your started Problems, mock interviews and the coding roadmap.";

export function generateMetadata(): Metadata {
   return withPreviewRobots(publicPageMetadata({ title: "Practice | InterviewNotes", description: DESCRIPTION, path: "/practice" }));
}

interface PageProps {
   searchParams: Promise<Record<string, string | string[] | undefined>>;
}


/**
 * The Practice area page (owner-approved Design A, 2026-12-27): ONE big card — the single next step — then at
 * most five quiet rows in short groups. The hub's filters, search and list moved to the public `/problems` page
 * unchanged: an old filtered or paged `/practice` link redirects there with its query intact.
 */
export default async function PracticePage({ searchParams }: PageProps) {
   const query = practiceRedirectQuery(await searchParams);
   if (query !== null) permanentRedirect(query ? `/problems?${query}` : "/problems");

   return (
      <>
         <PreviewMarker />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-3xl">
                  <h1 className="m-0 mb-8 text-title text-balance">Practice</h1>
                  <PracticeNextStep />
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
