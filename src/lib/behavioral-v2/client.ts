/**
 * Typed client for the Behavioral V2 Level 1 routes (specs `behavioral-v2/spec.md` §6) under `/me/prep`. Same transport
 * rules as the P7 client: a bearer token per request, `no-store`, no cookies, typed outcomes. It reads no environment and
 * holds no state. Bodies are assumptions until the backend publishes them (see the contract questions in the PR).
 */
import { readIssues, isRecord } from "@/lib/prep/guards";
import type { PrepResult, Story } from "@/lib/prep/types";

import { isClaim, isDeleteAllResult, isExperience, isGraph, isMappingList, isStory } from "./guards";
import type {
   Claim,
   ClaimCreate,
   ClaimDecision,
   CompetencyMapping,
   DeleteAllResult,
   Experience,
   ExperienceCreate,
   ExperienceUpdate,
   Graph,
   MappingInput,
   StoryV2Create,
   StoryV2Update,
} from "./types";

export const BEHAVIORAL_TIMEOUT_MS = 60_000;

export type BehavioralClientConfig = {
   baseUrl: string;
   getAccessToken: () => Promise<string | null>;
   fetch?: typeof fetch;
   timeoutMs?: number;
};

type Reader<T> = (response: Response) => Promise<{ value: T } | null>;

function json<T>(isValid: (body: unknown) => body is T): Reader<T> {
   return async (response) => {
      try {
         const body: unknown = await response.json();
         return isValid(body) ? { value: body } : null;
      } catch {
         return null;
      }
   };
}

const noContent: Reader<void> = async () => ({ value: undefined });
const id = encodeURIComponent;

export function createBehavioralClient(config: BehavioralClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? BEHAVIORAL_TIMEOUT_MS;

   async function call<T>(method: string, path: string, read: Reader<T>, body?: unknown): Promise<PrepResult<T>> {
      const token = await config.getAccessToken().catch(() => null);
      if (!token) return { status: "unauthenticated" };
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
         timedOut = true;
         controller.abort();
      }, timeoutMs);
      try {
         const response = await doFetch(`${base}/me/prep${path}`, {
            method,
            headers: {
               Authorization: `Bearer ${token}`,
               Accept: "application/json",
               ...(body === undefined ? {} : { "Content-Type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
            cache: "no-store",
            credentials: "omit",
            signal: controller.signal,
         });
         return await interpret(response, read);
      } catch {
         return { status: "unavailable", cause: timedOut ? "timeout" : "transport" };
      } finally {
         clearTimeout(timer);
      }
   }

   async function interpret<T>(response: Response, read: Reader<T>): Promise<PrepResult<T>> {
      if (response.status === 401) return { status: "unauthenticated" };
      if (response.status === 404) return { status: "notFound" };
      if (response.status === 409 || response.status === 422) {
         const upstream: PrepResult<T> = { status: "unavailable", cause: "upstream" };
         let body: unknown;
         try {
            body = await response.json();
         } catch {
            return upstream;
         }
         if (!isRecord(body)) return upstream;
         if (response.status === 409) {
            const current = body.current_version;
            return body.code === "version_conflict" && typeof current === "number" && Number.isInteger(current)
               ? { status: "conflict", currentVersion: current }
               : upstream;
         }
         const fields = body.code === "validation_error" ? readIssues(body.fields) : null;
         return fields ? { status: "invalid", fields } : upstream;
      }
      if (!response.ok) return { status: "unavailable", cause: "upstream" };
      const result = await read(response);
      return result ? { status: "ok", data: result.value } : { status: "unavailable", cause: "malformed" };
   }

   return {
      getGraph: (): Promise<PrepResult<Graph>> => call("GET", "/graph", json(isGraph)),

      createExperience: (body: ExperienceCreate): Promise<PrepResult<Experience>> =>
         call("POST", "/experiences", json(isExperience), body),
      updateExperience: (experienceId: string, body: ExperienceUpdate): Promise<PrepResult<Experience>> =>
         call("PATCH", `/experiences/${id(experienceId)}`, json(isExperience), body),
      /** Cascades its claims and their story links; stories survive (spec §6, privacy-export-delete §3). */
      deleteExperience: (experienceId: string): Promise<PrepResult<void>> =>
         call("DELETE", `/experiences/${id(experienceId)}`, noContent),

      addClaim: (experienceId: string, body: ClaimCreate): Promise<PrepResult<Claim>> =>
         call("POST", `/experiences/${id(experienceId)}/claims`, json(isClaim), body),
      decideClaim: (claimId: string, body: ClaimDecision): Promise<PrepResult<Claim>> =>
         call("POST", `/claims/${id(claimId)}/decision`, json(isClaim), body),

      createStory: (body: StoryV2Create): Promise<PrepResult<Story>> => call("POST", "/v2/stories", json(isStory), body),
      updateStory: (storyId: string, body: StoryV2Update): Promise<PrepResult<Story>> =>
         call("PATCH", `/v2/stories/${id(storyId)}`, json(isStory), body),
      deleteStory: (storyId: string): Promise<PrepResult<void>> => call("DELETE", `/v2/stories/${id(storyId)}`, noContent),

      /** Pins the claim's current version; re-putting after a correction marks the story reviewed. */
      linkClaim: (storyId: string, claimId: string): Promise<PrepResult<void>> =>
         call("PUT", `/v2/stories/${id(storyId)}/claims/${id(claimId)}`, noContent),
      unlinkClaim: (storyId: string, claimId: string): Promise<PrepResult<void>> =>
         call("DELETE", `/v2/stories/${id(storyId)}/claims/${id(claimId)}`, noContent),
      linkExperience: (storyId: string, experienceId: string): Promise<PrepResult<void>> =>
         call("PUT", `/v2/stories/${id(storyId)}/experiences/${id(experienceId)}`, noContent),
      unlinkExperience: (storyId: string, experienceId: string): Promise<PrepResult<void>> =>
         call("DELETE", `/v2/stories/${id(storyId)}/experiences/${id(experienceId)}`, noContent),

      /** Replaces the story's whole mapping set; acceptance is sent as `accepted: true` (spec §6). */
      putMappings: (storyId: string, mappings: MappingInput[]): Promise<PrepResult<CompetencyMapping[]>> =>
         call("PUT", `/v2/stories/${id(storyId)}/mappings`, json(isMappingList), { mappings }),

      /** Not in §6: question links reuse the P7 answer↔story link today. Assumed path; contract question Q9. */
      linkQuestion: (storyId: string, contentId: string, questionId: string, snapshot: string): Promise<PrepResult<void>> =>
         call("PUT", `/v2/stories/${id(storyId)}/questions/${id(contentId)}/${id(questionId)}`, noContent, { question_snapshot: snapshot }),
      unlinkQuestion: (storyId: string, contentId: string, questionId: string): Promise<PrepResult<void>> =>
         call("DELETE", `/v2/stories/${id(storyId)}/questions/${id(contentId)}/${id(questionId)}`, noContent),

      /** The `behavioral_v2` export section (privacy-export-delete §4); read from the graph until L1-T5 adds it to `/export`. */
      exportGraph: (): Promise<PrepResult<Graph>> => call("GET", "/graph", json(isGraph)),
      /** P7 delete-all extended to V2 rows (L1-T5). */
      deleteAll: (): Promise<PrepResult<DeleteAllResult>> =>
         call("POST", "/delete-all", json(isDeleteAllResult), { confirm: "delete-all" }),
   };
}

export type BehavioralClient = ReturnType<typeof createBehavioralClient>;
