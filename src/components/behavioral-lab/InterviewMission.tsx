"use client";

import { CircleCheck, Circle } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { coverageOf, missionPlan, openFacts, pendingClaims, resultOf, storiesFor } from "@/lib/experience-graph/derive";
import { SAMPLE_TODAY } from "@/lib/experience-graph/fixture";
import type { LabActions } from "./BehavioralLab";
import { ClaimCard, CoverageBadge } from "./ClaimCard";

/** Direction B: the interview is the spine. A dated target derives a checklist, a prep sheet and a practice loop. */
export function InterviewMission({ graph, decide, addClaim }: LabActions) {
    const [missionId, setMissionId] = useState(graph.missions[0].id);
    const mission = graph.missions.find((m) => m.id === missionId)!;
    const plan = missionPlan(graph, mission, SAMPLE_TODAY);
    const relevant = graph.stories.filter((s) => graph.mappings.some((m) => m.storyId === s.id && mission.competencyIds.includes(m.competencyId)));
    // Facts the stories wait on, plus anything the debrief added that no story uses yet.
    const debriefed = pendingClaims(graph).filter((c) => c.provenance === "debrief");
    const pending = [...new Map([...relevant.flatMap((s) => openFacts(graph, s)), ...debriefed].map((c) => [c.id, c])).values()];

    return (
        <div className="space-y-8">
            <fieldset>
                <legend className="text-sm font-medium">Your interview</legend>
                <div className="mt-2 grid gap-3 sm:grid-cols-2">
                    {graph.missions.map((m) => (
                        <label key={m.id} className={`cursor-pointer rounded-lg border p-4 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-[var(--ring)] ${m.id === missionId ? "border-[var(--primary-text)] bg-card" : "border-border"}`}>
                            <input type="radio" name="mission" className="sr-only" checked={m.id === missionId} onChange={() => setMissionId(m.id)} />
                            <span className="block font-semibold">
                                {m.company} · {m.role}
                            </span>
                            <span className="block text-sm text-muted-foreground">
                                {new Date(m.interviewOn).toLocaleDateString("en-US", { month: "long", day: "numeric", year: "numeric", timeZone: "UTC" })}
                            </span>
                        </label>
                    ))}
                </div>
            </fieldset>

            <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
                <section aria-labelledby="mission-plan" className="rounded-lg border border-border bg-card p-4 md:p-6">
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <h2 id="mission-plan" className="text-lg font-semibold">
                            {plan.daysLeft} days to go
                        </h2>
                        <p className="text-sm text-muted-foreground">
                            {plan.covered} of {plan.total} competencies covered · {plan.thin} thin
                        </p>
                    </div>
                    <div className="mt-3 h-2 overflow-hidden rounded-full bg-muted" role="img" aria-label={`${plan.covered} of ${plan.total} competencies covered, ${plan.thin} thin`}>
                        <div className="flex h-full">
                            <div className="bg-emerald-600" style={{ width: `${(plan.covered / plan.total) * 100}%` }} />
                            <div className="bg-amber-400" style={{ width: `${(plan.thin / plan.total) * 100}%` }} />
                        </div>
                    </div>
                    <p className="mt-2 text-xs text-muted-foreground">Coverage of your preparation, not a prediction about you or the interview.</p>

                    <h3 className="mt-6 font-medium">This week</h3>
                    <ol className="mt-2 space-y-2">
                        {plan.steps.map((s) => (
                            <li key={s.id} className="flex gap-2 text-sm">
                                {s.done ? <CircleCheck aria-hidden className="size-4 shrink-0 text-emerald-700 dark:text-emerald-400" /> : <Circle aria-hidden className="size-4 shrink-0 text-muted-foreground" />}
                                <span>
                                    <span className="sr-only">{s.done ? "Done: " : "To do: "}</span>
                                    {s.label}
                                </span>
                            </li>
                        ))}
                    </ol>

                    {pending.length ? (
                        <>
                            <h3 className="mt-6 font-medium">Confirm before you rehearse</h3>
                            <ul className="mt-2 space-y-2">
                                {pending.map((c) => (
                                    <li key={c.id}>
                                        <ClaimCard claim={c} onDecide={(st, t) => decide(c.id, st, t)} />
                                    </li>
                                ))}
                            </ul>
                        </>
                    ) : null}

                    <h3 className="mt-6 font-medium">Competencies</h3>
                    <ul className="mt-2 divide-y divide-border">
                        {mission.competencyIds.map((cid) => {
                            const comp = graph.competencies.find((c) => c.id === cid)!;
                            const stories = storiesFor(graph, cid);
                            return (
                                <li key={cid} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                                    <span>
                                        <span className="font-medium">{comp.label}</span>
                                        <span className="block text-xs text-muted-foreground">{stories.length ? stories.map((s) => s.title).join(" · ") : "No confirmed story yet"}</span>
                                    </span>
                                    <CoverageBadge coverage={coverageOf(graph, cid)} />
                                </li>
                            );
                        })}
                    </ul>
                </section>

                <div className="space-y-6">
                    <PrepSheet {...{ graph, decide, addClaim }} missionId={missionId} />
                    <MockAndDebrief key={missionId} graph={graph} addClaim={addClaim} missionId={missionId} />
                </div>
            </div>
        </div>
    );
}

function PrepSheet({ graph, missionId }: Pick<LabActions, "graph" | "decide" | "addClaim"> & { missionId: string }) {
    const mission = graph.missions.find((m) => m.id === missionId)!;
    return (
        <section aria-labelledby="prep-sheet" className="rounded-lg border border-border bg-card p-4">
            <h2 id="prep-sheet" className="font-semibold">
                Prep sheet
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">Built only from confirmed facts.</p>
            <dl className="mt-3 space-y-2 text-sm">
                {mission.competencyIds.map((cid) => {
                    const s = storiesFor(graph, cid)[0];
                    return (
                        <div key={cid}>
                            <dt className="font-medium">{graph.competencies.find((c) => c.id === cid)!.label}</dt>
                            <dd className="text-muted-foreground">{s ? `${s.title}: ${resultOf(graph, s)}` : "—"}</dd>
                        </div>
                    );
                })}
            </dl>
        </section>
    );
}

function MockAndDebrief({ graph, addClaim, missionId }: Pick<LabActions, "graph" | "addClaim"> & { missionId: string }) {
    const mission = graph.missions.find((m) => m.id === missionId)!;
    const questions = graph.questions.filter((q) => mission.competencyIds.includes(q.competencyId));
    const [qi, setQi] = useState(0);
    const [answer, setAnswer] = useState("");
    const [newFact, setNewFact] = useState("");
    const [factExperience, setFactExperience] = useState(graph.experiences[0].id);
    const [phase, setPhase] = useState<"answer" | "debrief" | "saved">("answer");
    const q = questions[qi % Math.max(questions.length, 1)];
    if (!q) return null;
    return (
        <section aria-labelledby="mock" className="rounded-lg border border-border bg-card p-4">
            <h2 id="mock" className="font-semibold">
                Practice round (text)
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">Prototype: the interviewer is scripted; no AI provider is called. Voice uses the same flow with push-to-talk and an editable transcript.</p>
            <p className="mt-3 text-sm font-medium">{q.prompt}</p>
            <p className="text-xs text-muted-foreground">
                {q.contentId} · {q.questionId}
            </p>
            {phase === "answer" ? (
                <>
                    <label htmlFor="mock-answer" className="mt-3 block text-xs font-medium">
                        Your answer
                    </label>
                    <textarea id="mock-answer" rows={4} value={answer} onChange={(e) => setAnswer(e.target.value)} className="mt-1 w-full rounded-md border border-border bg-background p-2 text-sm" />
                    <div className="mt-2 flex gap-2">
                        <Button size="sm" disabled={!answer.trim()} onClick={() => setPhase("debrief")}>
                            Finish and debrief
                        </Button>
                        <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                                setAnswer("");
                                setQi((i) => i + 1);
                            }}
                        >
                            Another question
                        </Button>
                    </div>
                </>
            ) : phase === "debrief" ? (
                <form
                    className="mt-3 space-y-2"
                    onSubmit={(e) => {
                        e.preventDefault();
                        if (newFact.trim()) {
                            addClaim({ id: `c-${Date.now()}`, experienceId: factExperience, kind: "result", text: newFact.trim(), status: "suggested", provenance: "debrief" });
                        }
                        setPhase("saved");
                    }}
                >
                    <p className="text-sm">Did you remember a fact that isn&apos;t in your graph yet? It will wait for your confirmation like any suggestion.</p>
                    <label htmlFor="debrief-fact" className="block text-xs font-medium">
                        New fact (optional)
                    </label>
                    <input id="debrief-fact" value={newFact} onChange={(e) => setNewFact(e.target.value)} className="min-h-9 w-full rounded-md border border-border bg-background px-2 text-sm" />
                    <label htmlFor="debrief-experience" className="block text-xs font-medium">
                        Which experience is it about?
                    </label>
                    <select id="debrief-experience" value={factExperience} onChange={(e) => setFactExperience(e.target.value)} className="min-h-9 w-full rounded-md border border-border bg-background px-2 text-sm">
                        {graph.experiences.map((x) => (
                            <option key={x.id} value={x.id}>
                                {x.title}
                            </option>
                        ))}
                    </select>
                    <Button size="sm" type="submit">
                        Save debrief
                    </Button>
                </form>
            ) : (
                <div className="mt-3 space-y-2 text-sm" role="status">
                    <p>Debrief saved to this lab session only.{newFact.trim() ? " Your new fact is waiting in the confirmation queue." : ""}</p>
                    <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                            setAnswer("");
                            setNewFact("");
                            setQi((i) => i + 1);
                            setPhase("answer");
                        }}
                    >
                        Next question
                    </Button>
                </div>
            )}
        </section>
    );
}
