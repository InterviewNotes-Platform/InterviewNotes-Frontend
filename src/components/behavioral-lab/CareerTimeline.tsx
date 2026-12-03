"use client";

import { CircleCheck, Plus } from "lucide-react";
import { type MouseEvent, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { claimsOf, evidenceFor, isGrounded, isStale, storiesOf } from "@/lib/experience-graph/derive";
import { fakeCaptureProvider } from "@/lib/experience-graph/fake-provider";
import type { Claim, Experience, ExperienceGraph } from "@/lib/experience-graph/types";
import type { LabActions } from "./BehavioralLab";
import { ClaimCard } from "./ClaimCard";

type Lens = "outside" | "inside";

const KIND_LABEL: Record<Experience["kind"], string> = { role: "Role", project: "Project", incident: "Incident", initiative: "Initiative", learning: "Learning" };

const fmt = (ym: string) => new Date(`${ym}-01T00:00:00Z`).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

/** Direction A: the career is the spine. Experiences sit on a year-grouped timeline; stories grow out of each one. */
export function CareerTimeline({ graph, decide, addStory, correct, capture }: LabActions) {
    const [lens, setLens] = useState<Lens>("outside");
    const years = [...new Set(graph.experiences.map((e) => e.startedOn.slice(0, 4)))].sort().reverse();

    return (
        <div className="grid gap-8 lg:grid-cols-[1fr_18rem]">
            <div>
                <fieldset className="mb-6">
                    <legend className="text-sm font-medium">Lens</legend>
                    <div className="mt-2 inline-flex rounded-md border border-border p-0.5">
                        {(["outside", "inside"] as const).map((l) => (
                            <label key={l} className={`cursor-pointer rounded px-3 py-1.5 text-sm has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${lens === l ? "bg-surface font-medium" : "text-muted-foreground"}`}>
                                <input type="radio" name="lens" value={l} checked={lens === l} onChange={() => setLens(l)} className="sr-only" />
                                {l === "outside" ? "Outside · interviews" : "Inside · promotion"}
                            </label>
                        ))}
                    </div>
                </fieldset>

                <ol className="space-y-10">
                    {years.map((year) => (
                        <li key={year}>
                            <h2 className="text-lg font-semibold">{year}</h2>
                            <ol className="mt-4 space-y-6 border-l border-border pl-6">
                                {graph.experiences
                                    .filter((e) => e.startedOn.startsWith(year))
                                    .sort((a, b) => b.startedOn.localeCompare(a.startedOn))
                                    .map((e) => (
                                        <li key={e.id} className="relative">
                                            <span aria-hidden className="absolute -left-[1.85rem] top-2 size-3 rounded-full border-2 border-[var(--primary-text)] bg-background" />
                                            <ExperienceCard experience={e} lens={lens} actions={{ graph, decide, addStory, correct }} />
                                        </li>
                                    ))}
                            </ol>
                        </li>
                    ))}
                </ol>
            </div>

            <aside aria-label={lens === "inside" ? "Promotion criteria" : "Capture"} className="space-y-4 lg:sticky lg:top-20 lg:self-start">
                {lens === "inside" ? (
                    <div className="rounded-lg border border-border bg-card p-4">
                        <h2 className="font-semibold">Your promotion criteria</h2>
                        <p className="mt-1 text-xs text-muted-foreground">Entered by you. Only confirmed facts count as evidence.</p>
                        <ul className="mt-3 space-y-3">
                            {graph.ladder.map((l) => {
                                const n = evidenceFor(graph, l.id).length;
                                return (
                                    <li key={l.id} className="text-sm">
                                        <p>{l.label}</p>
                                        <p className="text-xs text-muted-foreground">
                                            {n} confirmed fact{n === 1 ? "" : "s"} · {l.claimIds.length - n} waiting
                                        </p>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                ) : (
                    <CapturePanel graph={graph} capture={capture} />
                )}
            </aside>
        </div>
    );
}

function ExperienceCard({ experience: e, lens, actions }: { experience: Experience; lens: Lens; actions: Pick<LabActions, "graph" | "decide" | "addStory" | "correct"> }) {
    const { graph, decide, addStory, correct } = actions;
    const claims = claimsOf(graph, e.id);
    const stories = storiesOf(graph, e.id);
    const [adding, setAdding] = useState(false);
    const [title, setTitle] = useState("");
    const id = useId();
    const criteria = graph.ladder.filter((l) => l.claimIds.some((c) => claims.some((k) => k.id === c && k.status === "confirmed")));

    return (
        <article aria-labelledby={`${id}-h`} className="rounded-lg border border-border bg-card p-4">
            <p className="text-xs text-muted-foreground">
                {KIND_LABEL[e.kind]} · {e.organization} · {fmt(e.startedOn)} – {e.endedOn ? fmt(e.endedOn) : "now"}
            </p>
            <h3 id={`${id}-h`} className="mt-1 font-semibold">
                {e.title}
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">{e.summary}</p>

            <h4 className="mt-4 text-sm font-medium">Facts</h4>
            <ul className="mt-2 space-y-2">
                {claims.map((c) =>
                    c.status === "confirmed" ? (
                        <li key={c.id}>
                            <ConfirmedFact claim={c} uses={graph.stories.filter((st) => st.claimIds.includes(c.id) && isStale(graph, st)).length} onCorrect={(text) => correct(c.id, text)} />
                        </li>
                    ) : (
                        <li key={c.id}>
                            <ClaimCard claim={c} onDecide={(s, t, k) => decide(c.id, s, t, k)} />
                        </li>
                    )
                )}
            </ul>

            {lens === "inside" ? (
                <p className="mt-4 text-sm">
                    <span className="font-medium">Evidence for: </span>
                    {criteria.length ? criteria.map((c) => c.label).join("; ") : <span className="text-muted-foreground">no promotion criterion yet</span>}
                </p>
            ) : (
                <>
                    <h4 className="mt-4 text-sm font-medium">Stories from this experience ({stories.length})</h4>
                    <ul className="mt-2 flex flex-wrap gap-2">
                        {stories.map((s) => (
                            <li key={s.id} className="rounded-full border border-border px-3 py-1 text-xs">
                                {s.title} · {isStale(graph, s) ? "needs review" : isGrounded(graph, s) ? "ready" : "needs facts"}
                            </li>
                        ))}
                    </ul>
                    {adding ? (
                        <form
                            className="mt-3 flex flex-wrap items-end gap-2"
                            onSubmit={(ev) => {
                                ev.preventDefault();
                                if (!title.trim()) return;
                                addStory({ id: `s-${Date.now()}`, title: title.trim(), experienceIds: [e.id], claimIds: [], situation: "", action: "", result: "", lastRehearsedOn: null });
                                setTitle("");
                                setAdding(false);
                            }}
                        >
                            <label className="flex flex-col text-xs font-medium">
                                Story title
                                <input autoFocus value={title} onChange={(ev) => setTitle(ev.target.value)} className="mt-1 min-h-9 rounded-md border border-border bg-background px-2 text-sm font-normal" />
                            </label>
                            <Button size="sm" type="submit">
                                Add draft story
                            </Button>
                            <Button size="sm" variant="ghost" type="button" onClick={() => setAdding(false)}>
                                Cancel
                            </Button>
                        </form>
                    ) : (
                        <Button size="sm" variant="outline" className="mt-3" onClick={() => setAdding(true)}>
                            <Plus aria-hidden /> Another story from this experience
                        </Button>
                    )}
                </>
            )}
        </article>
    );
}

function goToReview(e: MouseEvent<HTMLAnchorElement>) {
    const banner = document.getElementById("stale-review");
    // Modified clicks keep the browser's own behaviour (new tab or window).
    if (!banner || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    window.history.pushState(null, "", "#stale-review");
    banner.scrollIntoView({ block: "start" });
    document.getElementById("stale-h")?.focus({ preventScroll: true });
}

/** A confirmed fact can be corrected; the stories that use it are then flagged for review, not rewritten. */
function ConfirmedFact({ claim, uses, onCorrect }: { claim: Claim; uses: number; onCorrect: (text: string) => void }) {
    const [editing, setEditing] = useState(false);
    const [saved, setSaved] = useState(false);
    const [draft, setDraft] = useState(claim.text);
    const id = useId();
    if (editing)
        return (
            <form
                className="space-y-2"
                onSubmit={(e) => {
                    e.preventDefault();
                    if (draft.trim() !== claim.text) {
                        onCorrect(draft);
                        setSaved(true);
                    }
                    setEditing(false);
                }}
            >
                <label htmlFor={id} className="block text-xs font-medium">
                    Correct this fact
                </label>
                <textarea id={id} rows={2} value={draft} onChange={(e) => setDraft(e.target.value)} className="w-full rounded-md border border-border bg-background p-2 text-sm" />
                <div className="flex gap-2">
                    <Button size="sm" type="submit" disabled={!draft.trim()}>
                        Save correction
                    </Button>
                    <Button size="sm" variant="ghost" type="button" onClick={() => (setDraft(claim.text), setEditing(false))}>
                        Cancel
                    </Button>
                </div>
            </form>
        );
    return (
        <div className="text-sm">
        <div className="flex gap-2">
            <CircleCheck aria-hidden className="mt-0.5 size-4 shrink-0 text-emerald-700 dark:text-emerald-400" />
            <span className="flex-1">
                <span className="sr-only">Confirmed: </span>
                {claim.text}
            </span>
            <Button size="sm" variant="ghost" className="h-auto min-h-8 px-2 text-xs" onClick={() => (setDraft(claim.text), setEditing(true))} aria-label={`Correct: ${claim.text}`}>
                Correct
            </Button>
        </div>
            <p aria-live="polite" className="mt-1 text-xs text-muted-foreground">
                {saved ? (
                    uses ? (
                        <>
                            Correction saved. {uses} stor{uses === 1 ? "y uses" : "ies use"} this fact and {uses === 1 ? "needs" : "need"} review;{" "}
                            <a href="#stale-review" className="underline" onClick={goToReview}>
                                review now
                            </a>
                            .
                        </>
                    ) : (
                        "Correction saved. No story using this fact is waiting for review."
                    )
                ) : null}
            </p>
        </div>
    );
}

/**
 * The working capture slice: the user's own words go to the offline sample assistant, which returns them as
 * unconfirmed facts plus a draft story and unaccepted mappings. Nothing leaves the browser.
 */
function CapturePanel({ graph, capture }: { graph: ExperienceGraph; capture: LabActions["capture"] }) {
    const [experienceId, setExperienceId] = useState(graph.experiences[0]?.id ?? "");
    const [text, setText] = useState("");
    const [confidential, setConfidential] = useState(false);
    const [status, setStatus] = useState("");
    const id = useId();
    return (
        <div className="rounded-lg border border-border bg-card p-4">
            <h2 className="font-semibold">Capture an experience</h2>
            <p className="mt-1 text-sm text-muted-foreground">Describe what happened in your own words. Each sentence comes back as a fact for you to confirm, edit or reject.</p>
            <form
                className="mt-3 space-y-3"
                onSubmit={(e) => {
                    e.preventDefault();
                    const suggestion = fakeCaptureProvider.suggest({ experienceId, text, confidential, seed: String(Date.now()) });
                    if (!suggestion.claims.length) {
                        setStatus("Write at least one full sentence first.");
                        return;
                    }
                    capture(suggestion);
                    setText("");
                    setStatus(
                        `${suggestion.claims.length} fact${suggestion.claims.length === 1 ? "" : "s"} suggested below, unconfirmed. A draft story with ${suggestion.mappings.length} suggested mapping${suggestion.mappings.length === 1 ? "" : "s"} is in Story Graph.`
                    );
                }}
            >
                <label htmlFor={`${id}-x`} className="block text-xs font-medium">
                    Experience
                </label>
                <select id={`${id}-x`} value={experienceId} onChange={(e) => setExperienceId(e.target.value)} className="min-h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
                    {graph.experiences.map((x) => (
                        <option key={x.id} value={x.id}>
                            {x.title}
                        </option>
                    ))}
                </select>
                <label htmlFor={`${id}-t`} className="block text-xs font-medium">
                    What happened
                </label>
                <textarea id={`${id}-t`} rows={4} value={text} onChange={(e) => setText(e.target.value)} className="w-full rounded-md border border-border bg-background p-2 text-sm" />
                <label className="flex items-start gap-2 text-xs">
                    <input type="checkbox" checked={confidential} onChange={(e) => setConfidential(e.target.checked)} className="mt-0.5" />
                    Contains confidential employer detail
                </label>
                <Button type="submit" variant="outline" disabled={!text.trim()}>
                    Suggest facts
                </Button>
            </form>
            <p role="status" className="mt-2 text-xs text-muted-foreground">
                {status}
            </p>
            <p className="mt-2 text-xs text-muted-foreground">Offline sample assistant: it only splits your sentences, so it cannot add anything you did not write. No AI provider is called.</p>
        </div>
    );
}
