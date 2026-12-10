"use client";

import { useState, type FormEvent } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";
import { aiFailureMessage, type JdFitResult } from "@/lib/behavioral-v2/ai";
import type { BehavioralClient } from "@/lib/behavioral-v2/client";
import type { Competency, Graph } from "@/lib/behavioral-v2/types";
import { cn } from "@/lib/utils";
import { consentOutcomeMessage, useBehavioralConsent } from "./BehavioralConsentContext";
import { PremiumBadge, PricingLink } from "./PremiumGate";
import { PANEL } from "./ui";

const MAX_JD_CHARS = 20_000;
const STATUS: Record<JdFitResult["competencies"][number]["status"], { label: string; detail: string }> = {
   covered: { label: "Covered", detail: "two or more confirmed, grounded stories" },
   thin: { label: "Thin", detail: "one confirmed, grounded story" },
   gap: { label: "Gap", detail: "no confirmed, grounded story yet" },
};

type Props = {
   graph: Graph;
   client: BehavioralClient;
   competencies: readonly Competency[];
   onFindStories: (competency: Competency) => void;
   onOpenStory: (storyId: string) => void;
};

/**
 * Pasted-JD fit. The description is sent only when the owner asks; it is not saved in the graph, browser storage or
 * export. Coverage words are server-derived preparation states, never a score of the person or the employer.
 */
export function RoleFitPanel({ graph, client, competencies, onFindStories, onOpenStory }: Props) {
   const consent = useBehavioralConsent();
   const [text, setText] = useState("");
   const [pending, setPending] = useState(false);
   const [error, setError] = useState<{ message: string; entitlement?: boolean } | null>(null);
   const [result, setResult] = useState<JdFitResult | null>(null);
   const labels = new Map(competencies.filter((c) => c.framework === "general").map((c) => [c.id, c]));

   const submit = async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      if (!text.trim() || pending) return;
      setPending(true);
      setError(null);
      try {
         const outcome = await consent.ask();
         if (outcome !== "granted") {
            setResult(null);
            setError({ message: consentOutcomeMessage(outcome) });
            return;
         }
         let answer = await client.ai.jdFit({ text });
         if (answer.status === "failed" && answer.code === "ai_consent_required" && consent.active) {
            const again = await consent.ask();
            if (again !== "granted") {
               setResult(null);
               setError({ message: consentOutcomeMessage(again) });
               return;
            }
            answer = await client.ai.jdFit({ text });
         }
         if (answer.status === "ok") setResult(answer.data);
         else {
            setResult(null);
            setError({
               message: answer.status === "unauthenticated" ? "Your session has ended. Sign in again, then try again. Nothing was saved." : aiFailureMessage(answer.code, "fit", answer.info),
               entitlement: answer.status === "failed" && answer.code === "ai_not_entitled",
            });
         }
      } finally {
         setPending(false);
      }
   };

   return (
      <section aria-labelledby="bv2-jd-fit" className={`${PANEL} space-y-4`}>
         <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
               <h3 id="bv2-jd-fit" className="text-h4 font-semibold">
                  Check a job description
               </h3>
               <PremiumBadge />
            </div>
            <p className="text-muted-foreground text-sm">
               Paste text you already have. It is checked once and never saved; no link is fetched and no employer or job board is contacted. Requires Premium; <PricingLink />.
            </p>
         </div>
         <form className="space-y-3" onSubmit={(event) => void submit(event)}>
            <Field label="Job description" description={`Up to ${MAX_JD_CHARS.toLocaleString()} characters. Editing the text clears the previous check.`} required>
               <Textarea
                  rows={7}
                  value={text}
                  maxLength={MAX_JD_CHARS}
                  onChange={(event) => {
                     setText(event.target.value);
                     setResult(null);
                     setError(null);
                  }}
                  placeholder="Paste the job description here"
               />
            </Field>
            <div className="flex flex-wrap items-center gap-2">
               <Button type="submit" size="sm" className="bg-[var(--primary-text)] hover:bg-[var(--primary-text)]/90" disabled={pending || !text.trim()}>
                  {pending ? "Checking…" : "Check fit"}
               </Button>
               <span className="text-muted-foreground text-xs">Only confirmed, grounded stories count.</span>
            </div>
         </form>
         {error ? (
            <p
               role="alert"
               className={
                  error.entitlement
                     ? "rounded-lg border border-border bg-muted/40 p-3 text-sm"
                     : "rounded-lg border border-destructive/40 p-3 text-sm"
               }
            >
               {error.message}
               {error.entitlement ? (
                  <>
                     {" "}
                     <PricingLink />.
                  </>
               ) : null}
            </p>
         ) : null}
         {result ? (
            <div className="space-y-3 border-t border-border pt-4" aria-live="polite">
               <h4 className="font-semibold">Fit against your confirmed stories</h4>
               {result.competencies.length ? (
                  <ul className="divide-y divide-border rounded-xl border border-border">
                     {result.competencies.map((row) => {
                        const competency = labels.get(row.competency_id);
                        const stories = row.story_ids.flatMap((id) => graph.stories.filter((story) => story.id === id));
                        return (
                           <li key={row.competency_id} className="space-y-2 p-3">
                              <div className="flex flex-wrap items-center gap-3">
                                 <span
                                    aria-hidden="true"
                                    className={cn(
                                       "size-2.5 shrink-0 rounded-full border",
                                       row.status === "covered" && "border-primary bg-primary",
                                       row.status === "thin" && "border-primary bg-primary/40",
                                       row.status === "gap" && "border-muted-foreground border-dashed",
                                    )}
                                 />
                                 <span className="min-w-0 flex-1 font-medium">{competency?.label ?? row.competency_id}</span>
                                 <Badge variant={row.status === "covered" ? "default" : "outline"} title={STATUS[row.status].detail}>
                                    {STATUS[row.status].label}
                                 </Badge>
                                 {row.status !== "covered" && competency ? (
                                    <Button size="sm" variant="ghost" onClick={() => onFindStories(competency)} aria-label={`Find stories for ${competency.label}`}>
                                       Find stories
                                    </Button>
                                 ) : null}
                              </div>
                              <blockquote className="text-muted-foreground border-l-2 border-border pl-3 text-sm break-words">“{row.excerpt}”</blockquote>
                              {stories.length ? (
                                 <div className="flex flex-wrap gap-2">
                                    {stories.map((story) => (
                                       <Button key={story.id} size="sm" variant="outline" className="h-auto min-h-8 max-w-full flex-wrap justify-start py-1.5 text-left whitespace-normal" onClick={() => onOpenStory(story.id)}>
                                          {story.title}
                                       </Button>
                                    ))}
                                 </div>
                              ) : (
                                 <p className="text-muted-foreground text-xs">{STATUS[row.status].detail}.</p>
                              )}
                           </li>
                        );
                     })}
                  </ul>
               ) : (
                  <p className="text-muted-foreground text-sm">No general competency signal was found in the pasted description.</p>
               )}
               {result.missing.length ? (
                  <ul className="text-muted-foreground list-disc space-y-1 pl-5 text-sm">
                     {result.missing.map((item) => (
                        <li key={item}>{item}</li>
                     ))}
                  </ul>
               ) : null}
            </div>
         ) : null}
      </section>
   );
}
