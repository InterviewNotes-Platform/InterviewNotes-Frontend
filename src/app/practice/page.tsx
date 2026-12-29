import type { Metadata } from "next";
import { permanentRedirect } from "next/navigation";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { PageContainer } from "@/components/layout/PageContainer";
import { PracticeNextStep } from "@/components/next-step/AreaNextStep";
import { Footer } from "@/components/layout/Footer";
import { practiceRedirectQuery } from "@/lib/catalog/practice";
import { practiceBuildOmitsIntro } from "@/lib/practice/practiced";
import { PracticedSync } from "@/components/practice/PracticedSync";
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

   // A build without practice omits the intro parts outright (MO-1 v1.1 §4: the server omits them only for the
   // build flag) — there is nothing to hide, so no hiding is ever needed there.
   const omitIntro = practiceBuildOmitsIntro();

   return (
      <>
         <PreviewMarker />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-3xl">
                  {/* The first-visit parts are always server-rendered where the build has practice (MO-1 v1.1 §4):
                      the view is chosen before the first paint from the device flag — the pre-paint script on a
                      full load, the mount sync on a client navigation — and it never changes while the page is
                      on screen. Nothing in React's tree is inserted or removed after paint either. */}
                  <PracticedSync />
                  {omitIntro ? null : (
                     <p data-practice-intro="" className="m-0 mb-2 text-supporting font-semibold tracking-wide text-muted-foreground uppercase">
                        Practice
                     </p>
                  )}
                  <h1 className="m-0 text-title text-balance">
                     Practice
                     {omitIntro ? null : <span data-practice-intro="">, one Problem at a time.</span>}
                  </h1>
                  {omitIntro ? null : (
                     <p data-practice-intro="" className="mt-4 mb-0 max-w-2xl text-body text-pretty text-muted-foreground">
                        Interview-style Problems for ML and system design, for rehearsing the reasoning an interview asks for. Work each one the way you would in the room:
                        clarify the requirements, sketch a design, then defend the trade-offs.
                     </p>
                  )}
                  <div className="mt-8">
                     <PracticeNextStep />
                  </div>
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
