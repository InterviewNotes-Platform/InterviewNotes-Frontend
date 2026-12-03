import type { Claim, ClaimKind, ExperienceGraph, Story, StoryMapping } from "./types";

/**
 * The lab's capture assistant. It is offline and deterministic: no network, no model, no paid provider. It only
 * splits what the user wrote into sentences and labels each one. Every suggested fact is the user's own sentence,
 * unchanged, so it can never add an employer, a metric or an accomplishment the user did not state.
 */
export interface CaptureProvider {
    readonly kind: "offline-fake";
    suggest(input: CaptureInput): CaptureSuggestion;
}

export interface CaptureInput {
    experienceId: string;
    text: string;
    confidential: boolean;
    /** Makes ids unique per capture. */
    seed: string;
}

export interface CaptureSuggestion {
    claims: Claim[];
    /** A draft story over the suggested facts, and competency mappings that stay unaccepted until the user accepts them. */
    story: Story | null;
    mappings: StoryMapping[];
}

const RESULT = /\b(reduced|increased|improved|cut|saved|grew|launched|shipped|fixed|resolved|recovered|lowered|raised)\b/i;
const HINTS: readonly [RegExp, string][] = [
    [/\b(owned|on-call|took over|took ownership|end to end)\b/i, "alp-ownership"],
    [/\b(disagree|disagreed|pushed back|objected)\b/i, "alp-have-backbone"],
    [/\b(root cause|dug into|investigated|traced|data)\b/i, "alp-dive-deep"],
    [/\b(customer|user|merchant)s?\b/i, "alp-customer-obsession"],
    [/\b(rolled back|quickly|same day|within hours)\b/i, "alp-bias-for-action"],
];

function kindOf(sentence: string): ClaimKind {
    if (/\d/.test(sentence)) return "metric";
    if (RESULT.test(sentence)) return "result";
    if (/^(i|we)\b/i.test(sentence)) return "action";
    return "responsibility";
}

export function sentences(text: string): string[] {
    return text
        .split(/(?<=[.!?])\s+|\n+/)
        .map((s) => s.trim())
        .filter((s) => s.length >= 8);
}

export const fakeCaptureProvider: CaptureProvider = {
    kind: "offline-fake",
    suggest({ experienceId, text, confidential, seed }) {
        const claims: Claim[] = sentences(text).map((sentence, i) => ({
            id: `c-${seed}-${i}`,
            experienceId,
            kind: kindOf(sentence),
            text: sentence,
            status: "suggested",
            provenance: "ai_capture",
            sourceExcerpt: sentence.slice(0, 200),
            sensitivity: confidential ? "confidential" : "normal",
        }));
        if (!claims.length) return { claims, story: null, mappings: [] };
        const story: Story = {
            id: `s-${seed}`,
            title: claims[0].text.slice(0, 60),
            experienceIds: [experienceId],
            claimIds: claims.map((c) => c.id),
            situation: "",
            action: claims.filter((c) => c.kind === "action").map((c) => c.text).join(" "),
            result: "",
            lastRehearsedOn: null,
        };
        const hinted = HINTS.filter(([re]) => re.test(text)).map(([, id]) => id);
        const mappings: StoryMapping[] = [...new Set(hinted)].map((competencyId, i) => ({
            storyId: story.id,
            competencyId,
            strength: i === 0 ? "primary" : "supporting",
            accepted: false,
        }));
        return { claims, story, mappings };
    },
};

/** Adds one capture's suggestions to the graph; nothing here counts until the user confirms and accepts it. */
export function applyCapture(graph: ExperienceGraph, s: CaptureSuggestion): ExperienceGraph {
    return {
        ...graph,
        claims: [...graph.claims, ...s.claims],
        stories: s.story ? [...graph.stories, s.story] : graph.stories,
        mappings: [...graph.mappings, ...s.mappings.filter((m) => graph.competencies.some((c) => c.id === m.competencyId))],
    };
}
