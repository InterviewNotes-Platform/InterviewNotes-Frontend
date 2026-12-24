import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import { HelpContactCard } from "@/components/help/HelpContact";
import { BottomTabBar } from "@/components/layout/BottomTabBar";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { pageTitle, publicPageMetadata } from "@/lib/seo";

/**
 * The public Help page (owner-chosen design "Help B", 24 Dec 2026): questions with a contact
 * card beside them. Native disclosures, no animation. Design copy awaiting the owner's final
 * wording approval. FAQPage JSON-LD comes later through the SEO lane.
 */
export const metadata: Metadata = withPreviewRobots(
   publicPageMetadata({
      title: pageTitle("Help and contact"),
      description: "Answers to common questions about InterviewNotes, and how to contact support.",
      path: "/help",
   }),
);

const LINK = "font-medium text-foreground underline underline-offset-4 hover:text-[var(--primary-text)]";

const QUESTIONS: readonly { question: string; answer: ReactNode }[] = [
   {
      question: "Which interviews does InterviewNotes cover?",
      answer: (
         <>
            Each{" "}
            <Link href="/tracks" prefetch={false} className={LINK}>
               Track page
            </Link>{" "}
            shows what&rsquo;s published.
         </>
      ),
   },
   {
      question: "What's free?",
      answer: (
         <>
            Free Lessons and their quizzes. Premium content is labelled wherever it appears.{" "}
            <Link href="/pricing" prefetch={false} className={LINK}>
               Pricing
            </Link>{" "}
            shows what each plan includes.
         </>
      ),
   },
   {
      question: "How does AI work here?",
      answer: (
         <>
            AI runs only when you start an action, and only on the work you choose to send.{" "}
            <Link href="/how-ai-works" prefetch={false} className={LINK}>
               How AI works
            </Link>{" "}
            explains each feature.
         </>
      ),
   },
   {
      question: "How do I download or remove my data?",
      answer: (
         <>
            Download your Behavioral answers and stories and your billing records from your{" "}
            <Link href="/account" prefetch={false} className={LINK}>
               account page
            </Link>
            . It also links to your practice history, where you can delete an attempt.
         </>
      ),
   },
   {
      question: "I found a mistake in a Lesson",
      answer: <>Tell us which Lesson and what&rsquo;s wrong. We fix content errors as soon as we&rsquo;ve checked them.</>,
   },
];

export default function HelpPage() {
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <p className="m-0 text-supporting font-medium uppercase tracking-wider text-muted-foreground">Help</p>
            <h1 className="m-0 mt-2 text-page text-foreground">Help and contact</h1>
            <div className="mt-8 grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,1fr)_300px] md:gap-10 md:items-start">
               <div className="grid gap-3">
                  {QUESTIONS.map((item, index) => (
                     <details key={item.question} open={index === 0} className="rounded-md border border-border bg-surface">
                        <summary className="flex min-h-14 cursor-pointer items-center px-4 text-body font-semibold text-foreground">{item.question}</summary>
                        <p className="m-0 px-4 pb-4 text-body text-foreground">{item.answer}</p>
                     </details>
                  ))}
               </div>
               <aside className="md:sticky md:top-5">
                  <HelpContactCard />
               </aside>
            </div>
         </PageContainer>
         <Footer />
         <BottomTabBar current={null} />
      </>
   );
}
