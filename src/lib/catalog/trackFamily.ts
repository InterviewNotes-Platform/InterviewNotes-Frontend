/**
 * A Track's colour family and short label (FE-3 §3.2), keyed by slug and never by title or position. A Track that is not
 * listed here is `neutral` with no short label, so a newly published Track shows its full title and is never mis-coloured.
 */
export type TrackFamily = "violet" | "teal" | "coral" | "green" | "blue" | "olive" | "rose" | "neutral";

export interface TrackIdentity {
   family: TrackFamily;
   shortLabel: string | null;
}

export const TRACK_FAMILIES: Readonly<Record<string, TrackIdentity>> = {
   "genai-system-design": { family: "violet", shortLabel: "GenAI" },
   "llm-inference-and-serving": { family: "teal", shortLabel: "Inference" },
   "production-ai-agents-and-evaluation": { family: "coral", shortLabel: "Agents" },
   "ml-infrastructure-and-mlops-system-design": { family: "green", shortLabel: "MLOps" },
   "applied-ml-system-design": { family: "blue", shortLabel: "Applied ML" },
   "ml-and-ai-coding": { family: "olive", shortLabel: "Coding" },
   "behavioral-interview-preparation": { family: "rose", shortLabel: "Behavioral" },
};

const NEUTRAL: TrackIdentity = { family: "neutral", shortLabel: null };

export function trackIdentity(slug: string): TrackIdentity {
   return Object.hasOwn(TRACK_FAMILIES, slug) ? TRACK_FAMILIES[slug] : NEUTRAL;
}

/** The same, read from a Track's canonical route (`/tracks/<slug>`), for callers that carry the link and not the slug. */
export function trackIdentityOfHref(href: string): TrackIdentity {
   return trackIdentity(href.slice(href.lastIndexOf("/") + 1));
}
