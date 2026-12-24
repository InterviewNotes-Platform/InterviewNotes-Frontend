import type { Metadata } from "next";
import Link from "next/link";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { Button } from "@/components/ui/button";
import { withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { pageTitle, publicPageMetadata } from "@/lib/seo";

/**
 * The public About page (owner-chosen design "About B", 24 Dec 2026): text beside a path card.
 * It describes only what is published — no Track names or counts, no founder or company story,
 * no customer numbers. Design copy awaiting the owner's final wording approval.
 */
export const metadata: Metadata = withPreviewRobots(
   publicPageMetadata({
      title: pageTitle("About"),
      description: "How InterviewNotes teaches ML and AI engineering interviews: written Lessons in ordered Tracks, then practice on real interview Problems.",
      path: "/about",
   }),
);

const STEPS: readonly { name: string; line: string }[] = [
   { name: "Track", line: "A path through one interview type" },
   { name: "Module", line: "One idea at a time, in order" },
   { name: "Lesson", line: "Written to be read, with diagrams" },
   { name: "Quiz", line: "A few questions to check it stuck" },
   { name: "Problem", line: "Practise it like the interview" },
];

export default function AboutPage() {
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <div className="grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_380px] md:gap-12 md:items-start">
               <div>
                  <p className="m-0 text-supporting font-medium uppercase tracking-wider text-muted-foreground">About</p>
                  <h1 className="m-0 mt-2 text-page text-foreground">Interview prep you can read</h1>
                  <p className="m-0 mt-5 text-lead text-foreground">
                     InterviewNotes teaches ML and AI engineering interviews as written Lessons that build on each other, then lets you practise on real interview Problems.
                  </p>
                  <p className="m-0 mt-4 text-body text-foreground">
                     Start with a Track. Each one is split into Modules, and each Module into Lessons you read in order. Many Lessons end with a short quiz. When you&rsquo;re ready, a Problem asks you to put it together the way an interviewer would.
                  </p>
                  <div className="mt-8 flex flex-wrap gap-3">
                     <Button asChild className="min-h-11">
                        <Link href="/tracks" prefetch={false}>
                           Browse Tracks
                        </Link>
                     </Button>
                     <Button asChild variant="outline" className="min-h-11">
                        <Link href="/help" prefetch={false}>
                           Help and contact
                        </Link>
                     </Button>
                  </div>
               </div>
               <aside className="rounded-xl border border-border bg-card p-6 text-card-foreground shadow-sm">
                  <p className="m-0 text-supporting font-medium uppercase tracking-wider text-muted-foreground">How a Track works</p>
                  <ol className="m-0 mt-4 grid gap-4 p-0">
                     {STEPS.map((step, index) => (
                        <li key={step.name} className="flex list-none items-start gap-3">
                           <span aria-hidden="true" className="grid size-7 shrink-0 place-items-center rounded-full border border-border text-supporting font-medium text-muted-foreground">
                              {index + 1}
                           </span>
                           <span>
                              <span className="block text-body font-bold text-foreground">{step.name}</span>
                              <span className="block text-supporting text-muted-foreground">{step.line}</span>
                           </span>
                        </li>
                     ))}
                  </ol>
               </aside>
            </div>
         </PageContainer>
         <Footer />
         <BottomTabBar current={null} />
      </>
   );
}
