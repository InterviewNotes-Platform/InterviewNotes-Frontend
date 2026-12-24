import type { Metadata } from "next";
import Link from "next/link";
import { Footer } from "@/components/layout/Footer";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { aiEnabled } from "@/lib/ai-flag";
import { practiceTermsAvailable } from "@/lib/practice-flag";
import { pastebackEnabled } from "@/lib/practice/pasteback/pastebackEnabled";
import { PRIVACY_HREF } from "@/lib/privacy";
import { withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { pageTitle, publicPageMetadata } from "@/lib/seo";

/**
 * The public how-AI-works page (owner-approved design v1 of 24 Dec 2026, replacing /demo).
 * Every claim traces to the live Privacy & AI Use page, the practice AI terms or the paste-back
 * decisions; providers are never named here — /privacy owns those facts. Status words are driven
 * by the same flags the app reads, in words rather than colour alone. Server component: no client JS.
 */
export const metadata: Metadata = withPreviewRobots(
   publicPageMetadata({
      title: pageTitle("How AI works"),
      description: "When InterviewNotes uses AI, what it sends and never sends, and the choices you have.",
      path: "/how-ai-works",
   }),
);

const HEADING = "m-0 text-section text-foreground";
const BODY = "text-body text-foreground";
const LINK = "font-medium text-foreground underline underline-offset-4 hover:text-[var(--primary-text)]";

function StatusWords({ on, free }: { on: boolean; free?: boolean }) {
   return (
      <span className="inline-flex items-center gap-1.5">
         <span aria-hidden="true">{on ? "✓" : "○"}</span>
         {on ? <span className="font-medium text-foreground">Available{free ? " · Free" : ""}</span> : <span className="text-muted-foreground">Not turned on yet</span>}
         <span className="sr-only">{on ? "" : " (not turned on yet)"}</span>
      </span>
   );
}

export default function HowAiWorksPage() {
   const behavioral = aiEnabled();
   const practice = practiceTermsAvailable();
   const ownChat = pastebackEnabled();
   const anyOn = behavioral || practice || ownChat;
   const allOn = behavioral && practice && ownChat;
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <ReadingColumn className={BODY}>
               <h1 className="m-0 text-title text-foreground">How AI works in InterviewNotes</h1>
               <p className="mt-4 text-pretty text-xl leading-relaxed text-foreground">
                  AI runs only when you start it, and only on the work you choose to send. Reading Lessons and Problems, and practising on your own, never use it.
               </p>
               {!allOn ? (
                  <p role="status" className="mt-4 border-l-[3px] border-foreground py-1 pl-4 text-body text-foreground">
                     <span className="block font-semibold">{anyOn ? "Some AI features are available." : "AI features aren't turned on yet."}</span>
                     <span className="mt-1 block text-muted-foreground">
                        {anyOn ? "Each feature below shows whether it's available." : "This page describes how they'll work, so you can decide before you use them. Each feature below shows whether it's available."}
                     </span>
                  </p>
               ) : null}

               <section aria-labelledby="ai-request-path" className="mt-12">
                  <h2 id="ai-request-path" className={HEADING}>
                     What happens when you use an AI feature
                  </h2>
                  <ol className="m-0 mt-4 grid list-none gap-y-4 p-0 md:grid-cols-[1fr_auto_1fr_auto_1fr] md:items-stretch md:gap-x-0">
                     {[
                        { n: 1, who: "You", what: "Press an AI action, such as Review or a hint. The first time, you're asked to accept Privacy & AI Use." },
                        { n: 2, who: "InterviewNotes", what: "Sends the text that action needs, with our instructions for the task, to the AI provider for your plan." },
                        { n: 3, who: "AI provider", what: "Replies with a suggestion. It becomes part of your answer only if you apply it." },
                     ].flatMap((step) => [
                        <li key={step.n} className="flex items-start gap-3 md:px-4 md:first:pl-0 md:last:pr-0">
                           <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-foreground text-supporting font-semibold text-foreground">
                              {step.n}
                           </span>
                           <div>
                              <p className="m-0 text-body font-semibold text-foreground">{step.who}</p>
                              <p className="m-0 mt-1">{step.what}</p>
                           </div>
                        </li>,
                        ...(step.n < 3
                           ? [
                                <li key={`${step.n}-divider`} aria-hidden="true" className="mx-4 hidden w-px self-stretch border-l border-dashed border-border md:mx-2 md:block md:h-px md:w-10 md:border-l-0 md:border-t md:border-dashed md:border-border md:self-center" />,
                             ]
                           : []),
                     ])}
                  </ol>
                  <p className="mt-3 text-body font-medium text-foreground">Nothing leaves when you read, write, save or practise on your own.</p>
               </section>

               <section aria-labelledby="ai-where-used" className="mt-12">
                  <h2 id="ai-where-used" className={HEADING}>
                     Where AI is used
                  </h2>
                  <ul className="m-0 mt-4 grid list-none gap-4 p-0">
                     <li className="rounded-lg border border-border px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">
                           Behavioral answers: Draft and Review · <StatusWords on={behavioral} />
                        </p>
                        <p className="m-0 mt-1">Draft turns your notes into a first answer. Review gives feedback on an answer you&apos;ve written.</p>
                        <p className="m-0 mt-1 text-muted-foreground">
                           <span className="font-medium text-muted-foreground">Sends:</span> the question, your answer format (STAR or free form) and the text in that answer&apos;s editor.
                        </p>
                     </li>
                     <li className="rounded-lg border border-border px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">
                           Problem practice · <StatusWords on={practice} />
                        </p>
                        <p className="m-0 mt-1">An AI interviewer, stage checks, hints and a final evaluation of your attempt.</p>
                        <p className="m-0 mt-1 text-muted-foreground">
                           <span className="font-medium text-muted-foreground">Sends:</span> the parts of your attempt that action needs: your stage answers, your diagram as text, and the Problem material that grounds the feedback.
                        </p>
                     </li>
                     <li className="rounded-lg border border-border px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">
                           Your own AI chat · <StatusWords on={ownChat} free />
                        </p>
                        <p className="m-0 mt-1">Copy a ready-made prompt into an AI chat you choose, then paste its reply back to turn it into a checklist.</p>
                        <p className="m-0 mt-1 text-muted-foreground">
                           <span className="font-medium text-muted-foreground">Sends:</span> nothing from InterviewNotes. You copy and paste it yourself, and the reply stays in this browser. InterviewNotes doesn&apos;t check that chat&apos;s feedback.
                        </p>
                     </li>
                  </ul>
               </section>

               <section aria-labelledby="ai-sent" className="mt-12">
                  <h2 id="ai-sent" className={HEADING}>
                     What&apos;s sent, and what never is
                  </h2>
                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                     <div>
                        <h3 className="m-0 text-body font-semibold text-foreground">Sent, only after you start an action</h3>
                        <ul className="m-0 mt-2 list-disc space-y-1 pl-5">
                           <li>The text that action needs, as listed above</li>
                           <li>Our instructions for the task</li>
                        </ul>
                     </div>
                     <div>
                        <h3 className="m-0 text-body font-semibold text-foreground">Never sent</h3>
                        <ul className="m-0 mt-2 list-disc space-y-1 pl-5">
                           <li>Reference answers, or Premium content you haven&apos;t unlocked</li>
                           <li>Your Lesson and Problem notes</li>
                           <li>Your email, account or billing details</li>
                           <li>Other learners&apos; work</li>
                           <li>Your diagram&apos;s layout, images or edit history</li>
                        </ul>
                     </div>
                  </div>
               </section>

               <section aria-labelledby="ai-who-handles" className="mt-12">
                  <h2 id="ai-who-handles" className={HEADING}>
                     Who handles your request
                  </h2>
                  <p className="m-0 mt-3">
                     Your plan decides which AI provider handles a request. If that provider is unavailable, the action fails; it isn&apos;t sent to a different provider instead. Each provider keeps request data under its own terms, and we don&apos;t claim they keep nothing. The current providers, and what each one keeps, are on{" "}
                     <Link href={PRIVACY_HREF} className={LINK}>
                        Privacy &amp; AI Use
                     </Link>
                     .
                  </p>
               </section>

               <section aria-labelledby="ai-feedback" className="mt-12">
                  <h2 id="ai-feedback" className={HEADING}>
                     What AI feedback is, and isn&apos;t
                  </h2>
                  <p className="m-0 mt-3">
                     AI feedback is a suggestion for your practice. It can be wrong, miss something you did write or add something you didn&apos;t, so check it against what you know. It gives no numeric scores and doesn&apos;t predict how an interview will go.
                  </p>
               </section>

               <section aria-labelledby="ai-choices" className="mt-12">
                  <h2 id="ai-choices" className={HEADING}>
                     Your choices
                  </h2>
                  <ul className="m-0 mt-3 list-disc space-y-2 pl-5">
                     <li>
                        <span className="font-semibold text-foreground">You&apos;re asked first.</span> If you decline, nothing is sent and everything else keeps working. You can withdraw your AI consent later on{" "}
                        <Link href={PRIVACY_HREF} className={LINK}>
                           Privacy &amp; AI Use
                        </Link>
                        .
                     </li>
                     <li>
                        <span className="font-semibold text-foreground">Every plan has AI limits, Lifetime included.</span> See{" "}
                        <Link href="/pricing" className={LINK}>
                           Pricing
                        </Link>{" "}
                        for what each plan includes.
                     </li>
                     <li>
                        <span className="font-semibold text-foreground">AI busy or paused changes nothing about your work.</span> It stays saved and you can carry on yourself.
                     </li>
                  </ul>
               </section>

               <nav aria-label="Related" className="mt-12 flex flex-wrap gap-x-6 gap-y-2 border-t border-border pt-6">
                  <Link href={PRIVACY_HREF} className={`inline-flex min-h-11 items-center ${LINK}`}>
                     Privacy &amp; AI Use
                  </Link>
                  <Link href="/pricing" className={`inline-flex min-h-11 items-center ${LINK}`}>
                     Pricing
                  </Link>
               </nav>
            </ReadingColumn>
         </PageContainer>
         <Footer />
      </>
   );
}
