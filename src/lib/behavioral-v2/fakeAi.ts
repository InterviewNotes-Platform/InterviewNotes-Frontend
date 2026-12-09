/**
 * Deterministic stand-ins for the Behavioral V2 AI actions. The Level 1 actions match the backend fake provider's
 * exchanges in `ai-contract-sample.json`. They only rearrange and quote what they are given: no fact, number or name is added,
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

const IMPORT_ACTION_WORDS = ["led", "built", "created", "designed", "implemented", "coordinated", "migrated", "launched", "delivered", "improved", "reduced", "increased", "saved", "owned", "managed", "maintained", "mentored", "monitored", "partnered", "analyzed", "developed", "optimized", "refactored", "resolved", "supported", "tested", "wrote", "deployed", "automated", "negotiated"];
const IMPORT_RESULT_WORDS = ["improved", "reduced", "increased", "dropped", "saved", "delivered", "shipped", "launched", "recovered", "percent"];
const importEscape = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const IMPORT_WORD = /[\w&'-]+/g;
const IMPORT_CUT_NUMBER = /\d+(?:[.,:]\d+)*(?:[^\W\d_]+|%|[-/][^\W\d_]+)*/g;

/** The backend fake's safe excerpt cut: never end inside a number or capitalized name. */
function importCut(text: string, limit: number): string {
   if (text.length <= limit) return text;
   let end = limit;
   for (;;) {
      let adjusted = end;
      for (const match of text.matchAll(IMPORT_WORD)) {
         const start = match.index ?? 0;
         if (start >= end) break;
         if (start < end && end < start + match[0].length && /[A-Z]/.test(match[0])) adjusted = Math.min(adjusted, start);
      }
      for (const match of text.matchAll(IMPORT_CUT_NUMBER)) {
         const start = match.index ?? 0;
         if (start >= end) break;
         if (start < end && end < start + match[0].length) adjusted = Math.min(adjusted, start);
      }
      if (adjusted === end) return text.slice(0, end).trimEnd();
      end = adjusted;
   }
}

const IMPORT_SECTION_HEADINGS = new Set(["awards", "certifications", "contact", "education", "employment", "experience", "projects", "references", "skills", "summary", "work experience"]);
const IMPORT_CONTACT = /@|\b\d{3}[-. )]?\d{3}[-. ]?\d{4}\b/i;
const IMPORT_TARGET = /^\W*(?:target|goal|objective|aim)\b|\b(?:target|goal|objective|aim)\s+(?:is|was|remains)\s+to\b|\bplan\s+to\b|\bplan\s+on\s+\w+ing\b|\bplan\s+for\s+(?:(?:a|an|the)\s+)?\d+(?:\.\d+)?\s*(?:percent\b|%)|^\W*plan\s+(?:to|for|on)\b|\b(?:plans|planned)\s+to\b|\b(?:is|are|am|was|were)\s+(?:planned|projected|expected)\s+(?:to|for|at|by)\b|^\W*(?:projected|expected)\b|^\W*(?:the|our)\s+(?:projected|expected)\s+(?:savings|increase|growth|revenue|sales|costs?)\b/i;
const IMPORT_FUTURE_CONDITION = /\b(?:once|after|when|whenever|if|as soon as)\b/i;
const IMPORT_COMPLETED_WORK = /\b(?:led|built|created|designed|implemented|coordinated|migrated|launched|delivered|improved|reduced|increased|saved|owned|managed|maintained|mentored|monitored|partnered|analyzed|developed|optimized|refactored|resolved|supported|tested|wrote|deployed|automated|negotiated|achieved|met|exceeded|completed)\b/i;
const IMPORT_URL_ONLY = /^\W*(?:https?:\/\/|www\.)\S+\W*$/i;
const IMPORT_ROLE_WORDS = ["responsible", "accountable", "ownership", "owned"];
const IMPORT_FIRST_WORD = /^(?:\W*(?:\d+[.)]|[①-⑳]))?\W*([a-z0-9]+(?:['-][a-z0-9]+)?)/;

/** Conservative fake extraction: omit contact/header material and plans rather than calling them career facts. */
function importCandidate(sentence: string): boolean {
   const stripped = sentence.trim().replace(/:$/, "");
   const lower = stripped.toLowerCase();
   const target = IMPORT_TARGET.exec(stripped);
   if (IMPORT_SECTION_HEADINGS.has(lower) || IMPORT_CONTACT.test(stripped) || IMPORT_URL_ONLY.test(stripped)) return false;
   if (target !== null) {
      const prefix = stripped.slice(0, target.index);
      if (!IMPORT_COMPLETED_WORK.test(prefix) || IMPORT_FUTURE_CONDITION.test(prefix)) return false;
   }
   const first = IMPORT_FIRST_WORD.exec(lower)?.[1];
   return /\bi\b/.test(lower) || (first !== undefined && IMPORT_ACTION_WORDS.includes(first)) || IMPORT_RESULT_WORDS.some((word) => new RegExp(`\\b${importEscape(word)}\\b`).test(lower)) || IMPORT_ROLE_WORDS.some((word) => lower.includes(word));
}

/** Résumé/profile extraction mirrored from the backend deterministic fake: extractive candidates only, never inferred facts. */
export function fakeResumeImportText(text: string): { claims: { kind: ClaimKind; text: string; source_excerpt: string }[]; missing: string[] } {
   const candidates = sentences(text).filter(importCandidate);
   const claims = candidates
      .slice(0, 10)
      .map((sentence) => {
         const lower = sentence.toLowerCase();
         const first = IMPORT_FIRST_WORD.exec(lower)?.[1];
         const kind: ClaimKind = IMPORT_RESULT_WORDS.some((word) => new RegExp(`\\b${importEscape(word)}\\b`).test(lower))
            ? "result"
            : /\bi\b/.test(lower) || (first !== undefined && IMPORT_ACTION_WORDS.includes(first))
              ? "action"
              : "responsibility";
         return { kind, text: importCut(sentence, 2000), source_excerpt: importCut(sentence, 200) };
      })
      .filter((claim) => claim.text && claim.source_excerpt);
   const missing: string[] = [];
   if (candidates.length > 10) missing.push("Only the first ten import segments were extracted; paste the remaining segments separately.");
   if (!claims.some((claim) => claim.kind === "result")) missing.push("What changed because of this work, and how do you know?");
   if (!claims.some((claim) => claim.kind === "action")) missing.push("What did you do yourself, in your own words?");
   return { claims, missing };
}

const escapeRe = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const RESULT_WORDS = ["improved", "reduced", "increased", "dropped", "saved", "delivered", "shipped", "launched", "recovered", "percent"];
const SITUATION_WORDS = ["when", "where", "team", "project", "incident", "context", "because"];
const WORD = /[\p{L}\p{N}_&'-]+/gu;
const CUT_NUMBER = /\d+(?:[.,:]\d+)*(?:\p{L}+|%|[-/]\p{L}+)*/gu;

/** At most `limit` characters, never ending inside a number or capitalized name; mirrors the backend fake. */
function cut(text: string, limit: number): string {
   if (text.length <= limit) return text;
   let end = limit;
   for (;;) {
      let adjusted = end;
      for (const match of text.matchAll(WORD)) {
         const index = match.index ?? 0;
         if (index >= end) break;
         if (index < end && end < index + match[0].length && [...match[0]].some((ch) => ch.toUpperCase() === ch && ch.toLowerCase() !== ch)) adjusted = Math.min(adjusted, index);
      }
      for (const match of text.matchAll(CUT_NUMBER)) {
         const index = match.index ?? 0;
         if (index >= end) break;
         if (index < end && end < index + match[0].length) adjusted = Math.min(adjusted, index);
      }
      if (adjusted === end) return text.slice(0, end).trimEnd();
      end = adjusted;
   }
}


/** Deterministic text-mock debrief: coaching from transcript structure plus extractive fact suggestions only. */
export function fakeMockDebrief(body: Body): Outcome {
   const issues: Issue[] = [];
   extra(body, ["turns", "session_id"], issues);
   if (body.session_id !== undefined && (typeof body.session_id !== "string" || !body.session_id || body.session_id.length > 100)) issues.push({ field: "session_id", reason: "invalid_value" });
   const raw = body.turns;
   if (!Array.isArray(raw) || !raw.length || raw.length > 10) issues.push({ field: "turns", reason: "invalid_value" });
   const turns = Array.isArray(raw)
      ? raw.flatMap((v: unknown, index: number) => {
           if (typeof v !== "object" || v === null || Array.isArray(v)) {
              issues.push({ field: `turns.${index}`, reason: "invalid_value" });
              return [];
           }
           const r = v as Body;
           extra(r, ["content_id", "question_id", "prompt_snapshot", "transcript"], issues);
           const prompt = typeof r.prompt_snapshot === "string" && r.prompt_snapshot.trim() && r.prompt_snapshot.length <= 2000 ? r.prompt_snapshot : null;
           const transcript = typeof r.transcript === "string" && r.transcript.trim() && r.transcript.length <= 10000 ? r.transcript : null;
           const content = typeof r.content_id === "string" && r.content_id.length > 0 && r.content_id.length <= 80 ? r.content_id : null;
           const question = typeof r.question_id === "string" && r.question_id.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(r.question_id) ? r.question_id : null;
           const contentMissing = r.content_id == null;
           const questionMissing = r.question_id == null;
           const validIdentity = contentMissing === questionMissing && (contentMissing || (content !== null && question !== null));
           if (!prompt || !transcript || !validIdentity) {
              issues.push({ field: `turns.${index}`, reason: "invalid_value" });
              return [];
           }
           return [{ prompt_snapshot: prompt, transcript, ...(contentMissing ? {} : { content_id: content, question_id: question }) }];
        })
      : [];
   if (issues.length) return { issues };

   const sentences = turns.flatMap((turn) => turn.transcript.split(/(?<=[.!?])\s+|\n+/).map((x) => x.trim()).filter(Boolean));
   const lower = sentences.join(" ").toLowerCase();
   const hasAction = sentences.some((sentence) => /\bi\b/.test(sentence.toLowerCase()));
   const hasResult = RESULT_WORDS.some((word) => new RegExp(`\\b${escapeRe(word)}\\b`).test(lower));
   const hasSituation = SITUATION_WORDS.some((word) => new RegExp(`\\b${escapeRe(word)}\\b`).test(lower));
   const strengths = [
      ...(hasSituation ? ["the answer names the situation or context."] : []),
      ...(hasAction ? ["the answer says what you did yourself."] : []),
      ...(hasResult ? ["the answer includes an outcome or measurement."] : []),
   ];
   const missing = [
      ...(hasSituation ? [] : ["name the situation and constraint before the actions."]),
      ...(hasAction ? [] : ["say what you did yourself, in your own words."]),
      ...(hasResult ? [] : ["say what changed because of the work, and how you know."]),
   ];
   const suggested_claims = sentences.slice(0, 5).flatMap((sentence) => {
      const lowerSentence = sentence.toLowerCase();
      const outcome = RESULT_WORDS.some((word) => new RegExp(`\\b${escapeRe(word)}\\b`).test(lowerSentence));
      const kind = outcome ? "result" : /\bi\b/.test(lowerSentence) ? "action" : "responsibility";
      const textValue = cut(sentence, 2000);
      const excerpt = cut(sentence, 200);
      return textValue && excerpt ? [{ kind, text: textValue, source_excerpt: excerpt }] : [];
   });
   return { ok: { action: "mock_debrief", result: { strengths, missing, suggested_claims } } };
}
/** General-taxonomy keyword signals mirrored from the backend deterministic fake. */
const JD_SIGNALS: [string, string[]][] = [
   ["ownership", ["owned", "ownership", "accountable", "own"]],
   ["delivering-results", ["delivered", "shipped", "launched", "deadline"]],
   ["technical-judgment", ["trade-off", "tradeoff", "design", "architecture"]],
   ["problem-solving-with-data", ["data", "measured", "analysis"]],
   ["customer-focus", ["customer", "users"]],
   ["disagreement-and-conflict", ["disagreed", "conflict", "pushback"]],
   ["influence-without-authority", ["influenced", "persuaded", "convinced"]],
   ["navigating-ambiguity", ["ambiguous", "unclear", "ambiguity"]],
   ["collaboration", ["partnered", "cross-functional", "together"]],
   ["developing-others", ["mentored", "coached", "onboarded", "mentor", "coach", "onboard"]],
   ["learning-from-failure", ["mistake", "failed", "failure", "learned"]],
   ["responsible-judgment", ["ethics", "privacy", "integrity"]],
   ["communication", ["explained", "presented", "documented"]],
   ["prioritization", ["prioritized", "deprioritized", "focus"]],
];
type FitCoverage = { status: "covered" | "thin" | "gap"; story_ids: string[] };

/** At most `limit` characters centred on a match, including the matched words whenever possible. */
function around(text: string, start: number, end: number, limit: number): string {
   if (text.length <= limit) return text;
   const middle = Math.floor((start + end) / 2);
   let left = Math.max(0, middle - Math.floor(limit / 2));
   const right0 = Math.min(text.length, left + limit);
   left = Math.max(0, right0 - limit);
   let right = right0;
   if (left > 0) {
      const before = text.lastIndexOf(" ", start - 1);
      if (before >= left) left = before + 1;
   }
   if (right < text.length) {
      const after = text.lastIndexOf(" ", right - 1);
      if (after >= end) right = after;
   }
   return text.slice(left, right).trim();
}

/**
 * The pasted-JD extraction plus the caller's server-style coverage lookup. The text itself is used only for this
 * answer: this fake has no persistence for it, and no career fact is read while extracting competencies.
 */
export function fakeJdFit(body: Body, coverageFor: (competencyId: string) => FitCoverage): Outcome {
   const issues: Issue[] = [];
   extra(body, ["text"], issues);
   const text = str(body.text, 20000, issues, "text");
   if (issues.length || text == null) return { issues };
   const parts = sentences(text);
   const competencies = [];
   for (const [competency_id, words] of JD_SIGNALS) {
      if (competencies.length === 10) break;
      const found = words
         .map((word) => new RegExp(`\\b${escapeRe(word)}\\b`, "i"))
         .map((re) => {
            for (const part of parts) {
               const match = re.exec(part);
               if (match) return { part, match };
            }
            return undefined;
         })
         .find((part) => part !== undefined);
      if (found) {
         const coverage = coverageFor(competency_id);
         competencies.push({
            competency_id,
            excerpt: around(found.part, found.match.index, found.match.index + found.match[0].length, 200),
            status: coverage.status,
            story_ids: coverage.story_ids.slice(0, 10),
         });
      }
   }
   return {
      ok: {
         action: "jd_fit",
         result: {
            competencies,
            missing: competencies.length ? [] : ["No competency signal was found in the pasted description."],
         },
      },
   };
}
