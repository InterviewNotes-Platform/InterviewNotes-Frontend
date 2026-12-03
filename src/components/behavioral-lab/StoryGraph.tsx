"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { actionOf, claimsOf, coverageOf, isGrounded, isStale, neighbours, openFacts, resultOf, storiesFor } from "@/lib/experience-graph/derive";
import type { Framework, Story } from "@/lib/experience-graph/types";
import { Textarea } from "@/components/ui/textarea";
import type { LabActions } from "./BehavioralLab";
import { ClaimCard, CoverageBadge } from "./ClaimCard";

type Filter = Framework | "all";

const ROW = 76;
const TOP = 64;
const COL_X = [0, 36, 72];
const COL_W = 28;

/** Direction C: the connections are the spine. Experiences → stories → competencies, with a detail panel for the selection. */
export function StoryGraph({ graph, decide, accept, editStory }: LabActions) {
    const [filter, setFilter] = useState<Filter>("amazon_lp");
    const [selected, setSelected] = useState<string | null>("s-dualwrite");

    const comps = graph.competencies.filter((c) => filter === "all" || c.framework === filter);
    const compIds = new Set(comps.map((c) => c.id));
    const maps = graph.mappings.filter((m) => compIds.has(m.competencyId));
    const columns = [
        graph.experiences.map((e) => ({ id: e.id, label: e.title, meta: e.organization })),
        graph.stories.map((s) => ({ id: s.id, label: s.title, meta: isStale(graph, s) ? "Needs review" : isGrounded(graph, s) ? "Ready" : needsLabel(openFacts(graph, s).length) })),
        comps.map((c) => ({ id: c.id, label: c.label, meta: coverageOf(graph, c.id) })),
    ];
    const pos = new Map<string, { col: number; y: number }>();
    columns.forEach((col, ci) => col.forEach((n, i) => pos.set(n.id, { col: ci, y: TOP + i * ROW })));
    const height = TOP + Math.max(...columns.map((c) => c.length)) * ROW;
    const lit = selected ? neighbours({ ...graph, mappings: maps }, selected) : null;

    const edges = [
        ...graph.stories.flatMap((s) => s.experienceIds.map((e) => ({ from: e, to: s.id, dashed: false }))),
        ...maps.map((m) => ({ from: m.storyId, to: m.competencyId, dashed: !m.accepted })),
    ];

    return (
        <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
            <div>
                <fieldset className="mb-4">
                    <legend className="text-sm font-medium">Competency framework</legend>
                    <div className="mt-2 inline-flex flex-wrap rounded-md border border-border p-0.5">
                        {(
                            [
                                ["amazon_lp", "Amazon Leadership Principles"],
                                ["google", "Google"],
                                ["all", "All"],
                            ] as const
                        ).map(([v, label]) => (
                            <label key={v} className={`cursor-pointer rounded px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${filter === v ? "bg-surface font-medium" : "text-muted-foreground"}`}>
                                <input type="radio" name="framework" className="sr-only" checked={filter === v} onChange={() => setFilter(v)} />
                                {label}
                            </label>
                        ))}
                    </div>
                </fieldset>
                <p className="mb-3 text-xs text-muted-foreground">Solid lines are accepted links; dashed lines are suggested mappings waiting for you.</p>

                <div className="relative md:min-h-[var(--h)]" style={{ ["--h" as string]: `${height}px` }}>
                    <svg aria-hidden className="pointer-events-none absolute inset-0 hidden size-full md:block" viewBox={`0 0 100 ${height}`} preserveAspectRatio="none">
                        {edges.map((e) => {
                            const a = pos.get(e.from);
                            const b = pos.get(e.to);
                            if (!a || !b) return null;
                            const on = !lit || (lit.has(e.from) && lit.has(e.to));
                            const x1 = COL_X[a.col] + COL_W;
                            const x2 = COL_X[b.col];
                            const y1 = a.y + 28;
                            const y2 = b.y + 28;
                            return (
                                <path
                                    key={`${e.from}-${e.to}`}
                                    d={`M${x1},${y1} C${(x1 + x2) / 2},${y1} ${(x1 + x2) / 2},${y2} ${x2},${y2}`}
                                    fill="none"
                                    vectorEffect="non-scaling-stroke"
                                    strokeWidth={on && lit ? 2 : 1}
                                    strokeDasharray={e.dashed ? "4 4" : undefined}
                                    className={on ? "stroke-[var(--primary-text)]" : "stroke-border"}
                                    opacity={on ? 1 : 0.5}
                                />
                            );
                        })}
                    </svg>
                    {(["Experiences", "Stories", "Competencies"] as const).map((title, ci) => (
                        <section key={title} aria-label={title} className="mb-6 md:contents">
                            <h2 className="mb-2 text-sm font-semibold md:absolute md:top-0 md:mb-0" style={{ left: `${COL_X[ci]}%` }}>
                                {title}
                            </h2>
                            <ul className="space-y-2 md:contents">
                                {columns[ci].map((n) => {
                                    const p = pos.get(n.id)!;
                                    const dim = lit && !lit.has(n.id);
                                    return (
                                        <li key={n.id} className="md:absolute md:h-14 md:[left:var(--x)] md:[top:var(--y)] md:[width:var(--w)]" style={{ ["--y" as string]: `${p.y}px`, ["--x" as string]: `${COL_X[ci]}%`, ["--w" as string]: `${COL_W}%` }}>
                                            <button
                                                type="button"
                                                aria-pressed={selected === n.id}
                                                onClick={() => setSelected(selected === n.id ? null : n.id)}
                                                className={`relative flex h-14 w-full flex-col justify-center overflow-hidden rounded-lg border px-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${
                                                    selected === n.id ? "border-[var(--primary-text)] bg-card ring-1 ring-[var(--primary-text)]" : "border-border bg-card"
                                                } ${dim ? "border-dashed bg-transparent text-muted-foreground" : ""}`}
                                            >
                                                <span className="truncate font-medium">
                                                    {n.label}
                                                </span>
                                                <span className="truncate text-xs text-muted-foreground">{ci === 2 ? <CoverageBadge coverage={n.meta as "covered"} short /> : n.meta}</span>
                                            </button>
                                        </li>
                                    );
                                })}
                            </ul>
                        </section>
                    ))}
                </div>
            </div>

            <aside aria-label="Selection details" aria-live="polite" className="rounded-lg border border-border bg-card p-4 lg:sticky lg:top-20 lg:self-start">
                <Detail editStory={editStory} id={selected} graph={graph} decide={decide} accept={accept} compIds={compIds} />
            </aside>
        </div>
    );
}

function Detail({ id, graph, decide, accept, editStory, compIds }: Pick<LabActions, "graph" | "decide" | "accept" | "editStory"> & { id: string | null; compIds: Set<string> }) {
    if (!id) return <p className="text-sm text-muted-foreground">Select an experience, story or competency to see its connections.</p>;
    const exp = graph.experiences.find((e) => e.id === id);
    const story = graph.stories.find((s) => s.id === id);
    const comp = graph.competencies.find((c) => c.id === id);
    if (exp)
        return (
            <>
                <p className="text-xs text-muted-foreground">Experience · {exp.organization}</p>
                <h2 className="font-semibold">{exp.title}</h2>
                <ul className="mt-3 space-y-2 text-sm">
                    {claimsOf(graph, exp.id).map((c) => (
                        <li key={c.id}>{c.status === "confirmed" ? `✓ ${c.text}` : <ClaimCard claim={c} onDecide={(s, t, k) => decide(c.id, s, t, k)} />}</li>
                    ))}
                </ul>
            </>
        );
    if (story) {
        const pending = openFacts(graph, story);
        const suggested = graph.mappings.filter((m) => m.storyId === story.id && !m.accepted && compIds.has(m.competencyId));
        return (
            <>
                <p className="text-xs text-muted-foreground">Story · {isStale(graph, story) ? "needs review after a correction" : isGrounded(graph, story) ? "ready to tell" : "needs confirmed facts"}</p>
                <h2 className="font-semibold">{story.title}</h2>
                {story.p7 ? (
                    <p className="mt-2 rounded-md border border-border bg-muted/40 p-2 text-xs">
                        Existing P7 story, unchanged. Its {story.p7.answers} saved answer{story.p7.answers === 1 ? "" : "s"} still link to it; the
                        graph links to experiences and facts are added beside it.
                    </p>
                ) : null}
                <StoryBody key={story.id} story={story} action={actionOf(graph, story)} result={resultOf(graph, story)} onSave={(edit) => editStory(story.id, edit)} />
                {pending.length ? (
                    <ul className="mt-3 space-y-2">
                        {pending.map((c) => (
                            <li key={c.id}>
                                <ClaimCard claim={c} onDecide={(s, t, k) => decide(c.id, s, t, k)} />
                            </li>
                        ))}
                    </ul>
                ) : null}
                {suggested.map((m) => (
                    <div key={m.competencyId} className="mt-3 rounded-lg border border-dashed border-border p-3 text-sm">
                        <p>Suggested mapping: {graph.competencies.find((c) => c.id === m.competencyId)!.label}</p>
                        <Button size="sm" className="mt-2" onClick={() => accept(story.id, m.competencyId)}>
                            Accept mapping
                        </Button>
                    </div>
                ))}
            </>
        );
    }
    if (comp) {
        const stories = storiesFor(graph, comp.id, { groundedOnly: false });
        const qs = graph.questions.filter((q) => q.competencyId === comp.id);
        return (
            <>
                <p className="text-xs text-muted-foreground">Competency</p>
                <h2 className="font-semibold">{comp.label}</h2>
                <div className="mt-2">
                    <CoverageBadge coverage={coverageOf(graph, comp.id)} />
                </div>
                <h3 className="mt-3 text-sm font-medium">Stories</h3>
                <ul className="mt-1 list-disc pl-5 text-sm">
                    {stories.length ? stories.map((s) => <li key={s.id}>{s.title}{isStale(graph, s) ? " (needs review)" : isGrounded(graph, s) ? "" : " (needs facts)"}</li>) : <li>None yet</li>}
                </ul>
                {qs.length ? (
                    <>
                        <h3 className="mt-3 text-sm font-medium">Catalog questions</h3>
                        <ul className="mt-1 space-y-1 text-sm">
                            {qs.map((q) => (
                                <li key={q.questionId}>
                                    {q.prompt} <span className="block text-xs text-muted-foreground">{q.questionId}</span>
                                </li>
                            ))}
                        </ul>
                    </>
                ) : null}
            </>
        );
    }
    return null;
}

function StoryBody({
    story,
    action,
    result,
    onSave,
}: {
    story: Story;
    action: string | null;
    result: string | null;
    onSave: (edit: Pick<Story, "title" | "situation" | "action">) => void;
}) {
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState({ title: story.title, situation: story.situation, action: story.action });
    const form = useRef<HTMLFormElement>(null);
    const editButton = useRef<HTMLButtonElement>(null);
    const toggled = useRef(false);
    // Move focus into the form on open and back to "Edit story" on save or cancel, not on first render.
    useEffect(() => {
        if (!toggled.current) return;
        if (editing) form.current?.querySelector("textarea")?.focus();
        else editButton.current?.focus();
    }, [editing]);
    const toggle = (open: boolean) => {
        toggled.current = true;
        setEditing(open);
    };
    if (editing)
        return (
            <form
                ref={form}
                className="mt-3 space-y-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    onSave(draft);
                    toggle(false);
                }}
            >
                {(["title", "situation", "action"] as const).map((field) => (
                    <label key={field} className="block text-xs font-medium capitalize">
                        {field}
                        <Textarea className="mt-1" rows={field === "title" ? 1 : 2} value={draft[field]} onChange={(e) => setDraft({ ...draft, [field]: e.target.value })} />
                    </label>
                ))}
                <p className="text-xs text-muted-foreground">The result comes from this story&apos;s confirmed facts; correct a fact to change it.</p>
                <div className="flex gap-2">
                    <Button size="sm" type="submit">
                        Save story
                    </Button>
                    <Button size="sm" variant="ghost" type="button" onClick={() => toggle(false)}>
                        Cancel
                    </Button>
                </div>
            </form>
        );
    return (
        <>
            <dl className="mt-3 space-y-2 text-sm">
                <div>
                    <dt className="font-medium">Situation</dt>
                    <dd className="text-muted-foreground">{story.situation || "—"}</dd>
                </div>
                <div>
                    <dt className="font-medium">Action</dt>
                    <dd className="text-muted-foreground">{action ?? "—"}</dd>
                </div>
                <div>
                    <dt className="font-medium">Result</dt>
                    <dd className="text-muted-foreground">{result ?? "Awaiting a confirmed result."}</dd>
                </div>
            </dl>
            <Button
                ref={editButton}
                size="sm"
                variant="outline"
                className="mt-2"
                onClick={() => (setDraft({ title: story.title, situation: story.situation, action: story.action }), toggle(true))}
            >
                Edit story
            </Button>
        </>
    );
}

function needsLabel(open: number) {
    return open ? `Needs ${open} fact${open === 1 ? "" : "s"}` : "Needs a confirmed result";
}
