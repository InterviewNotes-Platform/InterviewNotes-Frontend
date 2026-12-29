/**
 * A Track's colour family and short label (FE-3 §3.2), keyed by slug and never by title or position. A Track that is not
 * listed here is `neutral` with no short label, so a newly published Track shows its full title and is never mis-coloured.
 */
export type TrackFamily = "violet" | "teal" | "coral" | "green" | "blue" | "olive" | "rose" | "neutral";

export type TrackIcon = "sparkles" | "gauge" | "bot" | "server-cog" | "flask" | "code" | "messages" | "layers";

export interface TrackIdentity {
   family: TrackFamily;
   shortLabel: string | null;
   /** Decorative, recognizable family mark; the link text remains its accessible name. */
   icon: TrackIcon;
}

export const TRACK_FAMILIES: Readonly<Record<string, TrackIdentity>> = {
   "genai-system-design": { family: "violet", shortLabel: "GenAI", icon: "sparkles" },
   "llm-inference-and-serving": { family: "teal", shortLabel: "Inference", icon: "gauge" },
   "production-ai-agents-and-evaluation": { family: "coral", shortLabel: "Agents", icon: "bot" },
   "ml-infrastructure-and-mlops-system-design": { family: "green", shortLabel: "MLOps", icon: "server-cog" },
   "applied-ml-system-design": { family: "blue", shortLabel: "Applied ML", icon: "flask" },
   "ml-and-ai-coding": { family: "olive", shortLabel: "Coding", icon: "code" },
   "behavioral-interview-preparation": { family: "rose", shortLabel: "Behavioral", icon: "messages" },
};

const NEUTRAL: TrackIdentity = { family: "neutral", shortLabel: null, icon: "layers" };

export function trackIdentity(slug: string): TrackIdentity {
   return Object.hasOwn(TRACK_FAMILIES, slug) ? TRACK_FAMILIES[slug] : NEUTRAL;
}

/** The same, read from a Track's canonical route (`/tracks/<slug>`), for callers that carry the link and not the slug. */
export function trackIdentityOfHref(href: string): TrackIdentity {
   return trackIdentity(href.slice(href.lastIndexOf("/") + 1));
}
