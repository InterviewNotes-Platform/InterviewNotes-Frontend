import type { Claim, ExperienceGraph, MissionTarget, Story, ClaimKind } from "./types";

export type Coverage = "covered" | "thin" | "gap";

export function claimsOf(graph: ExperienceGraph, experienceId: string): Claim[] {
    return graph.claims.filter((c) => c.experienceId === experienceId && c.status !== "rejected");
}

export function pendingClaims(graph: ExperienceGraph): Claim[] {
    return graph.claims.filter((c) => c.status === "suggested");
}

export function storiesOf(graph: ExperienceGraph, experienceId: string): Story[] {
    return graph.stories.filter((s) => s.experienceIds.includes(experienceId));
}

/**
 * A story is grounded only when every claim it uses is confirmed and at least one confirmed claim states a result.
 * Ungrounded stories can still be drafted and rehearsed, but never count toward coverage or readiness.
 */
export function isGrounded(graph: ExperienceGraph, story: Story): boolean {
    const used = story.claimIds.map((id) => graph.claims.find((c) => c.id === id));
    if (used.length === 0 || used.some((c) => !c || c.status !== "confirmed")) return false;
    return used.some((c) => c!.kind === "result" || c!.kind === "metric");
}

/** The open facts a story still needs: its unconfirmed claims, in story order. */
export function openFacts(graph: ExperienceGraph, story: Story): Claim[] {
    return story.claimIds
        .map((id) => graph.claims.find((c) => c.id === id))
        .filter((c): c is Claim => !!c && c.status === "suggested");
}

/** A story is stale when a fact it uses was corrected after the story was last reviewed. */
export function isStale(graph: ExperienceGraph, story: Story): boolean {
    return story.claimIds.some((id) => {
        const claim = graph.claims.find((c) => c.id === id);
        return !!claim && (claim.version ?? 1) > (story.claimVersions?.[id] ?? 1);
    });
}

/** Stories that count for a competency: accepted mapping, grounded, and not awaiting review after a correction. */
export function storiesFor(graph: ExperienceGraph, competencyId: string, { groundedOnly = true } = {}): Story[] {
    const ids = new Set(graph.mappings.filter((m) => m.competencyId === competencyId && m.accepted).map((m) => m.storyId));
    return graph.stories.filter((s) => ids.has(s.id) && (!groundedOnly || (isGrounded(graph, s) && !isStale(graph, s))));
}

/** Two current grounded stories cover a competency (an interviewer often asks a follow-up); one is thin; none is a gap. */
export function coverageOf(graph: ExperienceGraph, competencyId: string): Coverage {
    const n = storiesFor(graph, competencyId).length;
    return n >= 2 ? "covered" : n === 1 ? "thin" : "gap";
}

export interface MissionStep {
    id: string;
    label: string;
    done: boolean;
    competencyId?: string;
}

/**
 * The mission checklist is derived, not stored: confirm pending facts first, then close gaps, then rehearse.
 * Readiness is coverage of the target's competencies, a statement about preparation, never a score of the person.
 */
export function missionPlan(graph: ExperienceGraph, target: MissionTarget, today: string) {
    const steps: MissionStep[] = [];
    const relevant = new Set(
        target.competencyIds.flatMap((c) => graph.mappings.filter((m) => m.competencyId === c).map((m) => m.storyId))
    );
    // Facts the target's stories wait on, plus debrief facts no story uses yet.
    const pending = [
        ...graph.stories.filter((s) => relevant.has(s.id)).flatMap((s) => openFacts(graph, s)),
        ...pendingClaims(graph).filter((c) => c.provenance === "debrief"),
    ];
    const uniquePending = [...new Map(pending.map((c) => [c.id, c])).values()];
    steps.push({ id: "confirm", label: `Confirm ${uniquePending.length} suggested fact${uniquePending.length === 1 ? "" : "s"}`, done: uniquePending.length === 0 });
    for (const cid of target.competencyIds) {
        const cov = coverageOf(graph, cid);
        const label = graph.competencies.find((c) => c.id === cid)?.label ?? cid;
        if (cov !== "covered") steps.push({ id: `gap-${cid}`, label: `${cov === "gap" ? "Find a story" : "Add a second story"} for ${label}`, done: false, competencyId: cid });
    }
    const stale = target.competencyIds
        .flatMap((c) => storiesFor(graph, c))
        .filter((s, i, all) => all.indexOf(s) === i)
        .filter((s) => !s.lastRehearsedOn || daysBetween(s.lastRehearsedOn, today) > 14);
    steps.push({ id: "rehearse", label: `Rehearse ${stale.length} stor${stale.length === 1 ? "y" : "ies"} not practised in 14 days`, done: stale.length === 0 });
    const covered = target.competencyIds.filter((c) => coverageOf(graph, c) === "covered").length;
    const thin = target.competencyIds.filter((c) => coverageOf(graph, c) === "thin").length;
    return { steps, pending: uniquePending, covered, thin, total: target.competencyIds.length, daysLeft: daysBetween(today, target.interviewOn) };
}

export function daysBetween(from: string, to: string): number {
    return Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
}

/** Inside lens: a ladder criterion counts as evidenced only by confirmed claims. */
export function evidenceFor(graph: ExperienceGraph, criterionId: string): Claim[] {
    const crit = graph.ladder.find((l) => l.id === criterionId);
    if (!crit) return [];
    return crit.claimIds.map((id) => graph.claims.find((c) => c.id === id)).filter((c): c is Claim => !!c && c.status === "confirmed");
}

export function setClaimStatus(graph: ExperienceGraph, claimId: string, status: "confirmed" | "rejected", text?: string, kind?: ClaimKind): ExperienceGraph {
    return {
        ...graph,
        claims: graph.claims.map((c) => (c.id === claimId ? { ...c, status, text: text?.trim() ? text.trim() : c.text, kind: kind ?? c.kind } : c)),
        // A rejected suggestion was never a fact, so no story keeps relying on it.
        stories: status === "rejected" ? graph.stories.map((st) => (st.claimIds.includes(claimId) ? { ...st, claimIds: st.claimIds.filter((id) => id !== claimId) } : st)) : graph.stories,
    };
}

export function acceptMapping(graph: ExperienceGraph, storyId: string, competencyId: string): ExperienceGraph {
    return {
        ...graph,
        mappings: graph.mappings.map((m) => (m.storyId === storyId && m.competencyId === competencyId ? { ...m, accepted: true } : m)),
    };
}

/** Neighbours of a node across the experience → story → competency layers, for the graph view's highlight. */
export function neighbours(graph: ExperienceGraph, nodeId: string): Set<string> {
    const out = new Set<string>([nodeId]);
    for (const s of graph.stories) {
        const maps = graph.mappings.filter((m) => m.storyId === s.id);
        const touches = s.id === nodeId || s.experienceIds.includes(nodeId) || maps.some((m) => m.competencyId === nodeId);
        if (!touches) continue;
        out.add(s.id);
        if (s.id === nodeId || maps.some((m) => m.competencyId === nodeId)) s.experienceIds.forEach((e) => out.add(e));
        if (s.id === nodeId || s.experienceIds.includes(nodeId)) maps.forEach((m) => out.add(m.competencyId));
        if (maps.some((m) => m.competencyId === nodeId)) out.add(nodeId);
    }
    return out;
}

/** A story's result is what its confirmed result and metric facts say; nothing else may stand in for one. */
// A fact corrected since the story was reviewed is not shown as the story until the user reviews it.
function reviewedFacts(graph: ExperienceGraph, story: Story, kinds: ClaimKind[]): string | null {
    const facts = story.claimIds
        .map((id) => graph.claims.find((c) => c.id === id))
        .filter(
            (c): c is Claim =>
                !!c && c.status === "confirmed" && kinds.includes(c.kind) && (c.version ?? 1) <= (story.claimVersions?.[c.id] ?? 1),
        );
    return facts.length ? facts.map((c) => c.text).join(" ") : null;
}

export function resultOf(graph: ExperienceGraph, story: Story): string | null {
    return reviewedFacts(graph, story, ["result", "metric"]);
}

/** The story's written action, or else its confirmed, reviewed action facts; suggested facts are never shown as the story. */
export function actionOf(graph: ExperienceGraph, story: Story): string | null {
    return story.action.trim() ? story.action : reviewedFacts(graph, story, ["action"]);
}

const versionOf = (claim: Claim) => claim.version ?? 1;

/** Correcting a confirmed fact bumps its version; stories built on the older version become stale, never rewritten. */
export function correctClaim(graph: ExperienceGraph, claimId: string, text: string): ExperienceGraph {
    const next = text.trim();
    return {
        ...graph,
        claims: graph.claims.map((c) => (c.id === claimId && next && next !== c.text ? { ...c, text: next, version: versionOf(c) + 1 } : c)),
    };
}

/** Stories that use a fact corrected since the story last pinned it. */
export function staleStories(graph: ExperienceGraph): Story[] {
    return graph.stories.filter((s) => isStale(graph, s));
}

/** The user has reread the story against its current facts: pin them again. */
export function markReviewed(graph: ExperienceGraph, storyId: string): ExperienceGraph {
    return {
        ...graph,
        stories: graph.stories.map((s) =>
            s.id === storyId ? { ...s, claimVersions: Object.fromEntries(s.claimIds.map((id) => [id, versionOf(graph.claims.find((c) => c.id === id) ?? ({} as Claim))])) } : s,
        ),
    };
}

/** Edits the story's own wording. The result is not edited here: it comes from the story's confirmed facts. */
export function editStory(graph: ExperienceGraph, storyId: string, edit: Pick<Story, "title" | "situation" | "action">): ExperienceGraph {
    return {
        ...graph,
        stories: graph.stories.map((s) =>
            s.id === storyId ? { ...s, title: edit.title.trim() || s.title, situation: edit.situation.trim(), action: edit.action.trim() } : s,
        ),
    };
}
