/**
 * Mission readiness, plan and prep sheet, mirroring the backend's deterministic read-time derivation. The fake uses
 * this to speak the real contract; the UI renders the server's answer rather than recomputing it for live data.
 */
import { coverageOf, isStale, linkedClaims, storiesFor } from "./derive";
import type { Graph, Mission, MissionDetail, PlanItem, PrepSheet } from "./types";

function readiness(graph: Graph, mission: Mission) {
   return mission.competency_ids.map((competency_id) => {
      const competency = { framework: mission.framework, id: competency_id };
      return {
         competency_id,
         status: coverageOf(graph, competency),
         story_ids: storiesFor(graph, competency).map((story) => story.id),
      };
   });
}

/** The mission row every graph read and mission write carries. */
export function missionOut(graph: Graph, mission: Mission): Mission {
   return { ...mission, readiness: readiness(graph, mission) };
}

function staleByCompetency(graph: Graph, mission: Mission): Map<string, string[]> {
   const stale = new Set(graph.stories.filter((story) => isStale(graph, story.id)).map((story) => story.id));
   const out = new Map<string, string[]>();
   for (const mapping of graph.mappings) {
      if (!mapping.accepted || mapping.framework !== mission.framework || !stale.has(mapping.story_id)) continue;
      const rows = out.get(mapping.competency_id) ?? [];
      if (!rows.includes(mapping.story_id)) rows.push(mapping.story_id);
      out.set(mapping.competency_id, rows);
   }
   return out;
}

/** The backend mission detail contract: deterministic, derived at read time and never a score of the person. */
export function missionDetail(graph: Graph, mission: Mission, includeConfidential: boolean): MissionDetail {
   const rows = readiness(graph, mission);
   const stale = staleByCompetency(graph, mission);
   const plan: PlanItem[] = [];
   for (const row of rows) {
      if (row.status === "gap") plan.push({ competency_id: row.competency_id, action: "capture_story", story_ids: [] });
      else if (row.status === "thin") plan.push({ competency_id: row.competency_id, action: "strengthen", story_ids: row.story_ids });
      const staleIds = stale.get(row.competency_id) ?? [];
      if (staleIds.length) plan.push({ competency_id: row.competency_id, action: "review_stale", story_ids: staleIds });
   }

   const stories = new Map(graph.stories.map((story) => [story.id, story]));
   const redacted = new Set<string>();
   const competencies: PrepSheet["competencies"] = rows.map((row) => ({
      competency_id: row.competency_id,
      status: row.status,
      stories: [...row.story_ids]
         .sort((a, b) => (stories.get(a)?.title ?? "").localeCompare(stories.get(b)?.title ?? "") || a.localeCompare(b))
         .map((storyId) => ({
            story_id: storyId,
            title: stories.get(storyId)?.title ?? "",
            facts: linkedClaims(graph, storyId).flatMap(({ claim }) => {
               if (claim.status !== "confirmed") return [];
               if (claim.sensitivity === "confidential" && !includeConfidential) {
                  redacted.add(claim.id);
                  return [];
               }
               return [{ claim_id: claim.id, kind: claim.kind, text: claim.text }];
            }),
         })),
   }));

   return {
      mission: missionOut(graph, mission),
      plan,
      prep_sheet: { include_confidential: includeConfidential, redacted_count: redacted.size, competencies },
   };
}
