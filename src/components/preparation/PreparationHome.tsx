"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Footer } from "@/components/layout/Footer";
import { PageContainer } from "@/components/layout/PageContainer";
import type { PreparationRepository } from "@/lib/preparation/repository";
import { preparationRepository } from "@/lib/preparation/client";
import { PreparationUnavailable } from "./PreparationUnavailable";
import type { GoalProgress, NextProblems, PreparationPlan, PreparationProfile, RecentResourceList } from "@/lib/preparation/types";
import { preparationResourceHref } from "@/lib/preparation/href";
import { ACTION_TEXT, REASON_TEXT } from "./copy";

/** A title that links to its resource when the resource has a route, plain text when it does not. */
function ResourceTitle({ resource, title, className }: { resource: import("@/lib/preparation/types").PrepResourceRef | null; title: string; className: string }) {
   const href = resource ? preparationResourceHref(resource) : null;
   if (!href) return <p className={className}>{title}</p>;
   return (
      <p className={className}>
         <Link href={href} prefetch={false} className="text-foreground underline-offset-4 hover:underline">
            {title}
         </Link>
      </p>
   );
}

/**
 * The preparation home (specs#494: screens against the contract shapes, synthetic data until the backend ships).
 * The repository seam is the whole data story: today it is the fixture; the real client replaces it wholesale.
 * Nothing on this page scores or ranks the person — goals count completions, evidence is unknown when missing.
 */

type Reads = {
   profile: PreparationProfile;
   goals: GoalProgress;
   plan: PreparationPlan;
   recent: RecentResourceList;
   next: NextProblems;
};

type State = { kind: "loading" } | { kind: "failed" } | { kind: "ready"; reads: Reads };

async function readAll(repository: PreparationRepository): Promise<Reads> {
   const [profile, goals, plan, recent, next] = await Promise.all([
      repository.readProfile(),
      repository.readGoalProgress(),
      repository.readPlan({ days: 1 }),
      repository.readRecentResources(),
      repository.readNextProblems({ limit: 3 }),
   ]);
   return { profile, goals, plan, recent, next };
}

/** A resource reference rendered honestly: the owner's label when there is one, the identifier's readable tail else. */
function referenceLabel(id: string): string {
   const tail = id.includes(".") ? id.slice(id.indexOf(".") + 1) : id;
   return tail.replace(/[-_]/g, " ");
}

function minutes(value: number): string {
   return `${value} min`;
}

export function PreparationHome({ repository: injected }: { repository?: PreparationRepository }) {
   // The seam is read here, never passed through a server page — an object with methods does not
   // serialize across the server-to-client boundary. A test injects its fixture-backed repository.
   const repository = injected ?? preparationRepository();
   const [state, setState] = useState<State>({ kind: "loading" });
   const [attempt, setAttempt] = useState(0);

   useEffect(() => {
      if (!repository) return;
      let current = true;
      readAll(repository).then(
         (reads) => current && setState({ kind: "ready", reads }),
         () => current && setState({ kind: "failed" })
      );
      return () => {
         current = false;
      };
   }, [repository, attempt]);

   if (!repository) return <PreparationUnavailable />;

   return (
      <>
         <div data-reader data-reader-surface="desk">
            <PageContainer as="main" className="py-10 md:py-14">
               <div className="mx-auto max-w-3xl">
                  <header className="mb-8 md:mb-10">
                     <p className="m-0 text-supporting font-semibold tracking-[0.12em] text-muted-foreground uppercase">Preparation</p>
                     <h1 className="m-0 mt-2.5 text-title text-balance">Your preparation, day by day.</h1>
                     {state.kind === "ready" && (state.reads.profile.target_role || state.reads.plan.inputs.interview_on) ? (
                        <p className="mt-3 mb-0 text-body text-pretty text-muted-foreground">
                           {[
                              state.reads.profile.target_role ? `Preparing for ${state.reads.profile.target_role}` : null,
                              state.reads.plan.inputs.interview_on ? `interview on ${state.reads.plan.inputs.interview_on}` : null,
                           ]
                              .filter(Boolean)
                              .join(" · ")}
                           .
                        </p>
                     ) : null}
                  </header>
                  {state.kind === "loading" ? (
                     <p role="status" className="text-body text-muted-foreground">
                        Reading your preparation…
                     </p>
                  ) : null}
                  {state.kind === "failed" ? (
                     <div role="status" className="rounded-2xl border border-border/60 bg-background p-6">
                        <p className="m-0 text-body text-foreground">Your preparation could not be read right now.</p>
                        <button
                           type="button"
                           onClick={() => {
                              setState({ kind: "loading" });
                              setAttempt((count) => count + 1);
                           }}
                           className="mt-4 inline-flex min-h-11 cursor-pointer items-center rounded-full border border-border px-5 text-[15px] font-medium text-foreground transition-micro hover:bg-muted"
                        >
                           Try again
                        </button>
                     </div>
                  ) : null}
                  {state.kind === "ready" ? <Ready reads={state.reads} /> : null}
               </div>
            </PageContainer>
            <Footer />
         </div>
      </>
   );
}

const SECTION_LINKS = [
   { href: "/prep/progress", label: "Progress" },
   { href: "/prep/mistakes", label: "Mistake notebook" },
   { href: "/prep/external", label: "External practice" },
   { href: "/prep/mocks", label: "Mock interviews" },
] as const;

function Ready({ reads }: { reads: Reads }) {
   return (
      <div className="flex flex-col gap-10">
         {/* The home leads to its sections: a dashboard that does not link anywhere is the dead end this lane exists to remove. */}
         <nav aria-label="Preparation sections">
            <ul className="m-0 flex list-none flex-wrap gap-x-6 gap-y-2 p-0">
               {SECTION_LINKS.map(({ href, label }) => (
                  <li key={href}>
                     <Link href={href} prefetch={false} className="inline-flex min-h-11 items-center text-[15px] font-medium text-[var(--primary-text)] underline-offset-4 hover:underline">
                        {label}
                     </Link>
                  </li>
               ))}
            </ul>
         </nav>
         <Today reads={reads} />
         <PlanSection plan={reads.plan} />
         <NextSection next={reads.next} />
         <RecentSection recent={reads.recent} />
      </div>
   );
}

function Today({ reads }: { reads: Reads }) {
   const { day, week } = reads.goals;
   return (
      <section aria-labelledby="prep-today-heading">
         <h2 id="prep-today-heading" className="m-0 text-lg font-semibold">
            Today
         </h2>
         <div className="mt-4 grid gap-5 sm:grid-cols-2">
            <div className="rounded-2xl border border-border/60 bg-background p-6">
               <p className="m-0 text-supporting text-muted-foreground">Items completed today</p>
               <p className="m-0 mt-2 text-2xl font-semibold text-foreground">
                  {day.completed_items}
                  {day.goal_items !== null ? <span className="text-base font-normal text-muted-foreground"> of {day.goal_items}</span> : null}
               </p>
               {day.goal_items === null ? <p className="m-0 mt-1 text-supporting text-muted-foreground">Set a daily goal to measure against.</p> : null}
            </div>
            <div className="rounded-2xl border border-border/60 bg-background p-6">
               <p className="m-0 text-supporting text-muted-foreground">Items completed this week</p>
               <p className="m-0 mt-2 text-2xl font-semibold text-foreground">
                  {week.completed_items}
                  {week.goal_items !== null ? <span className="text-base font-normal text-muted-foreground"> of {week.goal_items}</span> : null}
               </p>
            </div>
         </div>
      </section>
   );
}

function PlanSection({ plan }: { plan: PreparationPlan }) {
   const today = plan.days_out[0];
   return (
      <section aria-labelledby="prep-plan-heading">
         <h2 id="prep-plan-heading" className="m-0 text-lg font-semibold">
            Today&apos;s plan
         </h2>
         {!today || today.entries.length === 0 ? (
            <p className="mt-4 text-body text-muted-foreground">Nothing is planned for today. When there is evidence, the plan says why each item is here.</p>
         ) : (
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
               {today.entries.map((entry, index) => (
                  <li key={index} className="rounded-2xl border border-border/60 bg-background p-5">
                     <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <ResourceTitle resource={entry.resource} title={entry.title ?? ACTION_TEXT[entry.action]} className="m-0 text-body font-medium text-foreground" />
                        <p className="m-0 text-supporting text-muted-foreground">
                           {minutes(entry.planned_minutes)}
                           {entry.continues ? " · continues tomorrow" : ""}
                        </p>
                     </div>
                     <p className="m-0 mt-1.5 text-supporting text-muted-foreground">
                        {ACTION_TEXT[entry.action]}
                        {entry.reasons.length > 0 ? ` — ${entry.reasons.map((reason) => REASON_TEXT[reason.code]).join("; ")}` : ""}
                     </p>
                  </li>
               ))}
            </ul>
         )}
      </section>
   );
}

function NextSection({ next }: { next: NextProblems }) {
   return (
      <section aria-labelledby="prep-next-heading">
         <h2 id="prep-next-heading" className="m-0 text-lg font-semibold">
            Next Problems
         </h2>
         {next.items.length === 0 ? (
            <p className="mt-4 text-body text-muted-foreground">No Problem to suggest yet. {next.evidence_state === "not_enough_evidence" ? "There is not enough evidence yet to say more." : ""}</p>
         ) : (
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
               {next.items.map((item) => (
                  <li key={item.rank} className="rounded-2xl border border-border/60 bg-background p-5">
                     <ResourceTitle resource={item.resource} title={item.title} className="m-0 text-body font-medium text-foreground" />
                     <p className="m-0 mt-1.5 text-supporting text-muted-foreground">{item.reasons.map((reason) => REASON_TEXT[reason.code] + (reason.label ? ` (${reason.label})` : "")).join("; ")}</p>
                  </li>
               ))}
            </ul>
         )}
      </section>
   );
}

function RecentSection({ recent }: { recent: RecentResourceList }) {
   return (
      <section aria-labelledby="prep-recent-heading">
         <h2 id="prep-recent-heading" className="m-0 text-lg font-semibold">
            Recently viewed
         </h2>
         {recent.items.length === 0 ? (
            <p className="mt-4 text-body text-muted-foreground">Nothing viewed yet. Lessons, Problems and Knowledge you open appear here.</p>
         ) : (
            <ul className="m-0 mt-4 flex list-none flex-col gap-3 p-0">
               {recent.items.map((row, index) => (
                  <li key={index} className="rounded-2xl border border-border/60 bg-background p-5">
                     <ResourceTitle resource={row.resource} title={row.display_label ?? referenceLabel(row.resource.id)} className="m-0 text-body font-medium text-foreground" />
                     <p className="m-0 mt-1.5 text-supporting text-muted-foreground">{row.resource.kind.replace(/_/g, " ")}</p>
                  </li>
               ))}
            </ul>
         )}
      </section>
   );
}
