/**
 * A small synthetic graph for development and tests. Every name is invented and marked "Sample"; it is not anyone's
 * career and never reaches the API. It exercises each state the slice shows: suggested, confirmed, rejected and
 * confidential facts, a grounded story, an ungrounded one, and accepted and suggested mappings.
 */
import type { Graph } from "./types";

const T = "2026-01-05T09:00:00.000Z";
const at = (minute: number) => new Date(Date.parse(T) + minute * 60_000).toISOString();

export function sampleGraph(): Graph {
   return {
      experiences: [
         {
            id: "exp-sample-platform",
            kind: "role",
            title: "Sample: Backend engineer, payments platform",
            organization: "Sample Co (synthetic)",
            started_on: "2024-03",
            ended_on: null,
            summary: "Synthetic example role for trying the flow.",
            status: "active",
            version: 1,
         },
         {
            id: "exp-sample-migration",
            kind: "project",
            title: "Sample: Queue migration",
            organization: "Sample Co (synthetic)",
            started_on: "2025-02",
            ended_on: "2025-06",
            summary: "",
            status: "active",
            version: 1,
         },
      ],
      claims: [
         claim("clm-s1", "exp-sample-migration", "action", "I owned the cut-over plan and ran the dual-write rollout.", "confirmed", "manual", 2),
         claim("clm-s2", "exp-sample-migration", "metric", "Checkout p99 latency dropped from 900 ms to 300 ms.", "confirmed", "manual", 3),
         claim("clm-s3", "exp-sample-migration", "scope", "The migration touched four services across two teams.", "suggested", "ai_capture", 4),
         claim("clm-s4", "exp-sample-platform", "result", "Reduced on-call pages for the ledger service.", "suggested", "ai_capture", 5),
         claim("clm-s5", "exp-sample-platform", "action", "Negotiated the vendor contract terms for the fraud provider.", "confirmed", "manual", 6, "confidential"),
         claim("clm-s6", "exp-sample-platform", "action", "Led the whole payments re-architecture.", "rejected", "ai_capture", 7),
      ],
      stories: [
         {
            id: "sty-sample-migration",
            title: "Sample: Migrating checkout off the old queue",
            notes: "",
            year: 2025,
            framework: "star",
            fields: {
               situation: "Checkout depended on a queue that was being retired.",
               task: "Move checkout without downtime.",
               action: "Planned and ran a dual-write cut-over.",
               result: "Latency fell and the old queue was switched off.",
            },
            tags: ["sample"],
            answer_ids: [],
            created_at: at(10),
            updated_at: at(10),
            version: 1,
         },
         {
            id: "sty-sample-vendor",
            title: "Sample: Fraud vendor negotiation",
            notes: "",
            year: 2024,
            framework: "free_form",
            fields: {},
            tags: ["sample"],
            answer_ids: [],
            created_at: at(11),
            updated_at: at(11),
            version: 1,
         },
      ],
      story_experiences: [
         { story_id: "sty-sample-migration", experience_id: "exp-sample-migration" },
         { story_id: "sty-sample-vendor", experience_id: "exp-sample-platform" },
      ],
      story_claims: [
         { story_id: "sty-sample-migration", claim_id: "clm-s1", claim_version: 1, position: 0 },
         { story_id: "sty-sample-migration", claim_id: "clm-s2", claim_version: 1, position: 1 },
         { story_id: "sty-sample-vendor", claim_id: "clm-s5", claim_version: 1, position: 0 },
      ],
      mappings: [
         { story_id: "sty-sample-migration", framework: "general", competency_id: "ownership", strength: "primary", origin: "user", accepted: true },
         { story_id: "sty-sample-migration", framework: "general", competency_id: "technical-judgment", strength: "supporting", origin: "suggested", accepted: false },
      ],
      story_questions: [],
      missions: [
         {
            id: "mis-sample-acme",
            company: "Sample Co (synthetic)",
            role: "Senior backend engineer",
            interview_on: "2026-03-16",
            framework: "general",
            competency_ids: ["ownership", "collaboration"],
            status: "active",
            version: 1,
            readiness: [],
         },
      ],
   };
}

function claim(
   id: string,
   experience_id: string,
   kind: Graph["claims"][number]["kind"],
   text: string,
   status: Graph["claims"][number]["status"],
   provenance: Graph["claims"][number]["provenance"],
   minute: number,
   sensitivity: Graph["claims"][number]["sensitivity"] = "normal",
): Graph["claims"][number] {
   return {
      id,
      experience_id,
      kind,
      text,
      status,
      provenance,
      sensitivity,
      confirmed_at: status === "confirmed" ? at(minute) : null,
      version: 1,
      source_excerpt: null,
   };
}
