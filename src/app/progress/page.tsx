import type { Metadata } from "next";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { ProgressState } from "@/components/progress/ProgressState";
import { ProgressPreparation } from "@/components/progress/ProgressPreparation";
import { S7Topics } from "@/components/preparation/s7/S7Topics";
import { ProgressNextStep } from "@/components/next-step/AreaNextStep";
import { ProgressProfileLine } from "@/components/progress/ProgressProfileLine";
import { PreviewMarker } from "@/app/_catalog/PreviewMarker";
import { preparationExperienceEnabled } from "@/lib/preparation/flag";
import { loadItemTitles } from "@/app/prepare/itemTitles";

/**
 * Progress — a real page for everybody (owner decision 2026-12-26, spec §5.6): never a 404, never
 * invented numbers. Private data on a public address: noindex, out of the sitemap, and no learner
 * figure in the HTML — the state island asks with the reader's own token after the page loads.
 *
 * The design ruling of 2026-12-27 (comment 8104874391): "see where you stand in Progress". While the
 * preparation flag is off this page is exactly what dev carries; with it on, a signed-in reader's own
 * preparation — today's plan and goals, progress as evidence, next Problems, recently viewed — and a
 * signed-out reader the page's existing sign-in state.
 */
export const metadata: Metadata = {
   title: "Progress | InterviewNotes",
   robots: { index: false, follow: false },
   referrer: "no-referrer",
};

// The shell is static and universal; nothing learner-specific is ever rendered into it. The catalog
// titles are public metadata — the same read Prepare's continuity makes — never anything about the learner.
export default async function ProgressPage() {
   const titles = await loadItemTitles();
   return (
      <>
         <PreviewMarker />
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-3xl">
                  <h1 className="text-2xl font-bold tracking-tight text-foreground md:text-3xl">Progress</h1>
                  {/* The interview line's slot reserves its height only where the in-interview device flag says
                      the line exists on this device (MO-1 v1.1 F4): the stylesheet reads the html record — one
                      line from 640 px, the flag's own count below — and without it the slot takes no height at
                      all, so a signed-out reader never sees an empty band. */}
                  <div data-progress-profile-slot="" className="mt-2">
                     {/* The profile is preparation's: a build without the experience never reads it, or the line
                         would show details — or a retry — for a feature the page says is closed (Devin Review). */}
                     {preparationExperienceEnabled() ? <ProgressProfileLine /> : null}
                  </div>
                  {/* The big card and its quiet rows open the page (owner-approved Design A, 2026-12-27);
                      the preparation evidence they summarize stays below. */}
                  <div className="mt-8 mb-12">
                     <ProgressNextStep />
                  </div>
                  {preparationExperienceEnabled() ? (
                     <>
                        <ProgressPreparation titles={titles} />
                        <S7Topics />
                     </>
                  ) : (
                     <ProgressState />
                  )}
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
