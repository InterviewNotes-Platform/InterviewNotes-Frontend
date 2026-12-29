import type { Metadata } from "next";
import Link from "next/link";
import { PreviewMarker, withPreviewRobots } from "@/app/_catalog/PreviewMarker";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import { ComparisonTable } from "@/components/pricing/ComparisonTable";
import { LifetimeAllowanceNotice } from "@/components/pricing/LifetimeAllowanceNotice";
import { PlanCards } from "@/components/pricing/PlanCards";
import { PurchaseEntry } from "@/components/pricing/PurchaseEntry";
import { PRICING_COPY } from "@/lib/pricing";
import { publicPageMetadata } from "@/lib/seo";

export function generateMetadata(): Metadata {
   return withPreviewRobots(
      publicPageMetadata({ title: "Pricing | InterviewNotes", description: "The InterviewNotes plans, what is free, and what Premium includes today.", path: "/pricing" })
   );
}

/** Static plan data and wording only: no entitlement, billing or catalogue read (spec §5), so it shows every reader the same page. */
export default function PricingPage() {
   return (
      <>
         <PreviewMarker />
         <div data-pricing>
            <PageContainer as="main" className="py-12 md:py-16">
               <div className="mx-auto flex max-w-4xl flex-col gap-12">
                  <header className="max-w-2xl">
                     <p className="m-0 text-xs font-semibold tracking-[0.12em] text-premium uppercase">{PRICING_COPY.title}</p>
                     <h1 className="m-0 mt-3 text-title text-balance">{PRICING_COPY.heading}</h1>
                     <p className="mt-4 mb-0 text-body text-pretty text-muted-foreground">{PRICING_COPY.lead}</p>
                  </header>

                  <PurchaseEntry />

                  <section aria-labelledby="plans-heading" className="flex flex-col gap-4">
                     <h2 id="plans-heading" className="m-0 text-section">Premium plans</h2>
                     <PlanCards />
                  </section>

                  <section aria-labelledby="free-heading" className="flex flex-col gap-3">
                     <h2 id="free-heading" className="m-0 text-section">Free</h2>
                     <p className="m-0 max-w-2xl text-body text-pretty text-muted-foreground">
                        Everything not marked Premium is free to read. Premium content is labelled wherever it appears.{" "}
                        <Link href="/tracks" className="font-medium text-foreground underline underline-offset-4">Browse the Tracks</Link> to see what is published.
                     </p>
                  </section>

                  <section aria-labelledby="compare-heading" className="flex flex-col gap-4">
                     <h2 id="compare-heading" className="m-0 text-section">What Premium includes today</h2>
                     <p className="m-0 max-w-2xl text-body text-pretty text-muted-foreground">
                        Premium opens the Lessons and Problem sections marked Premium. Labels across Tracks, Lessons, and Problems show exactly what is included, and the rest of the library stays free.
                     </p>
                     <ComparisonTable />
                  </section>

                  <section aria-labelledby="commercial-terms-heading" className="flex flex-col gap-4">
                     <h2 id="commercial-terms-heading" className="m-0 text-section">Before you buy: access, renewals, and billing</h2>
                     <dl className="m-0 grid gap-4 rounded-xl border border-border bg-surface p-6 md:grid-cols-2">
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Launch scope &amp; future AI</dt>
                           <dd className="m-0 mt-1 text-supporting text-pretty text-muted-foreground">
                              Everything not marked Premium across published Tracks, Lessons, Knowledge entries, and Problems is free to read. Premium opens the Lessons and Problem sections marked Premium. Future AI interview allowances, advanced evaluation, and limited voice are not part of launch availability and appear only after release acceptance.
                           </dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Duration &amp; renewal</dt>
                           <dd className="m-0 mt-1 text-supporting text-pretty text-muted-foreground">
                              Annual bills $50 USD every 12 months automatically until canceled. 3-year is $100 USD once for 36 months and does not renew. Lifetime is $150 USD once for permanent access and does not renew.
                              {/* The allowance notice repeats here (design re-review); nothing renders while empty. */}
                              <LifetimeAllowanceNotice />
                           </dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Cancellation &amp; upgrades</dt>
                           <dd className="m-0 mt-1 text-supporting text-pretty text-muted-foreground">
                              Cancel Annual renewal anytime in Account Billing; access continues through the end of the paid period, and you can resume before then. Existing Annual or 3-year customers can move to a longer plan at full price from Account Billing without proration.
                           </dd>
                        </div>
                        <div>
                           <dt className="text-supporting font-semibold text-foreground">Duplicate protection &amp; billing support</dt>
                           <dd className="m-0 mt-1 text-supporting text-pretty text-muted-foreground">
                              Accounts with active or confirming Premium access cannot start a second overlapping checkout. Commercial refund and tax terms are not promised on this page; send billing or refund inquiries to support@interviewnotes.io (never include card details), and manage renewals, payment recovery, and billing history in Account Billing.
                           </dd>
                        </div>
                     </dl>
                  </section>
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}
