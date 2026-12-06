/**
 * Deterministic stand-ins for the three Behavioral V2 AI actions, matching the backend fake provider's exchanges in
 * `ai-contract-sample.json`. They only rearrange and quote what they are given: no fact, number or name is added,
 * and nothing is stored. No network, no model.
 */
import { CLAIM_KINDS, FRAMEWORKS, type ClaimKind, type Framework } from "./types";

type Body = Record<string, unknown>;
type Issue = { field: string; reason: string };
type Outcome = { ok: unknown } | { issues: Issue[] };

const str = (v: unknown, max: number, issues: Issue[], field: string, required = true): string | null => {
   if (v == null && !required) return null;
   if (typeof v !== "string") issues.push({ field, reason: "required" });
   else if (!v.trim()) issues.push({ field, reason: "too_short" });
   else if (v.length > max) issues.push({ field, reason: "too_long" });
   else return v;
   return null;
};
const extra = (body: Body, keys: string[], issues: Issue[]) => {
   for (const k of Object.keys(body)) if (!keys.includes(k)) issues.push({ field: k, reason: "extra_forbidden" });
};

function claimsOf(body: Body, issues: Issue[]) {
   const list = body.claims;
   if (!Array.isArray(list) || !list.length) {
      issues.push({ field: "claims", reason: "required" });
      return [];
   }
   if (list.length > 20) issues.push({ field: "claims", reason: "too_long" });
   return list.flatMap((c: unknown) => {
      const r = (c ?? {}) as Body;
      const ok = typeof r.id === "string" && (CLAIM_KINDS as readonly unknown[]).includes(r.kind) && typeof r.text === "string" && r.text.length > 0;
      if (!ok) issues.push({ field: "claims", reason: "invalid_value" });
      return ok ? [{ id: r.id as string, kind: r.kind as ClaimKind, text: r.text as string }] : [];
   });
}

const sentences = (text: string) => text.split(/(?<=[.!?])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
const kindOf = (s: string): ClaimKind => (/\d/.test(s) ? "metric" : /^(I|We)\s/.test(s) ? "action" : "responsibility");

export function fakeCapture(body: Body): Outcome {
   const issues: Issue[] = [];
   extra(body, ["experience_title", "organization", "text"], issues);
   str(body.experience_title, 200, issues, "experience_title");
   str(body.organization, 200, issues, "organization", false);
   const text = str(body.text, 20000, issues, "text");
   if (issues.length || text == null) return { issues };
   const claims = sentences(text)
      .slice(0, 10)
      .map((s) => ({ kind: kindOf(s), text: s.slice(0, 2000), source_excerpt: s.slice(0, 200).trimEnd() }));
   const missing: string[] = [];
   if (!claims.some((c) => c.kind === "metric" || c.kind === "result")) missing.push("What changed because of this work, and how do you know?");
   if (!claims.some((c) => c.kind === "action")) missing.push("What did you do yourself, in your own words?");
   return { ok: { action: "capture", result: { claims, missing } } };
}

const SECTION: Partial<Record<ClaimKind, string>> = { scope: "situation", responsibility: "task", action: "action", result: "result", metric: "result" };

export function fakeStoryDraft(body: Body): Outcome {
   const issues: Issue[] = [];
   extra(body, ["title", "claims"], issues);
   const title = str(body.title, 200, issues, "title", false);
   const claims = claimsOf(body, issues);
   if (issues.length) return { issues };
   const fields: Record<string, string> = { situation: "", task: "", action: "", result: "" };
   const used: string[] = [];
   for (const c of claims) {
      const key = SECTION[c.kind];
      if (!key) continue;
      fields[key] = fields[key] ? `${fields[key]} ${c.text}` : c.text;
      used.push(c.id);
   }
   const missing = Object.keys(fields).filter((k) => !fields[k]).map((k) => `No fact covers the ${k} yet.`);
   return { ok: { action: "story_draft", result: { title: title ?? claims[0].text.slice(0, 200), fields, claim_ids: used, missing } } };
}

/** Word signals per framework; a competency is suggested only when one of the user's own facts uses the word. */
const SIGNALS: Record<Framework, [RegExp, string, string, "primary" | "supporting"][]> = {
   general: [
      [/\bowned\b/i, "ownership", "owned", "primary"],
      [/\bpartnered\b/i, "collaboration", "partnered", "supporting"],
      [/\bcustomers?\b/i, "customer-focus", "customer", "supporting"],
   ],
   amazon_lp: [],
   google: [],
};

export function fakeMapping(body: Body): Outcome {
   const issues: Issue[] = [];
   extra(body, ["title", "claims", "frameworks"], issues);
   str(body.title, 200, issues, "title");
   const claims = claimsOf(body, issues);
   const frameworks = (body.frameworks ?? ["general"]) as unknown;
   if (!Array.isArray(frameworks) || !frameworks.length || frameworks.some((f) => !(FRAMEWORKS as readonly unknown[]).includes(f)))
      issues.push({ field: "frameworks", reason: "invalid_value" });
   if (issues.length) return { issues };
   const mappings = (frameworks as Framework[]).flatMap((framework) =>
      SIGNALS[framework]
         .filter(([re]) => claims.some((c) => re.test(c.text)))
         .map(([, competency_id, word, strength]) => ({ framework, competency_id, strength, rationale: `A fact says "${word}".` })),
   );
   return { ok: { action: "map_competency", result: { mappings: mappings.slice(0, 10), missing: mappings.length ? [] : ["No fact shows a competency signal yet."] } } };
}
