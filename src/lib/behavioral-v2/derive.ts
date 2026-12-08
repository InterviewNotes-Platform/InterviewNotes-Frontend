/**
 * Read-side derivations over one graph (specs `behavioral-v2/spec.md` §2 "Derived, not stored"). Pure: nothing here
 * writes, and nothing counts a suggestion. Timeline, Mission (readiness) and Graph (story map) all read through these.
 */
import type { Story } from "@/lib/prep/types";

import type { Claim, Competency, CompetencyMapping, Experience, Framework, Graph } from "./types";

export type Coverage = "covered" | "thin" | "gap";

export const byId = <T extends { id: string }>(rows: readonly T[]) => new Map(rows.map((row) => [row.id, row]));

/** Newest first by start month, then title, so the timeline order is stable. */
export function timeline(graph: Graph): Experience[] {
   return [...graph.experiences].sort((a, b) => b.started_on.localeCompare(a.started_on) || a.title.localeCompare(b.title));
}

export const claimsOf = (graph: Graph, experienceId: string) => graph.claims.filter((c) => c.experience_id === experienceId);

/** Suggestions waiting for the user. Confidential ones are listed for confirmation too: they are the user's own facts. */
export const pendingClaims = (graph: Graph) => graph.claims.filter((c) => c.status === "suggested");

/** A story's linked claims in position order, with the version each was pinned at. */
export function linkedClaims(graph: Graph, storyId: string): { claim: Claim; pinned: number }[] {
   const claims = byId(graph.claims);
   return graph.story_claims
      .filter((link) => link.story_id === storyId)
      .sort((a, b) => a.position - b.position)
      .flatMap((link) => {
         const claim = claims.get(link.claim_id);
         return claim ? [{ claim, pinned: link.claim_version }] : [];
      });
}

/** BV2-I3: every linked claim confirmed, and at least one is a result or metric. The server's answer wins when present. */
export function isGrounded(graph: Graph, storyId: string): boolean {
   const server = graph.server?.stories[storyId];
   if (server) return server.grounded;
   const linked = linkedClaims(graph, storyId);
   return (
      linked.length > 0 &&
      linked.every(({ claim }) => claim.status === "confirmed") &&
      linked.some(({ claim }) => claim.kind === "result" || claim.kind === "metric")
   );
}

/** What stands between a story and grounded, in the user's words. Empty when grounded. */
export function groundingGaps(graph: Graph, storyId: string): string[] {
   if (isGrounded(graph, storyId)) return [];
   const linked = linkedClaims(graph, storyId);
   if (linked.length === 0) return ["Link at least one confirmed fact."];
   const gaps: string[] = [];
   const open = linked.filter(({ claim }) => claim.status !== "confirmed").length;
   if (open) gaps.push(`${open} linked ${open === 1 ? "fact is" : "facts are"} not confirmed.`);
   if (!linked.some(({ claim }) => claim.status === "confirmed" && (claim.kind === "result" || claim.kind === "metric"))) {
      gaps.push("Add a confirmed result or metric.");
   }
   return gaps.length ? gaps : ["Not counted as grounded by the service yet. Reload to check again."];
}

/** A linked claim changed after the story last pinned it (correction staleness, spec §2). */
export const isStale = (graph: Graph, storyId: string) =>
   graph.server?.stories[storyId]?.stale ?? linkedClaims(graph, storyId).some(({ claim, pinned }) => claim.version > pinned);

const serverCoverage = (graph: Graph, c: Pick<Competency, "framework" | "id">) =>
   graph.server?.coverage.find((row) => row.framework === c.framework && row.competency_id === c.id);

export const experiencesOfStory = (graph: Graph, storyId: string) => {
   const experiences = byId(graph.experiences);
   return graph.story_experiences.filter((l) => l.story_id === storyId).flatMap((l) => experiences.get(l.experience_id) ?? []);
};

export const storiesOfExperience = (graph: Graph, experienceId: string): Story[] => {
   const ids = new Set(graph.story_experiences.filter((l) => l.experience_id === experienceId).map((l) => l.story_id));
   return graph.stories.filter((s) => ids.has(s.id));
};

export const mappingsOf = (graph: Graph, storyId: string) => graph.mappings.filter((m) => m.story_id === storyId);
export const questionsOf = (graph: Graph, storyId: string) => graph.story_questions.filter((q) => q.story_id === storyId);

export const mappingKey = (m: Pick<CompetencyMapping, "framework" | "competency_id">) => `${m.framework}:${m.competency_id}`;

/** Grounded, not stale stories with an accepted mapping to the competency. Suggested mappings never count (BV2-I5). */
export function storiesFor(graph: Graph, competency: Pick<Competency, "framework" | "id">): Story[] {
   const row = serverCoverage(graph, competency);
   if (row) return graph.stories.filter((s) => row.story_ids.includes(s.id));
   const ids = new Set(
      graph.mappings
         .filter((m) => m.accepted && m.framework === competency.framework && m.competency_id === competency.id)
         .map((m) => m.story_id),
   );
   return graph.stories.filter((s) => ids.has(s.id) && isGrounded(graph, s.id) && !isStale(graph, s.id));
}

export function coverageOf(graph: Graph, competency: Pick<Competency, "framework" | "id">): Coverage {
   const row = serverCoverage(graph, competency);
   if (row) return row.status;
   const n = storiesFor(graph, competency).length;
   return n >= 2 ? "covered" : n === 1 ? "thin" : "gap";
}

/** Readiness is coverage of the chosen competencies: explicitly not a score of the person. */
export function readiness(graph: Graph, competencies: readonly Competency[], framework: Framework) {
   const rows = competencies.filter((c) => c.framework === framework).map((c) => ({ competency: c, coverage: coverageOf(graph, c), stories: storiesFor(graph, c) }));
   return {
      rows,
      covered: rows.filter((r) => r.coverage === "covered").length,
      thin: rows.filter((r) => r.coverage === "thin").length,
      gap: rows.filter((r) => r.coverage === "gap").length,
   };
}

/** Prep surfaces show confirmed facts only, and confidential ones only when the user asks for them. */
export function prepFacts(graph: Graph, storyId: string, includeConfidential: boolean): { shown: Claim[]; hidden: number } {
   const confirmed = linkedClaims(graph, storyId)
      .map(({ claim }) => claim)
      .filter((c) => c.status === "confirmed");
   const shown = includeConfidential ? confirmed : confirmed.filter((c) => c.sensitivity !== "confidential");
   return { shown, hidden: confirmed.length - shown.length };
}

/** What deleting one experience removes; stories survive, unlinked (privacy-export-delete §3). */
export function deletionImpact(graph: Graph, experienceId: string) {
   const claims = new Set(claimsOf(graph, experienceId).map((c) => c.id));
   const stories = new Set([
      ...graph.story_claims.filter((l) => claims.has(l.claim_id)).map((l) => l.story_id),
      ...graph.story_experiences.filter((l) => l.experience_id === experienceId).map((l) => l.story_id),
   ]);
   return { claims: claims.size, stories: stories.size };
}

export const EMPTY_GRAPH: Graph = {
   experiences: [],
   claims: [],
   stories: [],
   story_experiences: [],
   story_claims: [],
   mappings: [],
   story_questions: [],
   missions: [],
};
