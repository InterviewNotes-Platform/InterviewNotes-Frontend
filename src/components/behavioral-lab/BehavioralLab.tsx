"use client";

import { type KeyboardEvent, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { PageContainer } from "@/components/layout/PageContainer";
import { acceptMapping, correctClaim, editStory, markReviewed, pendingClaims, setClaimStatus, staleStories } from "@/lib/experience-graph/derive";
import { applyCapture, type CaptureSuggestion } from "@/lib/experience-graph/fake-provider";
import { SAMPLE_GRAPH } from "@/lib/experience-graph/fixture";
import { readSaved, STORAGE_KEY, writeSaved } from "@/lib/experience-graph/storage";
import type { Claim, ClaimKind, ExperienceGraph, Story } from "@/lib/experience-graph/types";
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
    decide: (claimId: string, status: "confirmed" | "rejected", text?: string, kind?: ClaimKind) => void;
    accept: (storyId: string, competencyId: string) => void;
    addStory: (story: Story) => void;
    editStory: (storyId: string, edit: Pick<Story, "title" | "situation" | "action">) => void;
    addClaim: (claim: Claim) => void;
    correct: (claimId: string, text: string) => void;
    capture: (suggestion: CaptureSuggestion) => void;
}

/** Synthetic lab state survives a reload in this browser only; it never leaves the device. */
/** Undo is in memory only (lost on reload); the product keeps durable claim revisions instead. */
const HISTORY_LIMIT = 20;

const PERSONAS: readonly { id: string; label: string; view: LabView; journey: string }[] = [
    { id: "active", label: "Interviewing soon", view: "mission", journey: "Pick the interview, confirm the facts it needs, rehearse, then debrief." },
    { id: "continuous", label: "Staying ready", view: "timeline", journey: "Add what happened this month, confirm it, and keep stories current." },
    { id: "promotion", label: "Going for promotion", view: "timeline", journey: "Switch to the Inside lens and see which ladder criteria have confirmed evidence." },
];

function StaleStory({ graph, story, onSave }: { graph: ExperienceGraph; story: Story; onSave: (edit: Partial<Pick<Story, "situation" | "action">>) => void }) {
    const [initial] = useState({ situation: story.situation, action: story.action });
    const [situation, setSituation] = useState(story.situation);
    const [action, setAction] = useState(story.action);
    const corrected = graph.claims.filter((c) => story.claimIds.includes(c.id) && (c.version ?? 1) > (story.claimVersions?.[c.id] ?? 1));
    return (
        <li className="rounded-md border border-border p-3 text-sm">
            <p className="font-medium">{story.title}</p>
            <p className="mt-1 text-xs text-muted-foreground">Corrected fact{corrected.length === 1 ? "" : "s"}:</p>
            <ul className="list-disc pl-5 text-xs">
                {corrected.map((c) => (
                    <li key={c.id}>{c.text}</li>
                ))}
            </ul>
            <form
                className="mt-2 space-y-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    // Only fields edited here are written, so an edit saved elsewhere meanwhile is kept.
                    onSave({
                        ...(situation !== initial.situation && { situation }),
                        ...(action !== initial.action && { action }),
                    });
                }}
            >
                <label className="block text-xs font-medium">
                    Situation
                    <Textarea className="mt-1" rows={2} value={situation} onChange={(e) => setSituation(e.target.value)} />
                </label>
                <label className="block text-xs font-medium">
                    Action
                    <Textarea className="mt-1" rows={2} value={action} onChange={(e) => setAction(e.target.value)} />
                </label>
                <Button size="sm" variant="outline" type="submit">
                    Save and mark reviewed
                </Button>
            </form>
        </li>
    );
}

export function BehavioralLab({ initialView }: { initialView: LabView }) {
    const [view, setView] = useState<LabView>(initialView);
    const [graph, setGraphState] = useState<ExperienceGraph>(SAMPLE_GRAPH);
    const [history, setHistory] = useState<ExperienceGraph[]>([]);
    const [persona, setPersona] = useState<string | null>(null);
    const [restored, setRestored] = useState(false);

    useEffect(() => {
        const saved = readSaved();
        // eslint-disable-next-line react-hooks/set-state-in-effect -- restoring browser-only state after hydration
        if (saved) setGraphState(saved);
        setRestored(true);
        // Another open lab tab saved: adopt its graph rather than overwrite it on the next edit here.
        const onStorage = (e: StorageEvent) => {
            if (e.key !== STORAGE_KEY) return;
            const next = readSaved();
            setGraphState(next ?? SAMPLE_GRAPH);
            setHistory([]);
        };
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);
    useEffect(() => {
        // Only after the restore has rendered, so the sample never overwrites saved state.
        if (restored) writeSaved(graph);
    }, [graph, restored]);

    const setGraph = (update: (g: ExperienceGraph) => ExperienceGraph) => {
        setHistory((h) => [...h.slice(-(HISTORY_LIMIT - 1)), graph]);
        setGraphState(update(graph));
    };
    const undo = () => {
        const previous = history.at(-1);
        if (!previous) return;
        setHistory((h) => h.slice(0, -1));
        setGraphState(previous);
    };
    const reset = () => {
        setHistory([]);
        setGraphState(SAMPLE_GRAPH);
    };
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
        decide: (id, status, text, kind) => setGraph((g) => setClaimStatus(g, id, status, text, kind)),
        accept: (s, c) => setGraph((g) => acceptMapping(g, s, c)),
        addStory: (story) => setGraph((g) => ({ ...g, stories: [...g.stories, story] })),
        editStory: (id, edit) => setGraph((g) => editStory(g, id, edit)),
        addClaim: (claim) => setGraph((g) => ({ ...g, claims: [...g.claims, claim] })),
        correct: (id, text) => setGraph((g) => correctClaim(g, id, text)),
        capture: (suggestion) => setGraph((g) => applyCapture(g, suggestion)),
    };
    const stale = staleStories(graph);
    const pending = pendingClaims(graph).length;
    const active = TABS.find((t) => t.id === view)!;

    return (
        <div data-prepare className="min-h-[calc(100vh-4rem)]">
            <PageContainer as="main" className="py-8 md:py-12">
                <p className="mb-3 inline-flex rounded-full border border-border bg-surface px-3 py-1 text-xs font-medium text-muted-foreground">
                    Sample data · prototype · kept only in this browser, never sent
                </p>
                <h1 className="text-title font-semibold tracking-tight">Behavioral V2 lab</h1>
                <p className="mt-2 max-w-2xl text-body text-muted-foreground">
                    Three ways into the same Experience Graph for a fictional engineer. Facts suggested by AI, import or check-ins stay
                    unconfirmed until you confirm them, and only confirmed facts count toward coverage.
                </p>
                <p className="mt-2 text-sm" aria-live="polite">
                    <span className="font-medium">{pending}</span> suggested fact{pending === 1 ? "" : "s"} waiting for your confirmation.
                </p>

                <div className="mt-3 flex flex-wrap gap-2">
                    <Button size="sm" variant="outline" onClick={undo} disabled={!history.length}>
                        Undo last change
                    </Button>
                    <Button size="sm" variant="ghost" onClick={reset}>
                        Reset sample
                    </Button>
                </div>

                <fieldset className="mt-6">
                    <legend className="text-sm font-medium">What brings you here?</legend>
                    <div className="mt-2 flex flex-wrap gap-2">
                        {PERSONAS.map((p) => (
                            <label key={p.id} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${persona === p.id ? "border-[var(--primary-text)] bg-card" : "border-border"}`}>
                                <input
                                    type="radio"
                                    name="persona"
                                    className="sr-only"
                                    checked={persona === p.id}
                                    onChange={() => {
                                        setPersona(p.id);
                                        select(p.view);
                                    }}
                                />
                                {p.label}
                            </label>
                        ))}
                    </div>
                    {persona ? <p className="mt-2 text-sm text-muted-foreground">{PERSONAS.find((p) => p.id === persona)!.journey}</p> : null}
                </fieldset>

                {stale.length ? (
                    <section id="stale-review" aria-labelledby="stale-h" className="mt-6 scroll-mt-20 rounded-lg border border-amber-600/60 bg-card p-4">
                        <h2 id="stale-h" tabIndex={-1} className="text-sm font-semibold">
                            {stale.length} stor{stale.length === 1 ? "y uses" : "ies use"} a fact you corrected
                        </h2>
                        <p className="mt-1 text-xs text-muted-foreground">The stories were not changed. Reread each against the corrected fact, edit it if needed, then save it as reviewed.</p>
                        <ul className="mt-2 space-y-2">
                            {stale.map((st) => (
                                <StaleStory
                                    key={st.id}
                                    graph={graph}
                                    story={st}
                                    onSave={(edit) =>
                                        setGraph((g) => markReviewed({ ...g, stories: g.stories.map((x) => (x.id === st.id ? { ...x, ...edit } : x)) }, st.id))
                                    }
                                />
                            ))}
                        </ul>
                    </section>
                ) : null}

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
