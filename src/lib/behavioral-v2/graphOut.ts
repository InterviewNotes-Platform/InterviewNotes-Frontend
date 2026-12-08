/**
 * Between `GET /me/prep/graph` (`GraphOut`) and the flat working `Graph`. The backend's `stale`, `grounded` and
 * `coverage` travel as `Graph.server` and win over the UI's own derivation (derive.ts), which only fills gaps.
 */
import type { Story } from "@/lib/prep/types";

import type { Graph, GraphOut, GraphOutStory } from "./types";

/** Stories come from the P7 rows; a graph story without one (not yet listed) is left out until the next read. */
export function toGraph(out: GraphOut, stories: readonly Story[]): Graph {
   const linked = new Map(out.stories.map((s) => [s.story_id, s]));
   const rows = stories.map((s) => linked.get(s.id));
   return {
      experiences: out.experiences.map(({ id, kind, title, organization, started_on, ended_on, summary, status, version }) => ({ id, kind, title, organization, started_on, ended_on, summary, status, version })),
      claims: out.experiences.flatMap((e) => e.claims),
      stories: [...stories],
      story_experiences: rows.flatMap((s) => s?.experience_ids.map((experience_id) => ({ story_id: s.story_id, experience_id })) ?? []),
      story_claims: rows.flatMap(
         (s) => (s ? Object.entries(s.claim_pins).map(([claim_id, claim_version], position) => ({ story_id: s.story_id, claim_id, claim_version, position })) : []),
      ),
      mappings: rows.flatMap((s) => s?.mappings.map((m) => ({ ...m, story_id: s.story_id })) ?? []),
      story_questions: rows.flatMap((s) => s?.questions.map((q) => ({ ...q, story_id: s.story_id })) ?? []),
      missions: out.missions,
      server: {
         stories: Object.fromEntries(out.stories.map((s) => [s.story_id, { stale: s.stale, grounded: s.grounded }])),
         coverage: out.coverage,
      },
   };
}

/** The fake's `GET /graph` body. `stale`, `grounded` and `coverage` are filled by the caller from derive.ts. */
export function toGraphOutRows(graph: Graph): { experiences: GraphOut["experiences"]; stories: Omit<GraphOutStory, "stale" | "grounded">[]; missions: GraphOut["missions"] } {
   return {
      experiences: graph.experiences.map((e) => ({ ...e, claims: graph.claims.filter((c) => c.experience_id === e.id) })),
      stories: graph.stories.map((s) => ({
         story_id: s.id,
         title: s.title,
         experience_ids: graph.story_experiences.filter((l) => l.story_id === s.id).map((l) => l.experience_id),
         claim_pins: Object.fromEntries(
            graph.story_claims
               .filter((l) => l.story_id === s.id)
               .sort((a, b) => a.position - b.position)
               .map((l) => [l.claim_id, l.claim_version]),
         ),
         mappings: graph.mappings.filter((m) => m.story_id === s.id).map(({ framework, competency_id, strength, origin, accepted }) => ({ framework, competency_id, strength, origin, accepted })),
         questions: graph.story_questions.filter((q) => q.story_id === s.id).map(({ content_id, question_id, question_snapshot }) => ({ content_id, question_id, question_snapshot })),
      })),
      missions: graph.missions,
   };
}
