import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Footer } from "@/components/layout/Footer";
import { PageContainer, ReadingColumn } from "@/components/layout/PageContainer";
import { practiceTermsAvailable } from "@/lib/practice-flag";
import { PRACTICE_AI_TERMS_VERSION, PRACTICE_TERMS_HREF } from "@/lib/practice-terms";

// Pre-release (P9 consent wiring): not indexed before practice AI is activated.
export const metadata: Metadata = {
   title: "AI interview practice and your data | InterviewNotes",
   description: "What AI-guided Problem practice sends to an AI provider, what it does not send, and how withdrawal works.",
   robots: { index: false, follow: false },
};

function Section({ title, children }: { title: string; children: React.ReactNode }) {
   return (
      <section className="mt-12 space-y-4">
         <h2 className="text-section text-foreground">{title}</h2>
         {children}
      </section>
   );
}

const LINK = "font-medium text-foreground underline underline-offset-4";

/**
 * The owner-approved learner-facing practice-ai consent document, version 2026-11-26-ai. The wording is copied unchanged from
 * specs technical-practice/practice-ai-consent.md; only markdown structure is rendered as HTML. Changing substance requires a new version.
 */
export default function PracticeAiTermsPage() {
   // Hidden unless the practice flag or the privacy access flag is on; neither enables anything (src/lib/practice-flag.ts).
   if (!practiceTermsAvailable()) notFound();
   return (
      <>
         <PageContainer as="main" className="py-12 md:py-16">
            <ReadingColumn className="text-body text-muted-foreground [&_li]:ml-5 [&_ul]:list-disc [&_ul]:space-y-2">
               <h1 className="text-title text-foreground">AI interview practice and your data</h1>
               <p className="mt-3 text-supporting">Version {PRACTICE_AI_TERMS_VERSION}</p>
               <p className="mt-3">
                  AI-guided practice is optional. You can keep using self-guided practice if you decline this consent, withdraw it later, or AI capacity is unavailable.
               </p>

               <Section title="What is sent to an AI provider">
                  <p>When you choose an AI-guided action, InterviewNotes sends the parts of your practice work needed for that action. Depending on the action, this can include:</p>
                  <ul>
                     <li>your stage answers, declared assumptions and current message;</li>
                     <li>the labels, explanations and structure of your architecture diagram, in text form;</li>
                     <li>the relevant interview messages and stage summaries;</li>
                     <li>the problem statement, rubric, released clarification answers and follow-up material needed to ground the interviewer or evaluation; and</li>
                     <li>technical instructions needed to return structured feedback.</li>
                  </ul>
                  <p>We aim to send only what the current AI action needs. Earlier stages are normally sent as short summaries, except when a check or final evaluation needs the relevant evidence.</p>
                  <p>Do not enter secrets, passwords, credentials, confidential company information, or personal information you do not have permission to share. Practice is for interview preparation, not for storing or processing confidential material.</p>
               </Section>

               <Section title="What is not sent">
                  <p>The AI request must not include:</p>
                  <ul>
                     <li>the reference answer or any Premium reference content;</li>
                     <li>content you have not unlocked, or hidden identifiers or counts for that content;</li>
                     <li>diagram coordinates, screenshots, canvas images, colours or editing history;</li>
                     <li>another learner&apos;s data;</li>
                     <li>your email, account credentials or billing details; or</li>
                     <li>audio or voice recordings. Voice has a separate consent scope and is not part of this document.</li>
                  </ul>
                  <p>Self-guided practice does not send your work to an AI provider.</p>
               </Section>

               <Section title="When data is sent">
                  <p>Data is sent only after you choose an AI feature, such as an AI interviewer turn, a stage check, an AI hint or a final evaluation. Simply opening a problem, editing your work, saving a diagram or using self-guided practice does not send your work to an AI provider.</p>
               </Section>

               <Section title="Which provider is used">
                  <ul>
                     <li>Free practice AI uses Groq.</li>
                     <li>Premium practice AI uses OpenAI.</li>
                     <li>InterviewNotes does not fall back across those providers. If the provider for your plan is unavailable, the AI action is unavailable; it is not silently sent to the other provider.</li>
                     <li>If your plan cannot be read, AI is refused rather than treated as Free or Premium.</li>
                  </ul>
               </Section>

               <Section title="How the providers handle data">
                  <p>Provider-side handling is controlled by the provider&apos;s terms, not by InterviewNotes. Those terms can change, and InterviewNotes does not claim zero retention.</p>
                  <p>
                     Groq&apos;s current public documentation says inference inputs and outputs are not retained by default, but may be temporarily logged for up to 30 days for platform reliability, compliance or abuse investigations unless the account&apos;s data controls prevent that logging. In the InterviewNotes Groq organization read on 2026-11-26, global Zero Data Retention and inference-specific Zero Data Retention were both disabled. You should therefore assume that Groq may log practice AI inputs and outputs for up to 30 days under Groq&apos;s terms. Groq&apos;s services agreement says inputs and outputs may not be used for training or fine-tuning unless the customer explicitly permits or instructs it. Batch and fine-tuning storage features were enabled in that Groq organization, but InterviewNotes practice AI must not use those features.
                  </p>
                  <p>
                     OpenAI&apos;s current public documentation says API inputs and outputs are not used to train or improve OpenAI models unless the customer opts in, while abuse-monitoring logs may be retained for up to 30 days unless a different approved control applies. In the InterviewNotes OpenAI organization read on 2026-11-26, API call logging was set to &quot;enabled per call&quot;. InterviewNotes must send OpenAI Responses API requests with <code>store: false</code> where supported so response state is not intentionally stored by the application-state feature. This setting is not a promise of zero retention: abuse-monitoring, safety, caching, legal or provider-operational retention can still apply under OpenAI&apos;s terms. No Zero Data Retention or Modified Abuse Monitoring approval was verified.
                  </p>
                  <p>
                     Both providers may use subcontractors and may process or store data outside your country. Groq documents United States Google Cloud storage for retained customer data. The InterviewNotes OpenAI project was shown as Global residency, not a regional-residency project. InterviewNotes does not claim EU or other regional processing for practice AI.
                  </p>
                  <p>
                     Provider data-handling documentation:{" "}
                     <a href="https://console.groq.com/docs/your-data" target="_blank" rel="noopener noreferrer" className={LINK}>
                        Groq: Your Data in GroqCloud
                     </a>
                     ;{" "}
                     <a href="https://developers.openai.com/api/docs/guides/your-data" target="_blank" rel="noopener noreferrer" className={LINK}>
                        OpenAI: Data controls in the OpenAI platform
                     </a>
                     . These documents describe provider-side handling; they are not InterviewNotes control evidence.
                  </p>
               </Section>

               <Section title="What InterviewNotes stores">
                  <p>
                     InterviewNotes stores your practice attempt, including generated interviewer messages, feedback and related events, until you delete them or your account is removed, as described in the separate{" "}
                     <Link href={PRACTICE_TERMS_HREF} prefetch={false} className={LINK}>
                        practice-data
                     </Link>{" "}
                     document. The AI consent record itself contains no practice content.
                  </p>
               </Section>

               <Section title="Withdrawal and deletion">
                  <p>You can withdraw this consent while practice privacy controls are available. Withdrawal:</p>
                  <ul>
                     <li>stops new AI provider requests promptly;</li>
                     <li>does not delete your saved practice work;</li>
                     <li>cannot recall a request already sent to a provider;</li>
                     <li>causes a result that returns after withdrawal to be discarded rather than stored; and</li>
                     <li>does not erase provider-side copies, which are governed by the provider&apos;s terms.</li>
                  </ul>
                  <p>Deleting an attempt, deleting all practice data or deleting your InterviewNotes account does not guarantee deletion of provider-side copies. InterviewNotes cannot recall content already transmitted to a provider.</p>
                  <p>You can export your practice work as described in the practice-data document. Export does not include hidden prompts, internal ledger rows or provider account data.</p>
               </Section>

               <Section title="Capacity and availability">
                  <p>Free AI-guided practice depends on shared provider capacity and is not guaranteed. The target allowance is two AI-guided attempts per user per UTC week, but capacity, provider limits, budget controls or safety guards may make AI unavailable. When that happens, your work remains saved and you can continue self-guided.</p>
                  <p>AI feedback can be wrong or incomplete. It is practice guidance, not a guarantee of interview performance.</p>
               </Section>
            </ReadingColumn>
         </PageContainer>
         <Footer />
      </>
   );
}
