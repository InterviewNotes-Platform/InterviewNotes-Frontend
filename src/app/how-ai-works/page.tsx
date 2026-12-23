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
const BODY = "text-body text-muted-foreground";
const LINK = "font-medium text-foreground underline underline-offset-4 hover:text-[var(--primary-text)]";

function StatusWords({ on, free }: { on: boolean; free?: boolean }) {
   return on ? (
      <span className="font-medium text-foreground">Available{free ? " · Free" : ""}</span>
   ) : (
      <span className="text-muted-foreground">Not turned on yet</span>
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
               <p className="mt-4 text-body text-pretty">
                  AI runs only when you start it, and only on the work you choose to send. Reading Lessons and Problems, and practising on your own, never use it.
               </p>
               {!allOn ? (
                  <p role="status" className="mt-4 rounded-lg border border-border bg-surface px-4 py-3 text-body text-foreground">
                     {anyOn
                        ? "Some AI features are available. Each feature below shows whether it's available."
                        : "AI features aren't turned on yet. This page describes how they'll work, so you can decide before you use them. Each feature below shows whether it's available."}
                  </p>
               ) : null}

               <section aria-labelledby="ai-request-path" className="mt-12">
                  <h2 id="ai-request-path" className={HEADING}>
                     What happens when you use an AI feature
                  </h2>
                  <ol className="m-0 mt-4 grid list-none gap-3 p-0 md:grid-cols-3">
                     <li className="rounded-lg border border-border bg-surface px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">1 · You</p>
                        <p className="m-0 mt-1">Press an AI action, such as Review or a hint. The first time, you're asked to accept Privacy &amp; AI Use.</p>
                     </li>
                     <li className="rounded-lg border border-border bg-surface px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">2 · InterviewNotes</p>
                        <p className="m-0 mt-1">Sends the text that action needs, with our instructions for the task, to the AI provider for your plan.</p>
                     </li>
                     <li className="rounded-lg border border-border bg-surface px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">3 · AI provider</p>
                        <p className="m-0 mt-1">Replies with a suggestion. It becomes part of your answer only if you apply it.</p>
                     </li>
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
                        <p className="m-0 mt-1">Draft turns your notes into a first answer. Review gives feedback on an answer you've written.</p>
                        <p className="m-0 mt-1">
                           <span className="font-medium text-foreground">Sends:</span> the question, your answer format (STAR or free form) and the text in that answer's editor.
                        </p>
                     </li>
                     <li className="rounded-lg border border-border px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">
                           Problem practice · <StatusWords on={practice} />
                        </p>
                        <p className="m-0 mt-1">An AI interviewer, stage checks, hints and a final evaluation of your attempt.</p>
                        <p className="m-0 mt-1">
                           <span className="font-medium text-foreground">Sends:</span> the parts of your attempt that action needs: your stage answers, your diagram as text, and the Problem material that grounds the feedback.
                        </p>
                     </li>
                     <li className="rounded-lg border border-border px-4 py-3">
                        <p className="m-0 text-body font-semibold text-foreground">
                           Your own AI chat · <StatusWords on={ownChat} free />
                        </p>
                        <p className="m-0 mt-1">Copy a ready-made prompt into an AI chat you choose, then paste its reply back to turn it into a checklist.</p>
                        <p className="m-0 mt-1">
                           <span className="font-medium text-foreground">Sends:</span> nothing from InterviewNotes. You copy and paste it yourself, and the reply stays in this browser. InterviewNotes doesn't check that chat's feedback.
                        </p>
                     </li>
                  </ul>
               </section>

               <section aria-labelledby="ai-sent" className="mt-12">
                  <h2 id="ai-sent" className={HEADING}>
                     What's sent, and what never is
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
                           <li>Reference answers, or Premium content you haven't unlocked</li>
                           <li>Your Lesson and Problem notes</li>
                           <li>Your email, account or billing details</li>
                           <li>Other learners' work</li>
                           <li>Your diagram's layout, images or edit history</li>
                        </ul>
                     </div>
                  </div>
               </section>

               <section aria-labelledby="ai-who-handles" className="mt-12">
                  <h2 id="ai-who-handles" className={HEADING}>
                     Who handles your request
                  </h2>
                  <p className="m-0 mt-3">
                     Your plan decides which AI provider handles a request. If that provider is unavailable, the action fails; it isn't sent to a different provider instead. Each provider keeps request data under its own terms, and we don't claim they keep nothing. The current providers, and what each one keeps, are on{" "}
                     <Link href={PRIVACY_HREF} className={LINK}>
                        Privacy &amp; AI Use
                     </Link>
                     .
                  </p>
               </section>

               <section aria-labelledby="ai-feedback" className="mt-12">
                  <h2 id="ai-feedback" className={HEADING}>
                     What AI feedback is, and isn't
                  </h2>
                  <p className="m-0 mt-3">
                     AI feedback is a suggestion for your practice. It can be wrong, miss something you did write or add something you didn't, so check it against what you know. It gives no numeric scores and doesn't predict how an interview will go.
                  </p>
               </section>

               <section aria-labelledby="ai-choices" className="mt-12">
                  <h2 id="ai-choices" className={HEADING}>
                     Your choices
                  </h2>
                  <ul className="m-0 mt-3 list-disc space-y-2 pl-5">
                     <li>
                        You're asked first. If you decline, nothing is sent and everything else keeps working. You can withdraw your AI consent later on{" "}
                        <Link href={PRIVACY_HREF} className={LINK}>
                           Privacy &amp; AI Use
                        </Link>
                        .
                     </li>
                     <li>
                        Every plan has AI limits, Lifetime included. See{" "}
                        <Link href="/pricing" className={LINK}>
                           Pricing
                        </Link>{" "}
                        for what each plan includes.
                     </li>
                     <li>If AI is busy or paused, your work stays saved and you can carry on yourself.</li>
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
