import { behavioralV2Enabled, behavioralV2Source, behavioralV2TextMockEnabled } from "@/lib/behavioral-v2/flag";
import { practiceEnabled } from "@/lib/practice-flag";
import { dsaCurriculumEnabled } from "@/lib/preparation/dsa";
import type { PrepCategory } from "./types";

/**
 * Whether the round's destination surface can really host the work in this deployment. A mock round whose surface is
 * flag-off — or, for Behavioral, served from the in-browser fake where an API-created session can never exist — must
 * not be activated and must not be linked: the clock would run while the learner looks at a not-found page. The check
 * uses the same public flags the surfaces themselves read, never a guess.
 */
export function roundSurfaceAvailable(category: PrepCategory): boolean {
   if (category === "coding") return dsaCurriculumEnabled();
   if (category === "behavioral") return behavioralV2Enabled() && behavioralV2TextMockEnabled() && behavioralV2Source() === "api";
   return practiceEnabled();
}
