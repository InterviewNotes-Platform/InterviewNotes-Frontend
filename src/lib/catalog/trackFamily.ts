import { Bot, Code2, FlaskConical, Gauge, Layers, MessagesSquare, ServerCog, Sparkles, type LucideIcon } from "lucide-react";

/**
 * A Track's colour family and short label (FE-3 §3.2), keyed by slug and never by title or position. A Track that is not
 * listed here is `neutral` with no short label, so a newly published Track shows its full title and is never mis-coloured.
 */
export type TrackFamily = "violet" | "teal" | "coral" | "green" | "blue" | "olive" | "rose" | "neutral";

export interface TrackIdentity {
   family: TrackFamily;
   shortLabel: string | null;
   /** Decorative, recognizable family mark; the link text remains its accessible name. */
   icon: LucideIcon;
}

export const TRACK_FAMILIES: Readonly<Record<string, TrackIdentity>> = {
   "genai-system-design": { family: "violet", shortLabel: "GenAI", icon: Sparkles },
   "llm-inference-and-serving": { family: "teal", shortLabel: "Inference", icon: Gauge },
   "production-ai-agents-and-evaluation": { family: "coral", shortLabel: "Agents", icon: Bot },
   "ml-infrastructure-and-mlops-system-design": { family: "green", shortLabel: "MLOps", icon: ServerCog },
   "applied-ml-system-design": { family: "blue", shortLabel: "Applied ML", icon: FlaskConical },
   "ml-and-ai-coding": { family: "olive", shortLabel: "Coding", icon: Code2 },
   "behavioral-interview-preparation": { family: "rose", shortLabel: "Behavioral", icon: MessagesSquare },
};

const NEUTRAL: TrackIdentity = { family: "neutral", shortLabel: null, icon: Layers };

export function trackIdentity(slug: string): TrackIdentity {
   return Object.hasOwn(TRACK_FAMILIES, slug) ? TRACK_FAMILIES[slug] : NEUTRAL;
}

/** The same, read from a Track's canonical route (`/tracks/<slug>`), for callers that carry the link and not the slug. */
export function trackIdentityOfHref(href: string): TrackIdentity {
   return trackIdentity(href.slice(href.lastIndexOf("/") + 1));
}
