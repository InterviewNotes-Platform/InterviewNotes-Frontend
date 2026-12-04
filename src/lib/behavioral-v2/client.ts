/**
 * Typed client for the Behavioral V2 Level 1 routes (specs#125 `behavioral-v2/spec.md` §6 at 6d8bf8d) under `/me/prep`.
 * Stories, export and delete-all are the P7 routes, reached through the P7 client unchanged. Same transport rules as
 * P7: a bearer token per request, `no-store`, no cookies, typed outcomes; no environment, no state.
 *
 * §6 fixes paths and request fields, not response bodies. The graph read is checked strictly; graph writes are read
 * as accepted on any 2xx and the caller rereads the graph, so no write response shape is assumed.
 */
import { createPrepClient, type PrepClientConfig } from "@/lib/prep/client";
import { isRecord, readIssues } from "@/lib/prep/guards";
import type { PrepResult } from "@/lib/prep/types";

import { isGraph } from "./guards";
import type {
   ClaimCorrection,
   ClaimCreate,
   ClaimDecision,
   ExperienceCreate,
   ExperienceUpdate,
   Framework,
   Graph,
   MappingCreate,
   QuestionCreate,
   StoryGraphInput,
} from "./types";

export const BEHAVIORAL_TIMEOUT_MS = 60_000;

export type BehavioralClientConfig = PrepClientConfig;

type Reader<T> = (response: Response) => Promise<{ value: T } | null>;

const graphReader: Reader<Graph> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isGraph(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const accepted: Reader<void> = async () => ({ value: undefined });
const id = encodeURIComponent;

export function createBehavioralClient(config: BehavioralClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? BEHAVIORAL_TIMEOUT_MS;
   const p7 = createPrepClient(config);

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

   const story = (storyId: string) => `/stories/${id(storyId)}`;
   const mapping = (storyId: string, framework: Framework, competencyId: string) => `${story(storyId)}/mappings/${id(framework)}/${id(competencyId)}`;

   return {
      getGraph: (): Promise<PrepResult<Graph>> => call("GET", "/graph", graphReader),

      createExperience: (body: ExperienceCreate): Promise<PrepResult<void>> => call("POST", "/experiences", accepted, body),
      updateExperience: (experienceId: string, body: ExperienceUpdate): Promise<PrepResult<void>> =>
         call("PATCH", `/experiences/${id(experienceId)}`, accepted, body),
      /** Deletes its facts and their story links; stories survive (privacy-export-delete §4). */
      deleteExperience: (experienceId: string): Promise<PrepResult<void>> => call("DELETE", `/experiences/${id(experienceId)}`, accepted),

      addClaim: (experienceId: string, body: ClaimCreate): Promise<PrepResult<void>> =>
         call("POST", `/experiences/${id(experienceId)}/claims`, accepted, body),
      decideClaim: (claimId: string, body: ClaimDecision): Promise<PrepResult<void>> => call("POST", `/claims/${id(claimId)}/decision`, accepted, body),
      correctClaim: (claimId: string, body: ClaimCorrection): Promise<PrepResult<void>> => call("POST", `/claims/${id(claimId)}/correct`, accepted, body),
      /** One-step undo: swaps the fact with its last revision; 422 when there is none (spec §2). */
      undoClaim: (claimId: string, expectedVersion: number): Promise<PrepResult<void>> =>
         call("POST", `/claims/${id(claimId)}/undo`, accepted, { expected_version: expectedVersion }),

      createStory: p7.createStory,
      updateStory: p7.updateStory,
      deleteStory: p7.deleteStory,

      /** Replaces the story's experience and fact links; the P7 row is not changed. */
      setStoryGraph: (storyId: string, body: StoryGraphInput): Promise<PrepResult<void>> => call("PUT", `${story(storyId)}/graph`, accepted, body),
      /** The owner re-read a stale story: re-pins its facts at their current versions. */
      reviewStory: (storyId: string): Promise<PrepResult<void>> => call("POST", `${story(storyId)}/review`, accepted),

      addMapping: (storyId: string, body: MappingCreate): Promise<PrepResult<void>> => call("POST", `${story(storyId)}/mappings`, accepted, body),
      acceptMapping: (storyId: string, framework: Framework, competencyId: string): Promise<PrepResult<void>> =>
         call("POST", `${mapping(storyId, framework, competencyId)}/accept`, accepted),
      deleteMapping: (storyId: string, framework: Framework, competencyId: string): Promise<PrepResult<void>> =>
         call("DELETE", mapping(storyId, framework, competencyId), accepted),

      addQuestion: (storyId: string, body: QuestionCreate): Promise<PrepResult<void>> => call("POST", `${story(storyId)}/questions`, accepted, body),
      deleteQuestion: (storyId: string, contentId: string, questionId: string): Promise<PrepResult<void>> =>
         call("DELETE", `${story(storyId)}/questions/${id(contentId)}/${id(questionId)}`, accepted),

      /** The P7 export document; it carries a `behavioral_v2` section once L1-T5 lands (privacy-export-delete §4). */
      exportJson: p7.exportJson,
      /** P7 delete-all; it removes graph rows in the same transaction (spec §5). */
      deleteAll: p7.deleteAll,
   };
}

export type BehavioralClient = ReturnType<typeof createBehavioralClient>;
