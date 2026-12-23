"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { AccountEntitlementBanner } from "@/components/pricing/AccountEntitlementBanner";
import { CheckoutPanel } from "@/components/pricing/CheckoutPanel";
import { ContextualUpgradePrompt } from "@/components/pricing/ContextualUpgradePrompt";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Disclosure } from "@/components/ui/disclosure";
import type { BillingClient } from "@/lib/billing/client";
import {
   COMMERCIAL_POLICY_FAQ,
   COMPARISON_ROWS,
   PLAN_DETAILS,
   PREMIUM_CONCEPTS,
   recommendPlan,
   type ComparisonCategory,
   type LearnerFocus,
   type LearnerTimeline,
   type PremiumConceptId,
} from "@/lib/billing/presentation";
import type { PlanKey } from "@/lib/billing/types";
import { PRICING_COPY } from "@/lib/pricing";
import { PRICING_HREF, TRACKS_ENTRY } from "@/lib/primary-navigation";

interface Props {
   initialConcept: PremiumConceptId;
   apiUrl: string | null;
   purchaseOn: boolean;
   client?: BillingClient;
   navigate?: (url: string) => void;
}

const TIMELINE_OPTIONS: readonly { id: LearnerTimeline; label: string; detail: string }[] = [
   { id: "near_term", label: "Active interview loop (3–12 months)", detail: "Focused preparation for upcoming interviews." },
   { id: "multi_season", label: "Multi-year progression (1–3 years)", detail: "Multiple recruiting cycles or a gradual track." },
   { id: "career_long", label: "Career-long reference", detail: "Keep permanent access without managing renewals." },
];

const FOCUS_OPTIONS: readonly { id: LearnerFocus; label: string; detail: string }[] = [
   { id: "tracks", label: "Technical Tracks & System Design", detail: "Structured lessons, architecture problems, and knowledge notes." },
   { id: "interview_prep", label: "Technical + Behavioral Preparation", detail: "Pair system design study with structured behavioral stories." },
   { id: "reference", label: "Long-term Engineering Reference", detail: "Return to Premium architecture material across future roles." },
];

const COMPARISON_FILTERS: readonly { id: ComparisonCategory; label: string }[] = [
   { id: "all", label: "All rows" },
   { id: "content", label: "Catalog content" },
   { id: "ai", label: "AI & voice (conditional)" },
   { id: "billing", label: "Billing & protection" },
];

function PurchaseBox({ apiUrl, purchaseOn, client, navigate }: Pick<Props, "apiUrl" | "purchaseOn" | "client" | "navigate">) {
   if (purchaseOn) {
      return <CheckoutPanel apiUrl={apiUrl} client={client} navigate={navigate} />;
   }
   return (
      <div role="status" data-purchase-entry="off" className="rounded-lg border border-border bg-surface px-5 py-4">
         <p className="m-0 text-body font-semibold text-foreground">{PRICING_COPY.unavailable}</p>
         <p className="mt-2 mb-0 text-supporting text-muted-foreground">{PRICING_COPY.unavailableDetail}</p>
      </div>
   );
}

export function PremiumConceptsShowcase({ initialConcept, apiUrl, purchaseOn, client, navigate }: Props) {
   const [activeConcept, setActiveConcept] = useState<PremiumConceptId>(initialConcept);
   const [selectedPlan, setSelectedPlan] = useState<PlanKey>("annual");
   const [comparisonFilter, setComparisonFilter] = useState<ComparisonCategory>("all");
   const [timeline, setTimeline] = useState<LearnerTimeline>("near_term");
   const [focus, setFocus] = useState<LearnerFocus>("interview_prep");
   const [prepPillar, setPrepPillar] = useState<"technical" | "behavioral">("technical");
   const [promptPreviewSurface, setPromptPreviewSurface] = useState<"catalog" | "technical-practice" | "behavioral">("catalog");
   const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);

   const concept = PREMIUM_CONCEPTS.find((item) => item.id === activeConcept) ?? PREMIUM_CONCEPTS[0];
   const activePlanDetail = PLAN_DETAILS.find((item) => item.key === selectedPlan) ?? PLAN_DETAILS[0];
   const filteredRows = comparisonFilter === "all" ? COMPARISON_ROWS : COMPARISON_ROWS.filter((row) => row.category === comparisonFilter);
   const recommendation = recommendPlan(timeline, focus);

   const selectConcept = (id: PremiumConceptId) => {
      setActiveConcept(id);
      if (typeof window !== "undefined") {
         const url = new URL(window.location.href);
         url.searchParams.set("concept", id);
         window.history.replaceState({}, "", `${url.pathname}${url.search}`);
      }
   };

   const onTabKeyDown = (event: React.KeyboardEvent<HTMLButtonElement>, index: number) => {
      let nextIndex: number | null = null;
      if (event.key === "ArrowRight") nextIndex = (index + 1) % PREMIUM_CONCEPTS.length;
      else if (event.key === "ArrowLeft") nextIndex = (index - 1 + PREMIUM_CONCEPTS.length) % PREMIUM_CONCEPTS.length;
      else if (event.key === "Home") nextIndex = 0;
      else if (event.key === "End") nextIndex = PREMIUM_CONCEPTS.length - 1;
      if (nextIndex === null) return;
      event.preventDefault();
      const target = PREMIUM_CONCEPTS[nextIndex];
      selectConcept(target.id);
      tabRefs.current[nextIndex]?.focus();
   };

   return (
      <div className="mx-auto flex max-w-5xl flex-col gap-10">
         <header className="flex flex-col gap-4 border-b border-border pb-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
               <div className="flex flex-wrap items-center gap-2.5">
                  <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">Premium Concepts</p>
                  <Badge variant="outline">Review-only concept surface</Badge>
               </div>
               <div className="flex flex-wrap items-center gap-4 text-supporting">
                  <Link href={PRICING_HREF} className="font-medium text-foreground underline underline-offset-4">Production Pricing</Link>
                  <Link href="/account/billing" className="font-medium text-foreground underline underline-offset-4">Account Billing</Link>
               </div>
            </div>
            <div className="max-w-3xl">
               <h1 className="m-0 text-title text-balance">Explore four interactive Premium experiences</h1>
               <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                  Review-only concepts gated off in production; the single public commercial experience lives at Pricing. Every concept uses the approved USD plans (Annual $50/year, 3-year $100 one-time, Lifetime $150 one-time), honest launch availability, and the live checkout and account-billing flow.
               </p>
            </div>
            <div role="tablist" aria-label="Premium page concepts" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
               {PREMIUM_CONCEPTS.map((item, index) => {
                  const selected = item.id === activeConcept;
                  return (
                     <button
                        key={item.id}
                        ref={(element) => {
                           tabRefs.current[index] = element;
                        }}
                        id={`concept-tab-${item.id}`}
                        type="button"
                        role="tab"
                        aria-selected={selected}
                        aria-controls={`concept-panel-${item.id}`}
                        tabIndex={selected ? 0 : -1}
                        onClick={() => selectConcept(item.id)}
                        onKeyDown={(event) => onTabKeyDown(event, index)}
                        className={`min-h-11 rounded-lg border px-3.5 py-2.5 text-left text-sm font-medium transition-micro ${
                           selected
                              ? "border-primary bg-primary text-primary-foreground"
                              : "border-border bg-surface text-foreground hover:bg-accent"
                        }`}
                     >
                        {item.label}
                     </button>
                  );
               })}
            </div>
         </header>

         <AccountEntitlementBanner apiUrl={apiUrl} client={client} signInRedirect="/pricing/concepts" />

         <section
            id={`concept-panel-${concept.id}`}
            role="tabpanel"
            aria-labelledby={`concept-tab-${concept.id}`}
            data-concept-panel={concept.id}
            className="flex flex-col gap-8"
         >
            <div className="max-w-3xl">
               <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">{concept.eyebrow}</p>
               <h2 className="m-0 mt-2 text-section text-balance">{concept.heading}</h2>
               <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">{concept.lead}</p>
            </div>

            {activeConcept === "product-value" ? (
               <div className="flex flex-col gap-8">
                  <div className="grid gap-4 md:grid-cols-3">
                     <article className="rounded-lg border border-border bg-surface p-5">
                        <p className="m-0 text-xs font-semibold tracking-[0.1em] text-premium uppercase">Free stays substantial</p>
                        <h3 className="m-0 mt-2 text-subsection">Public catalog &amp; clear labels</h3>
                        <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                           Read public Tracks, Lessons, Knowledge entries, and Problems free. Catalog labels identify Premium Lessons and Problem sections clearly.
                        </p>
                     </article>
                     <article className="rounded-lg border border-border bg-surface p-5">
                        <p className="m-0 text-xs font-semibold tracking-[0.1em] text-premium uppercase">What Premium adds today</p>
                        <h3 className="m-0 mt-2 text-subsection">All content marked Premium</h3>
                        <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                           Unlocks the Lessons and Problem sections marked Premium across the library. Self-guided practice terms will be shown here when Practice launches.
                        </p>
                     </article>
                     <article className="rounded-lg border border-border bg-surface p-5">
                        <p className="m-0 text-xs font-semibold tracking-[0.1em] text-premium uppercase">Honest AI boundary</p>
                        <h3 className="m-0 mt-2 text-subsection">No unapproved promises</h3>
                        <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                           AI interview allowances, advanced evaluation, and limited voice appear only after release acceptance and measured cost approval.{" "}
                           <Link href="/how-ai-works" className="font-medium text-foreground underline underline-offset-4 hover:text-[var(--primary-text)]">
                              How AI works
                           </Link>
                        </p>
                     </article>
                  </div>

                  <div className="rounded-lg border border-border bg-surface p-5">
                     <div className="flex flex-wrap items-center justify-between gap-3">
                        <h3 className="m-0 text-subsection">Inspect plan terms before buying</h3>
                        <div className="flex flex-wrap gap-2" role="group" aria-label="Select a plan to inspect terms">
                           {PLAN_DETAILS.map((plan) => (
                              <Button
                                 key={plan.key}
                                 type="button"
                                 variant={selectedPlan === plan.key ? "default" : "outline"}
                                 onClick={() => setSelectedPlan(plan.key)}
                                 aria-pressed={selectedPlan === plan.key}
                                 className="min-h-11 px-4"
                              >
                                 {plan.name} · {plan.amount}
                              </Button>
                           ))}
                        </div>
                     </div>
                     <dl className="mt-5 mb-0 grid gap-4 border-t border-border pt-5 sm:grid-cols-2">
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Price & billing</dt>
                           <dd className="m-0 mt-1 text-supporting text-muted-foreground">{activePlanDetail.amount} {activePlanDetail.unit}</dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Access duration</dt>
                           <dd className="m-0 mt-1 text-supporting text-muted-foreground">{activePlanDetail.duration}</dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Renewal behavior</dt>
                           <dd className="m-0 mt-1 text-supporting text-muted-foreground">{activePlanDetail.renewal}</dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Cancellation & upgrades</dt>
                           <dd className="m-0 mt-1 text-supporting text-muted-foreground">{activePlanDetail.cancellation} {activePlanDetail.upgradePath}</dd>
                        </div>
                     </dl>
                  </div>
               </div>
            ) : null}

            {activeConcept === "comparison" ? (
               <div className="flex flex-col gap-8">
                  <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter comparison rows">
                     {COMPARISON_FILTERS.map((filter) => (
                        <Button
                           key={filter.id}
                           type="button"
                           variant={comparisonFilter === filter.id ? "default" : "outline"}
                           aria-pressed={comparisonFilter === filter.id}
                           onClick={() => setComparisonFilter(filter.id)}
                           className="min-h-11 px-4"
                        >
                           {filter.label}
                        </Button>
                     ))}
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border bg-surface p-4">
                     <table className="w-full min-w-[34rem] border-collapse text-left text-supporting">
                        <caption className="mb-3 text-left text-body font-semibold text-foreground">Free versus Premium capability matrix</caption>
                        <thead>
                           <tr className="border-b border-border">
                              <th scope="col" className="w-[50%] py-3 pr-4 font-semibold text-foreground">Capability</th>
                              <th scope="col" className="w-[25%] py-3 pr-4 font-semibold text-foreground">Free</th>
                              <th scope="col" className="w-[25%] py-3 font-semibold text-foreground">Premium (Annual / 3-year / Lifetime)</th>
                           </tr>
                        </thead>
                        <tbody>
                           {filteredRows.map((row) => (
                              <tr key={row.id} className="border-b border-border/60 align-top last:border-b-0">
                                 <th scope="row" className="py-3 pr-4 font-medium text-foreground">
                                    <div>{row.label}</div>
                                    <p className="mt-1 mb-0 font-normal text-muted-foreground">{row.detail}</p>
                                 </th>
                                 <td className="py-3 pr-4 text-muted-foreground">{row.free}</td>
                                 <td className="py-3 font-medium text-foreground">{row.premium}</td>
                              </tr>
                           ))}
                        </tbody>
                     </table>
                  </div>

                  <div className="overflow-x-auto rounded-lg border border-border bg-surface p-4">
                     <table className="w-full min-w-[34rem] border-collapse text-left text-supporting">
                        <caption className="mb-3 text-left text-body font-semibold text-foreground">Plan duration and billing terms comparison</caption>
                        <thead>
                           <tr className="border-b border-border">
                              <th scope="col" className="py-3 pr-4 font-semibold text-foreground">Plan</th>
                              <th scope="col" className="py-3 pr-4 font-semibold text-foreground">Price (USD)</th>
                              <th scope="col" className="py-3 pr-4 font-semibold text-foreground">Access lasts</th>
                              <th scope="col" className="py-3 pr-4 font-semibold text-foreground">Renewal</th>
                              <th scope="col" className="py-3 font-semibold text-foreground">Upgrade path</th>
                           </tr>
                        </thead>
                        <tbody>
                           {PLAN_DETAILS.map((plan) => (
                              <tr key={plan.key} className="border-b border-border/60 align-top last:border-b-0">
                                 <th scope="row" className="py-3 pr-4 font-semibold text-foreground">{plan.name}</th>
                                 <td className="py-3 pr-4 text-foreground">{plan.amount} {plan.unit}</td>
                                 <td className="py-3 pr-4 text-muted-foreground">{plan.duration}</td>
                                 <td className="py-3 pr-4 text-muted-foreground">{plan.renewal}</td>
                                 <td className="py-3 text-muted-foreground">{plan.upgradePath}</td>
                              </tr>
                           ))}
                        </tbody>
                     </table>
                  </div>
               </div>
            ) : null}

            {activeConcept === "personalized" ? (
               <div className="grid gap-6 lg:grid-cols-12">
                  <div className="flex flex-col gap-6 rounded-lg border border-border bg-surface p-5 lg:col-span-7">
                     <fieldset className="m-0 border-0 p-0">
                        <legend className="text-body font-semibold text-foreground">1. How long do you expect to prepare?</legend>
                        <div className="mt-3 grid gap-2.5">
                           {TIMELINE_OPTIONS.map((option) => {
                              const active = timeline === option.id;
                              return (
                                 <button
                                    key={option.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setTimeline(option.id)}
                                    className={`min-h-11 rounded-md border px-4 py-3 text-left transition-micro ${
                                       active ? "border-primary bg-background text-foreground" : "border-border bg-transparent text-foreground hover:bg-background/60"
                                    }`}
                                 >
                                    <div className="flex items-center justify-between gap-2">
                                       <span className="text-sm font-semibold">{option.label}</span>
                                       {active ? <Badge variant="secondary">Selected</Badge> : null}
                                    </div>
                                    <p className="mt-1 mb-0 text-supporting text-muted-foreground">{option.detail}</p>
                                 </button>
                              );
                           })}
                        </div>
                     </fieldset>

                     <fieldset className="m-0 border-0 p-0">
                        <legend className="text-body font-semibold text-foreground">2. What is your main study focus?</legend>
                        <div className="mt-3 grid gap-2.5">
                           {FOCUS_OPTIONS.map((option) => {
                              const active = focus === option.id;
                              return (
                                 <button
                                    key={option.id}
                                    type="button"
                                    aria-pressed={active}
                                    onClick={() => setFocus(option.id)}
                                    className={`min-h-11 rounded-md border px-4 py-3 text-left transition-micro ${
                                       active ? "border-primary bg-background text-foreground" : "border-border bg-transparent text-foreground hover:bg-background/60"
                                    }`}
                                 >
                                    <div className="flex items-center justify-between gap-2">
                                       <span className="text-sm font-semibold">{option.label}</span>
                                       {active ? <Badge variant="secondary">Selected</Badge> : null}
                                    </div>
                                    <p className="mt-1 mb-0 text-supporting text-muted-foreground">{option.detail}</p>
                                 </button>
                              );
                           })}
                        </div>
                     </fieldset>
                  </div>

                  <aside aria-live="polite" data-recommended-plan={recommendation.plan} className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-surface p-5 lg:col-span-5">
                     <div>
                        <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">Suggested fit</p>
                        <h3 className="m-0 mt-2 text-subsection text-foreground">{recommendation.headline}</h3>
                        <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">{recommendation.rationale}</p>
                        <p className="mt-3 mb-0 text-supporting text-muted-foreground">{recommendation.durationNote}</p>
                     </div>
                     <div className="rounded-md border border-border bg-background p-4 text-supporting text-muted-foreground">
                        All three plans unlock the exact same Premium content. You can still choose any of the three approved plans in checkout below.
                     </div>
                  </aside>
               </div>
            ) : null}

            {activeConcept === "interview-prep" ? (
               <div className="flex flex-col gap-6">
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Select interview preparation pillar">
                     <Button
                        type="button"
                        variant={prepPillar === "technical" ? "default" : "outline"}
                        aria-pressed={prepPillar === "technical"}
                        onClick={() => setPrepPillar("technical")}
                        className="min-h-11 px-4"
                     >
                        Technical & System Design Practice
                     </Button>
                     <Button
                        type="button"
                        variant={prepPillar === "behavioral" ? "default" : "outline"}
                        aria-pressed={prepPillar === "behavioral"}
                        onClick={() => setPrepPillar("behavioral")}
                        className="min-h-11 px-4"
                     >
                        Behavioral Story Memory & Prep
                     </Button>
                  </div>

                  {prepPillar === "technical" ? (
                     <div className="grid gap-4 md:grid-cols-2">
                        <article className="rounded-lg border border-border bg-surface p-5">
                           <Badge variant="outline">Included on Free</Badge>
                           <h3 className="m-0 mt-3 text-subsection">Public technical tracks &amp; catalog</h3>
                           <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                              Read public Lessons, Knowledge entries, and Problems free. Self-guided practice terms will be shown here when Practice launches.
                           </p>
                        </article>
                        <article className="rounded-lg border border-border bg-surface p-5">
                           <Badge variant="secondary">Premium scope</Badge>
                           <h3 className="m-0 mt-3 text-subsection">All Premium Lessons &amp; Problem sections</h3>
                           <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                              Unlocks the Lessons and Problem sections marked Premium across tracks. AI technical evaluation and allowances become available only after release acceptance — capacity limits never trigger an upgrade prompt.
                           </p>
                        </article>
                     </div>
                  ) : (
                     <div className="grid gap-4 md:grid-cols-2">
                        <article className="rounded-lg border border-border bg-surface p-5">
                           <Badge variant="outline">Preservation boundary (when available)</Badge>
                           <h3 className="m-0 mt-3 text-subsection">Behavioral story memory &amp; full data control</h3>
                           <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                              When Behavioral preparation is available, your experiences, confirmed facts, story maps, exports, deletion, and manual preparation remain available without Premium. Upgrade prompts never imply data loss.
                           </p>
                        </article>
                        <article className="rounded-lg border border-border bg-surface p-5">
                           <Badge variant="secondary">Conditional AI & voice roadmap</Badge>
                           <h3 className="m-0 mt-3 text-subsection">Server-governed AI & voice allowances</h3>
                           <p className="mt-2 mb-0 text-supporting text-pretty text-muted-foreground">
                              AI behavioral interview allowances, advanced evaluation within limits, and limited voice practice are gated behind release acceptance and measured AI cost quotas. Only an explicit server entitlement denial routes here.
                           </p>
                        </article>
                     </div>
                  )}

                  <div className="flex flex-col gap-4 rounded-lg border border-border bg-background p-5">
                     <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                           <h3 className="m-0 text-subsection">Shared contextual upgrade prompt preview</h3>
                           <p className="mt-1 mb-0 text-supporting text-muted-foreground">
                              Consistent prompt pattern shared across Catalog, Technical Practice, and Behavioral V2 — no embedded prices, clear data reassurance, and honest purchase-state handling.
                           </p>
                        </div>
                        <div className="flex flex-wrap gap-2" role="group" aria-label="Preview upgrade prompt surface">
                           <Button type="button" size="sm" aria-pressed={promptPreviewSurface === "catalog"} variant={promptPreviewSurface === "catalog" ? "default" : "outline"} onClick={() => setPromptPreviewSurface("catalog")} className="min-h-11 px-3">Catalog</Button>
                           <Button type="button" size="sm" aria-pressed={promptPreviewSurface === "technical-practice"} variant={promptPreviewSurface === "technical-practice" ? "default" : "outline"} onClick={() => setPromptPreviewSurface("technical-practice")} className="min-h-11 px-3">Technical Practice</Button>
                           <Button type="button" size="sm" aria-pressed={promptPreviewSurface === "behavioral"} variant={promptPreviewSurface === "behavioral" ? "default" : "outline"} onClick={() => setPromptPreviewSurface("behavioral")} className="min-h-11 px-3">Behavioral V2</Button>
                        </div>
                     </div>
                     <ContextualUpgradePrompt
                        surface={promptPreviewSurface}
                        reason={promptPreviewSurface === "catalog" ? "premium_content" : "ai_not_entitled"}
                        actionLabel={promptPreviewSurface === "behavioral" ? "run AI story feedback" : promptPreviewSurface === "technical-practice" ? "request AI design critique" : undefined}
                        purchaseAvailable={purchaseOn}
                     />
                  </div>
               </div>
            ) : null}

            <section aria-labelledby="concepts-checkout-heading" className="flex flex-col gap-4">
               <h3 id="concepts-checkout-heading" className="m-0 text-subsection">Choose a plan</h3>
               <PurchaseBox apiUrl={apiUrl} purchaseOn={purchaseOn} client={client} navigate={navigate} />
            </section>
         </section>

         <section aria-labelledby="commercial-faq-heading" className="flex flex-col gap-2 border-t border-border pt-8">
            <h2 id="commercial-faq-heading" className="m-0 text-section">Before you buy: access, renewals, upgrades, and support</h2>
            <p className="mt-1 mb-4 max-w-3xl text-body text-pretty text-muted-foreground">
               Plain answers covering what you receive, how long each plan lasts, renewal and cancellation rules, billing support, and duplicate-purchase protection.
            </p>
            <div className="divide-y divide-border rounded-lg border border-border bg-surface px-5">
               {COMMERCIAL_POLICY_FAQ.map((item) => (
                  <Disclosure key={item.id} title={item.question} compact level="h3">
                     <p className="mt-0 mb-4 text-body text-pretty text-muted-foreground">{item.answer}</p>
                  </Disclosure>
               ))}
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-4 text-supporting">
               <Link href={TRACKS_ENTRY} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">Browse the Tracks</Link>
               <Link href={PRICING_HREF} className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">View standard Pricing</Link>
               <Link href="/account/billing" className="inline-flex min-h-11 items-center font-medium text-foreground underline underline-offset-4">Manage existing subscription</Link>
            </div>
         </section>
      </div>
   );
}
