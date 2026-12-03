"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { PageContainer } from "@/components/layout/PageContainer";
import { acceptMapping, pendingClaims, setClaimStatus } from "@/lib/experience-graph/derive";
import { SAMPLE_GRAPH } from "@/lib/experience-graph/fixture";
import type { Claim, ExperienceGraph, Story } from "@/lib/experience-graph/types";
import { CareerTimeline } from "./CareerTimeline";
import { InterviewMission } from "./InterviewMission";
import { StoryGraph } from "./StoryGraph";
import "@/components/prepare/prepare-frame.css";

export type LabView = "timeline" | "mission" | "graph";

const TABS: readonly { id: LabView; label: string; blurb: string }[] = [
    { id: "timeline", label: "Career Timeline", blurb: "Start from your career, year by year. Capture experiences, confirm facts, grow stories." },
    { id: "mission", label: "Interview Mission", blurb: "Start from an interview date. A derived plan closes gaps and rehearses what matters." },
    { id: "graph", label: "Story Graph", blurb: "Start from connections. See which experiences feed which stories and competencies." },
];

/** Shared state and actions every direction uses, so one confirmation shows up in all three views. */
export interface LabActions {
    graph: ExperienceGraph;
    decide: (claimId: string, status: "confirmed" | "rejected", text?: string) => void;
    accept: (storyId: string, competencyId: string) => void;
    addStory: (story: Story) => void;
    addClaim: (claim: Claim) => void;
}

export function BehavioralLab({ initialView }: { initialView: LabView }) {
    const [view, setView] = useState<LabView>(initialView);
    const [graph, setGraph] = useState<ExperienceGraph>(SAMPLE_GRAPH);
    const tabs = useRef<(HTMLButtonElement | null)[]>([]);

    const select = (next: LabView) => {
        setView(next);
        const url = new URL(window.location.href);
        url.searchParams.set("view", next);
        window.history.replaceState(null, "", url);
    };
    const onKey = (e: KeyboardEvent, i: number) => {
        const delta = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
        const target = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1 : delta ? (i + delta + TABS.length) % TABS.length : -1;
        if (target < 0) return;
        e.preventDefault();
        select(TABS[target].id);
        tabs.current[target]?.focus();
    };

    const actions: LabActions = {
        graph,
        decide: (id, status, text) => setGraph((g) => setClaimStatus(g, id, status, text)),
        accept: (s, c) => setGraph((g) => acceptMapping(g, s, c)),
        addStory: (story) => setGraph((g) => ({ ...g, stories: [...g.stories, story] })),
        addClaim: (claim) => setGraph((g) => ({ ...g, claims: [...g.claims, claim] })),
    };
    const pending = pendingClaims(graph).length;
    const active = TABS.find((t) => t.id === view)!;

    return (
        <div data-prepare className="min-h-[calc(100vh-4rem)]">
            <PageContainer as="main" className="py-8 md:py-12">
                <p className="mb-3 inline-flex rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted-foreground">
                    Sample data · prototype · nothing here is saved or sent
                </p>
                <h1 className="text-title font-semibold tracking-tight">Behavioral V2 lab</h1>
                <p className="mt-2 max-w-2xl text-body text-muted-foreground">
                    Three ways into the same Experience Graph for a fictional engineer. Facts suggested by AI, import or check-ins stay
                    unconfirmed until you confirm them, and only confirmed facts count toward coverage.
                </p>
                <p className="mt-2 text-sm" aria-live="polite">
                    <span className="font-medium">{pending}</span> suggested fact{pending === 1 ? "" : "s"} waiting for your confirmation.
                </p>

                <div role="tablist" aria-label="Prototype directions" className="mt-6 flex flex-wrap gap-x-6 border-b border-border">
                    {TABS.map((t, i) => (
                        <button
                            key={t.id}
                            ref={(el) => {
                                tabs.current[i] = el;
                            }}
                            role="tab"
                            id={`lab-tab-${t.id}`}
                            aria-selected={view === t.id}
                            aria-controls={`lab-panel-${t.id}`}
                            tabIndex={view === t.id ? 0 : -1}
                            onClick={() => select(t.id)}
                            onKeyDown={(e) => onKey(e, i)}
                            className={`-mb-px inline-flex min-h-11 items-center border-b-2 text-body font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                                view === t.id ? "border-[var(--primary-text)] text-foreground" : "border-transparent text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {t.label}
                        </button>
                    ))}
                </div>
                <section role="tabpanel" id={`lab-panel-${view}`} aria-labelledby={`lab-tab-${view}`} tabIndex={0} className="pt-6 focus-visible:outline-none">
                    <p className="mb-6 text-sm text-muted-foreground">{active.blurb}</p>
                    {view === "timeline" ? <CareerTimeline {...actions} /> : view === "mission" ? <InterviewMission {...actions} /> : <StoryGraph {...actions} />}
                </section>
            </PageContainer>
        </div>
    );
}
