/**
 * Typed client for the Behavioral V2 AI actions under `/me/prep/ai` (Level 1 contract in
 * `ai-contract-sample.json`; pasted-JD fit is the Level 2 route). Capture/story/mapping results are suggestions:
 * nothing they return is saved until the user posts it back through the graph routes as a suggestion
 * (`provenance: ai_capture`, `origin: suggested`).
 * Same transport rules as the rest of this client: a bearer token per request, `no-store`, no cookies.
 */
import { isRecord } from "@/lib/prep/guards";
import type { PrepClientConfig } from "@/lib/prep/client";
import { CLAIM_KINDS, FRAMEWORKS, type ClaimKind, type Framework, type PracticeTurn } from "./types";

export const AI_TIMEOUT_MS = 120_000;
const STAR = ["situation", "task", "action", "result"];
const COMPETENCY_ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export type CaptureRequest = { experience_title: string; organization?: string | null; text: string };
export type SuggestedClaim = { kind: ClaimKind; text: string; source_excerpt: string; attestation?: string };
export type CaptureResult = { claims: SuggestedClaim[]; missing: string[] };

/** A confirmed fact the client sends; the action does not read the graph, so only confirmed facts are sent. */
export type ClaimContext = { id: string; kind: ClaimKind; text: string };
export type StoryDraftRequest = { title?: string | null; claims: ClaimContext[] };
export type StoryDraft = { title: string; fields: Record<string, string>; claim_ids: string[]; missing: string[] };

export type MapRequest = { title: string; claims: ClaimContext[]; frameworks?: Framework[] };
export type SuggestedMapping = { framework: Framework; competency_id: string; strength: "primary" | "supporting"; rationale: string; attestation?: string };
export type MapResult = { mappings: SuggestedMapping[]; missing: string[] };

export type MockDebriefRequest = { turns: PracticeTurn[]; session_id?: string };
/** Provider-only feedback plus facts the owner may choose to post back; with `session_id`, only coaching feedback is persisted. */
export type MockDebriefResult = { strengths: string[]; missing: string[]; suggested_claims: SuggestedClaim[] };

/** One pasted job description, processed in-request and never stored. Fit is always against the general taxonomy. */
export type JdFitRequest = { text: string };
export type JdFitCompetency = { competency_id: string; excerpt: string; status: "covered" | "thin" | "gap"; story_ids: string[] };
export type JdFitResult = { competencies: JdFitCompetency[]; missing: string[] };

/** The envelope's optional members: quota window and reset, the busy wait, and the consent document that is required. */
export type AiErrorInfo = { window?: "day" | "month"; resetsAt?: string; retryAfterSeconds?: number; requiredVersion?: string };
export type AiResult<T> =
   | { status: "ok"; data: T }
   | { status: "unauthenticated" }
   | { status: "failed"; code: string | null; cause: "transport" | "timeout" | "upstream" | "malformed"; info?: AiErrorInfo };

const onlyKeys = (v: Record<string, unknown>, keys: string[]) => Object.keys(v).every((k) => keys.includes(k));
const isText = (v: unknown, max: number, min = 1): v is string => typeof v === "string" && v.length >= min && v.length <= max;
const isList = <T,>(v: unknown, max: number, item: (x: unknown) => x is T): v is T[] => Array.isArray(v) && v.length <= max && v.every(item);
const isGap = (v: unknown): v is string => isText(v, 500, 0);
const isKind = (v: unknown): v is ClaimKind => (CLAIM_KINDS as readonly unknown[]).includes(v);

function isSuggestedClaim(v: unknown): v is SuggestedClaim {
   return isRecord(v) && onlyKeys(v, ["kind", "text", "source_excerpt", "attestation"]) && isKind(v.kind) && isText(v.text, 2000) && isText(v.source_excerpt, 200) && (v.attestation === undefined || isText(v.attestation, 2048));
}
export function isCaptureResult(v: unknown): v is CaptureResult {
   return isRecord(v) && onlyKeys(v, ["claims", "missing"]) && isList(v.claims, 10, isSuggestedClaim) && isList(v.missing, 10, isGap);
}
/** Also refuses a draft citing a fact it was not given: the client links only what it sent. */
export function isStoryDraft(v: unknown, sent: ClaimContext[] = []): v is StoryDraft {
   const ids = new Set(sent.map((c) => c.id));
   return (
      isRecord(v) &&
      onlyKeys(v, ["title", "fields", "claim_ids", "missing"]) &&
      isText(v.title, 200) &&
      isRecord(v.fields) &&
      Object.entries(v.fields).every(([k, t]) => STAR.includes(k) && isText(t, 4000, 0)) &&
      isList(v.claim_ids, 20, (x): x is string => typeof x === "string" && (!sent.length || ids.has(x))) &&
      isList(v.missing, 10, isGap)
   );
}
function isSuggestedMapping(v: unknown): v is SuggestedMapping {
   return (
      isRecord(v) &&
      onlyKeys(v, ["framework", "competency_id", "strength", "rationale", "attestation"]) &&
      (FRAMEWORKS as readonly unknown[]).includes(v.framework) &&
      typeof v.competency_id === "string" &&
      v.competency_id.length <= 100 &&
      COMPETENCY_ID.test(v.competency_id) &&
      (v.strength === "primary" || v.strength === "supporting") &&
      isText(v.rationale, 500, 0) &&
      (v.attestation === undefined || isText(v.attestation, 2048))
   );
}
export function isMapResult(v: unknown): v is MapResult {
   return isRecord(v) && onlyKeys(v, ["mappings", "missing"]) && isList(v.mappings, 10, isSuggestedMapping) && isList(v.missing, 10, isGap);
}
export function isMockDebriefResult(v: unknown): v is MockDebriefResult {
   return (
      isRecord(v) &&
      onlyKeys(v, ["strengths", "missing", "suggested_claims"]) &&
      isList(v.strengths, 10, isGap) &&
      isList(v.missing, 10, isGap) &&
      isList(v.suggested_claims, 5, isSuggestedClaim)
   );
}
function isJdFitCompetency(v: unknown): v is JdFitCompetency {
   return (
      isRecord(v) &&
      onlyKeys(v, ["competency_id", "excerpt", "status", "story_ids"]) &&
      typeof v.competency_id === "string" &&
      v.competency_id.length <= 100 &&
      COMPETENCY_ID.test(v.competency_id) &&
      isText(v.excerpt, 200) &&
      (v.status === "covered" || v.status === "thin" || v.status === "gap") &&
      isList(v.story_ids, 10, (x): x is string => typeof x === "string" && x.length > 0)
   );
}
export function isJdFitResult(v: unknown): v is JdFitResult {
   return isRecord(v) && onlyKeys(v, ["competencies", "missing"]) && isList(v.competencies, 10, isJdFitCompetency) && isList(v.missing, 10, isGap);
}

export function readAiErrorInfo(p: Record<string, unknown>, retryAfter: string | null): AiErrorInfo | undefined {
   const info: AiErrorInfo = {};
   if (p.window === "day" || p.window === "month") info.window = p.window;
   if (typeof p.resets_at === "string" && !Number.isNaN(Date.parse(p.resets_at))) info.resetsAt = p.resets_at;
   const wait = Number.isInteger(p.retry_after_seconds) ? (p.retry_after_seconds as number) : Number(retryAfter);
   if (Number.isInteger(wait) && wait >= 1) info.retryAfterSeconds = wait;
   if (typeof p.required_version === "string") info.requiredVersion = p.required_version;
   return Object.keys(info).length ? info : undefined;
}

export function createBehavioralAiClient(config: PrepClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? AI_TIMEOUT_MS;

   async function post<T>(route: string, action: string, body: unknown, isResult: (v: unknown) => v is T): Promise<AiResult<T>> {
      const token = await config.getAccessToken().catch(() => null);
      if (!token) return { status: "unauthenticated" };
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
         timedOut = true;
         controller.abort();
      }, timeoutMs);
      const lost = (): AiResult<T> => ({ status: "failed", code: null, cause: timedOut ? "timeout" : "transport" });
      try {
         let response: Response;
         try {
            response = await doFetch(`${base}/me/prep/ai/${route}`, {
               method: "POST",
               headers: { Authorization: `Bearer ${token}`, Accept: "application/json", "Content-Type": "application/json" },
               body: JSON.stringify(body),
               cache: "no-store",
               credentials: "omit",
               signal: controller.signal,
            });
         } catch {
            return lost();
         }
         if (response.status === 401) return { status: "unauthenticated" };
         let payload: unknown = null;
         try {
            payload = await response.json();
         } catch {
            // Handled below: malformed on 2xx, an uncoded failure otherwise.
         }
         if (!response.ok) {
            const upstreamCode = isRecord(payload) && typeof payload.code === "string" ? payload.code : null;
            const code = upstreamCode === "ai_not_entitled" && response.status !== 403 ? null : upstreamCode;
            const info = isRecord(payload) ? readAiErrorInfo(payload, response.headers.get("Retry-After")) : undefined;
            return { status: "failed", code, cause: "upstream", ...(info && { info }) };
         }
         return isRecord(payload) && onlyKeys(payload, ["action", "result"]) && payload.action === action && isResult(payload.result)
            ? { status: "ok", data: payload.result }
            : { status: "failed", code: null, cause: "malformed" };
      } catch {
         return lost();
      } finally {
         clearTimeout(timer);
      }
   }

   return {
      capture: (body: CaptureRequest) => post("capture", "capture", body, isCaptureResult),
      storyFromClaims: (body: StoryDraftRequest) => post("story-from-claims", "story_draft", body, (v): v is StoryDraft => isStoryDraft(v, body.claims)),
      mapCompetencies: (body: MapRequest) => post("map-competencies", "map_competency", body, isMapResult),
      mockDebrief: (body: MockDebriefRequest) => post("mock-debrief", "mock_debrief", body, isMockDebriefResult),
      jdFit: (body: JdFitRequest) => post("jd-fit", "jd_fit", body, isJdFitResult),
   };
}
export type BehavioralAiClient = ReturnType<typeof createBehavioralAiClient>;

type AiAction = "capture" | "draft" | "map" | "fit" | "debrief";
const WHAT: Record<AiAction, string> = { capture: "suggest facts", draft: "draft a story", map: "suggest competencies", fit: "check a job description", debrief: "write a debrief" };
const KEPT = "Nothing was saved and your facts are unchanged.";

/** What the user is told for each AI error code (backend `3f5fdc7` error table). An unknown code is never echoed. */
export function aiFailureMessage(code: string | null, action: AiAction, info: AiErrorInfo = {}): string {
   const what = WHAT[action];
   switch (code) {
      case "ai_consent_required":
         return `AI help needs your consent first, so nothing was sent. Review and accept the AI use terms in Prepare, then try again. ${KEPT}`;
      case "ai_disabled":
         return `AI help isn't available for your account right now, so we couldn't ${what}. ${KEPT}`;
      case "ai_not_entitled":
         return `This part of AI help needs Premium, so we couldn't ${what}. ${KEPT} Your existing information remains available; review plans if you want to upgrade.`;
      case "ai_unavailable":
         return `AI help is unavailable, so we couldn't ${what} just now. ${KEPT} You can try again later.`;
      case "ai_input_too_large":
         return `This is too long for AI help to read, so we couldn't ${what}. ${KEPT} Use fewer or shorter facts, then try again.`;
      case "ai_quota_exhausted":
         return `You've used ${info.window === "month" ? "this month's" : info.window === "day" ? "today's" : "your"} AI help, so we couldn't ${what}. ${KEPT}`;
      case "ai_busy":
         return `AI help is busy, so we couldn't ${what} just now. ${KEPT} Try again ${info.retryAfterSeconds ? `in about ${info.retryAfterSeconds} seconds` : "in a moment"}.`;
      case "not_found":
         return `AI help isn't part of this preview, so we couldn't ${what}. ${KEPT}`;
      default:
         return `We couldn't ${what} just now. ${KEPT} You can try again.`;
   }
}
