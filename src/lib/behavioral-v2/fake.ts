/**
 * An in-memory stand-in for the Behavioral V2 routes, shaped as a `fetch` so the real client runs over it. It enforces
 * the spec invariants it can (BV2-I1/I2 confirmation, I3 inputs, versions, owner-free single-user scope) and answers in
 * the P7 error envelope. It is not the backend and proves nothing about it; it makes no network call.
 */
import type { Story } from "@/lib/prep/types";

import { COMPETENCY_ID } from "./competencies";
import { EMPTY_GRAPH } from "./derive";
import {
   CLAIM_KINDS,
   EXPERIENCE_KINDS,
   FRAMEWORKS,
   PROVENANCES,
   SENSITIVITIES,
   type Claim,
   type CompetencyMapping,
   type Experience,
   type Graph,
} from "./types";

type Body = Record<string, unknown>;
type Issue = { field: string; reason: string };

export type FakeApiOptions = {
   initial?: Graph;
   /** Deterministic clock; defaults to a fixed start that advances one second per write. */
   now?: () => string;
   /** Called with a copy after every successful write (development persistence). */
   onChange?: (graph: Graph) => void;
};

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const clone = (g: Graph): Graph => structuredClone(g);

export function createFakeBehavioralApi(options: FakeApiOptions = {}) {
   let graph = clone(options.initial ?? EMPTY_GRAPH);
   let tick = 0;
   let seq = 0;
   const now = options.now ?? (() => new Date(Date.UTC(2026, 0, 6, 9, 0, tick++)).toISOString());
   const newId = (prefix: string) => `${prefix}-${(++seq).toString().padStart(4, "0")}`;

   const json = (status: number, body?: unknown) =>
      new Response(body === undefined ? null : JSON.stringify(body), {
         status,
         headers: body === undefined ? {} : { "Content-Type": "application/json" },
      });
   const invalid = (fields: Issue[]) => json(422, { code: "validation_error", fields });
   const conflict = (current: number) => json(409, { code: "version_conflict", current_version: current });
   const notFound = () => json(404, { code: "not_found" });
   const changed = (status: number, body?: unknown) => {
      options.onChange?.(clone(graph));
      return json(status, body);
   };

   function text(body: Body, field: string, max: number, required: boolean, issues: Issue[]): string | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (typeof v !== "string") issues.push({ field, reason: "invalid_value" });
      else if (required && !v.trim()) issues.push({ field, reason: "required" });
      else if (v.length > max) issues.push({ field, reason: "too_long" });
      else return v.trim();
      return undefined;
   }
   function oneOf<T extends string>(body: Body, field: string, values: readonly T[], required: boolean, issues: Issue[]): T | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (typeof v === "string" && (values as readonly string[]).includes(v)) return v as T;
      issues.push({ field, reason: "invalid_value" });
      return undefined;
   }
   function month(body: Body, field: string, required: boolean, issues: Issue[]): string | null | undefined {
      const v = body[field];
      if (v === undefined) {
         if (required) issues.push({ field, reason: "required" });
         return undefined;
      }
      if (v === null && !required) return null;
      if (typeof v === "string" && MONTH.test(v)) return v;
      issues.push({ field, reason: "invalid_format" });
      return undefined;
   }
   const version = (body: Body) => (typeof body.version === "number" && Number.isInteger(body.version) ? body.version : null);

   function createExperience(body: Body) {
      const issues: Issue[] = [];
      const kind = oneOf(body, "kind", EXPERIENCE_KINDS, true, issues);
      const title = text(body, "title", 200, true, issues);
      const organization = text(body, "organization", 200, false, issues) ?? "";
      const started = month(body, "started_on", true, issues);
      const ended = month(body, "ended_on", false, issues) ?? null;
      const summary = text(body, "summary", 2000, false, issues) ?? "";
      if (started && ended && ended < started) issues.push({ field: "ended_on", reason: "invalid_value" });
      if (issues.length || !kind || !title || !started) return invalid(issues);
      const t = now();
      const row: Experience = {
         id: newId("exp"),
         kind,
         title,
         organization,
         started_on: started,
         ended_on: ended,
         summary,
         status: "active",
         version: 1,
         created_at: t,
         updated_at: t,
      };
      graph.experiences.push(row);
      return changed(201, row);
   }

   function updateExperience(row: Experience, body: Body) {
      const v = version(body);
      if (v === null) return invalid([{ field: "version", reason: "required" }]);
      if (v !== row.version) return conflict(row.version);
      const issues: Issue[] = [];
      const kind = oneOf(body, "kind", EXPERIENCE_KINDS, false, issues);
      const title = body.title === undefined ? undefined : text(body, "title", 200, true, issues);
      const organization = text(body, "organization", 200, false, issues);
      const started = month(body, "started_on", false, issues);
      const ended = month(body, "ended_on", false, issues);
      const summary = text(body, "summary", 2000, false, issues);
      const status = oneOf(body, "status", ["active", "archived"] as const, false, issues);
      const s = started ?? row.started_on;
      const e = ended === undefined ? row.ended_on : ended;
      if (e && e < s) issues.push({ field: "ended_on", reason: "invalid_value" });
      if (issues.length) return invalid(issues);
      Object.assign(row, {
         ...(kind && { kind }),
         ...(title && { title }),
         ...(organization !== undefined && { organization }),
         started_on: s,
         ended_on: e,
         ...(summary !== undefined && { summary }),
         ...(status && { status }),
         version: row.version + 1,
         updated_at: now(),
      });
      return changed(200, row);
   }

   function deleteExperience(experienceId: string) {
      const claims = new Set(graph.claims.filter((c) => c.experience_id === experienceId).map((c) => c.id));
      graph = {
         ...graph,
         experiences: graph.experiences.filter((e) => e.id !== experienceId),
         claims: graph.claims.filter((c) => !claims.has(c.id)),
         story_claims: graph.story_claims.filter((l) => !claims.has(l.claim_id)),
         story_experiences: graph.story_experiences.filter((l) => l.experience_id !== experienceId),
      };
      return changed(204);
   }

   function addClaim(experienceId: string, body: Body) {
      const issues: Issue[] = [];
      const kind = oneOf(body, "kind", CLAIM_KINDS, true, issues);
      const claimText = text(body, "text", 1000, true, issues);
      const provenance = oneOf(body, "provenance", PROVENANCES, true, issues);
      const sensitivity = oneOf(body, "sensitivity", SENSITIVITIES, false, issues) ?? "normal";
      const excerpt = body.source_excerpt === null ? null : (text(body, "source_excerpt", 2000, false, issues) ?? null);
      if (body.status !== undefined) issues.push({ field: "status", reason: "unknown_field" });
      if (issues.length || !kind || !claimText || !provenance) return invalid(issues);
      const t = now();
      const manual = provenance === "manual";
      const row: Claim = {
         id: newId("clm"),
         experience_id: experienceId,
         kind,
         text: claimText,
         status: manual ? "confirmed" : "suggested",
         provenance,
         sensitivity,
         source_excerpt: excerpt,
         confirmed_at: manual ? t : null,
         ai_usage_event_id: typeof body.ai_usage_event_id === "string" ? body.ai_usage_event_id : null,
         version: 1,
         created_at: t,
         updated_at: t,
      };
      graph.claims.push(row);
      return changed(201, row);
   }

   /** Confirm, edit-and-confirm, correct a confirmed fact (bumps its version: linked stories go stale), or reject. */
   function decideClaim(row: Claim, body: Body) {
      const v = version(body);
      const issues: Issue[] = [];
      const decision = oneOf(body, "decision", ["confirm", "reject"] as const, true, issues);
      const edited = text(body, "text", 1000, false, issues);
      const kind = oneOf(body, "kind", CLAIM_KINDS, false, issues);
      if (v === null) issues.push({ field: "version", reason: "required" });
      if (issues.length || !decision || v === null) return invalid(issues);
      if (v !== row.version) return conflict(row.version);
      if (decision === "reject" && (edited !== undefined || kind !== undefined)) return invalid([{ field: "text", reason: "unknown_field" }]);
      const t = now();
      const contentChanged = (edited !== undefined && edited !== row.text) || (kind !== undefined && kind !== row.kind);
      const statusChanged = row.status !== (decision === "confirm" ? "confirmed" : "rejected");
      if (!contentChanged && !statusChanged) return json(200, row);
      Object.assign(row, {
         status: decision === "confirm" ? "confirmed" : "rejected",
         text: edited ?? row.text,
         kind: kind ?? row.kind,
         confirmed_at: decision === "confirm" ? (row.status === "confirmed" ? row.confirmed_at : t) : null,
         version: row.version + 1,
         updated_at: t,
      });
      // Confirming an unchanged suggestion is not a correction: re-pin its links so no story goes stale.
      if (!contentChanged) for (const l of graph.story_claims) if (l.claim_id === row.id) l.claim_version = row.version;
      return changed(200, row);
   }

   function storyBody(body: Body, partial: boolean, issues: Issue[]) {
      const title = body.title === undefined && partial ? undefined : text(body, "title", 200, true, issues);
      const framework = oneOf(body, "framework", ["star", "free_form"] as const, !partial, issues);
      const notes = text(body, "notes", 20_000, false, issues);
      const year = body.year;
      if (year !== undefined && year !== null && !(typeof year === "number" && Number.isInteger(year) && year >= 1900 && year <= 2100)) {
         issues.push({ field: "year", reason: "invalid_value" });
      }
      const fields = body.fields;
      if (fields !== undefined) {
         const ok =
            typeof fields === "object" &&
            fields !== null &&
            Object.entries(fields).every(([k, v]) => ["situation", "task", "action", "result"].includes(k) && typeof v === "string" && v.length <= 5000);
         if (!ok) issues.push({ field: "fields", reason: "invalid_value" });
      }
      const tags = body.tags;
      if (tags !== undefined && !(Array.isArray(tags) && tags.every((t) => typeof t === "string"))) issues.push({ field: "tags", reason: "invalid_value" });
      return {
         ...(title !== undefined && { title }),
         ...(framework && { framework }),
         ...(notes !== undefined && { notes }),
         ...(year !== undefined && { year: year as number | null }),
         ...(fields !== undefined && { fields: fields as Story["fields"] }),
         ...(tags !== undefined && { tags: tags as string[] }),
      };
   }

   function putMappings(storyId: string, body: Body) {
      const list = body.mappings;
      if (!Array.isArray(list)) return invalid([{ field: "mappings", reason: "required" }]);
      const issues: Issue[] = [];
      const seen = new Set<string>();
      const rows: CompetencyMapping[] = [];
      list.forEach((m: unknown, i) => {
         const r = (typeof m === "object" && m !== null ? m : {}) as Body;
         const framework = oneOf(r, "framework", FRAMEWORKS, true, issues);
         const cid = typeof r.competency_id === "string" && COMPETENCY_ID.test(r.competency_id) ? r.competency_id : null;
         if (!cid) issues.push({ field: `mappings[${i}].competency_id`, reason: "invalid_format" });
         const strength = oneOf(r, "strength", ["primary", "supporting"] as const, true, issues);
         const origin = oneOf(r, "origin", ["user", "suggested"] as const, true, issues);
         if (typeof r.accepted !== "boolean") issues.push({ field: `mappings[${i}].accepted`, reason: "required" });
         if (origin === "user" && r.accepted === false) issues.push({ field: `mappings[${i}].accepted`, reason: "invalid_value" });
         const key = `${framework}:${cid}`;
         if (seen.has(key)) issues.push({ field: `mappings[${i}]`, reason: "invalid_value" });
         seen.add(key);
         if (framework && cid && strength && origin) rows.push({ story_id: storyId, framework, competency_id: cid, strength, origin, accepted: r.accepted === true });
      });
      if (issues.length) return invalid(issues);
      graph.mappings = [...graph.mappings.filter((m) => m.story_id !== storyId), ...rows];
      return changed(200, rows);
   }

   async function handle(method: string, path: string, body: Body): Promise<Response> {
      const parts = path.split("/").filter(Boolean).map(decodeURIComponent);
      const [a, b, c, d, e, f] = parts;

      if (method === "GET" && a === "graph" && parts.length === 1) return json(200, graph);
      if (method === "POST" && a === "delete-all" && parts.length === 1) {
         if (body.confirm !== "delete-all") return invalid([{ field: "confirm", reason: "invalid_value" }]);
         const deleted = Object.fromEntries(Object.entries(graph).map(([k, rows]) => [k, (rows as unknown[]).length]));
         graph = clone(EMPTY_GRAPH);
         return changed(200, { deleted });
      }

      if (a === "experiences") {
         if (parts.length === 1 && method === "POST") return createExperience(body);
         const row = graph.experiences.find((x) => x.id === b);
         if (!row) return notFound();
         if (parts.length === 2 && method === "PATCH") return updateExperience(row, body);
         if (parts.length === 2 && method === "DELETE") return deleteExperience(row.id);
         if (parts.length === 3 && c === "claims" && method === "POST") return addClaim(row.id, body);
      }

      if (a === "claims" && c === "decision" && parts.length === 3 && method === "POST") {
         const row = graph.claims.find((x) => x.id === b);
         return row ? decideClaim(row, body) : notFound();
      }

      if (a === "v2" && b === "stories") {
         if (parts.length === 2 && method === "POST") {
            const issues: Issue[] = [];
            const fields = storyBody(body, false, issues);
            if (issues.length) return invalid(issues);
            const t = now();
            const row: Story = {
               id: newId("sty"),
               title: fields.title ?? "",
               framework: fields.framework ?? "star",
               notes: fields.notes ?? "",
               year: fields.year ?? null,
               fields: fields.fields ?? {},
               tags: fields.tags ?? [],
               answer_ids: [],
               created_at: t,
               updated_at: t,
               version: 1,
            };
            graph.stories.push(row);
            return changed(201, row);
         }
         const story = graph.stories.find((s) => s.id === c);
         if (!story) return notFound();
         if (parts.length === 3 && method === "PATCH") {
            const v = version(body);
            if (v === null) return invalid([{ field: "version", reason: "required" }]);
            if (v !== story.version) return conflict(story.version);
            const issues: Issue[] = [];
            const fields = storyBody(body, true, issues);
            if (!Object.keys(fields).length) issues.push({ field: "body", reason: "required" });
            if (issues.length) return invalid(issues);
            Object.assign(story, fields, { version: story.version + 1, updated_at: now() });
            return changed(200, story);
         }
         if (parts.length === 3 && method === "DELETE") {
            graph = {
               ...graph,
               stories: graph.stories.filter((s) => s.id !== story.id),
               story_claims: graph.story_claims.filter((l) => l.story_id !== story.id),
               story_experiences: graph.story_experiences.filter((l) => l.story_id !== story.id),
               mappings: graph.mappings.filter((m) => m.story_id !== story.id),
               story_questions: graph.story_questions.filter((q) => q.story_id !== story.id),
            };
            return changed(204);
         }
         if (d === "claims" && parts.length === 5) {
            const claimRow = graph.claims.find((x) => x.id === e);
            if (!claimRow) return notFound();
            const links = graph.story_claims;
            const existing = links.find((l) => l.story_id === story.id && l.claim_id === claimRow.id);
            if (method === "PUT") {
               if (claimRow.status === "rejected") return invalid([{ field: "claim_id", reason: "invalid_value" }]);
               if (existing) existing.claim_version = claimRow.version;
               else {
                  const position = links.filter((l) => l.story_id === story.id).length;
                  links.push({ story_id: story.id, claim_id: claimRow.id, claim_version: claimRow.version, position });
                  if (!graph.story_experiences.some((l) => l.story_id === story.id && l.experience_id === claimRow.experience_id)) {
                     graph.story_experiences.push({ story_id: story.id, experience_id: claimRow.experience_id });
                  }
               }
               return changed(204);
            }
            if (method === "DELETE") {
               graph.story_claims = links.filter((l) => l !== existing);
               return changed(204);
            }
         }
         if (d === "experiences" && parts.length === 5) {
            if (!graph.experiences.some((x) => x.id === e)) return notFound();
            const has = graph.story_experiences.some((l) => l.story_id === story.id && l.experience_id === e);
            if (method === "PUT") {
               if (!has) graph.story_experiences.push({ story_id: story.id, experience_id: e });
               return changed(204);
            }
            if (method === "DELETE") {
               graph.story_experiences = graph.story_experiences.filter((l) => !(l.story_id === story.id && l.experience_id === e));
               return changed(204);
            }
         }
         if (d === "mappings" && parts.length === 4 && method === "PUT") return putMappings(story.id, body);
         if (d === "questions" && parts.length === 6) {
            const others = graph.story_questions.filter((q) => !(q.story_id === story.id && q.content_id === e && q.question_id === f));
            if (method === "PUT") {
               const snapshot = typeof body.question_snapshot === "string" ? body.question_snapshot.trim() : "";
               if (!snapshot) return invalid([{ field: "question_snapshot", reason: "required" }]);
               graph.story_questions = [...others, { story_id: story.id, content_id: e, question_id: f, question_snapshot: snapshot }];
               return changed(204);
            }
            if (method === "DELETE") {
               graph.story_questions = others;
               return changed(204);
            }
         }
      }
      return notFound();
   }

   const fakeFetch: typeof fetch = async (input, init) => {
      const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url, "http://fake.local");
      const prefix = "/me/prep";
      if (!url.pathname.startsWith(prefix)) return notFound();
      const headers = new Headers(init?.headers);
      if (!headers.get("Authorization")?.startsWith("Bearer ")) return json(401, { code: "unauthenticated" });
      let body: Body = {};
      if (typeof init?.body === "string") {
         try {
            const parsed: unknown = JSON.parse(init.body);
            if (typeof parsed === "object" && parsed !== null && !Array.isArray(parsed)) body = parsed as Body;
         } catch {
            return invalid([{ field: "body", reason: "invalid_format" }]);
         }
      }
      return handle((init?.method ?? "GET").toUpperCase(), url.pathname.slice(prefix.length), body);
   };

   return { fetch: fakeFetch, snapshot: () => clone(graph) };
}

export type FakeBehavioralApi = ReturnType<typeof createFakeBehavioralApi>;
