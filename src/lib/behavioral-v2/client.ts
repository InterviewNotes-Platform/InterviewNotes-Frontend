/**
 * Typed client for the Behavioral V2 Level 1 routes (specs#125 `behavioral-v2/spec.md` §6 at 6d8bf8d) under `/me/prep`.
 * Stories, export and delete-all are the P7 routes, reached through the P7 client unchanged. Same transport rules as
 * P7: a bearer token per request, `no-store`, no cookies, typed outcomes; no environment, no state.
 *
 * The graph read is `GET /graph` (checked strictly against the backend `GraphOut`) joined with the P7 story rows the
 * editor needs. Most writes are read as accepted on any 2xx and the caller rereads the graph; mission writes parse their
 * canonical row because mission creation needs its server ID.
 */
import { createPrepClient, type PrepClientConfig } from "@/lib/prep/client";
import { isRecord } from "@/lib/prep/guards";
import type { FieldIssue, PrepResult } from "@/lib/prep/types";

import type { Story } from "@/lib/prep/types";

import { createBehavioralAiClient, readAiErrorInfo, type AiErrorInfo } from "./ai";
import { isCheckInPreference, isCheckInPromptWrite, isCheckInState, isGraphOut, isProfileSuggestionResponse, isPromotionCriterion, isPromotionEvidenceLink, isPromotionPacket, isPromotionReadiness, isImportBatch, isImportCreated, isMission, isMissionDetail, isPracticeSession, isRecallOut, isRecallWriteOut, isStoryRehearsal, isVoiceConsentStatus, withLegacyMissions } from "./guards";
import { toGraph } from "./graphOut";
import type {
   ClaimCorrection,
   ClaimCreate,
   ClaimDecision,
   ExperienceCreate,
   ExperienceUpdate,
   Framework,
   Graph,
   GraphOut,
   ImportBatch,
   ImportCreate,
   ImportCreated,
   MappingCreate,
   Mission,
   MissionCreate,
   MissionDetail,
   MissionUpdate,
   PracticeSession,
   PracticeSessionCreate,
   PracticeSessionUpdate,
   QuestionCreate,
   CheckInCreate,
   CheckInPreference,
   CheckInPromptWrite,
   CheckInState,
   CheckInUpdate,
   ProfileSuggestionCreate,
   ProfileSuggestionResponse,
   PromotionCriterion,
   PromotionCriterionCreate,
   PromotionCriterionUpdate,
   PromotionEvidenceLink,
   PromotionPacket,
   PromotionReadiness,
   RecallOut,
   RecallReview,
   RecallWriteOut,
   RehearsalUpdate,
   StoryRehearsal,
   StoryGraphInput,
   VoiceConsentStatus,
   VoiceTranscription,
} from "./types";

export const BEHAVIORAL_TIMEOUT_MS = 60_000;

export type BehavioralClientConfig = PrepClientConfig;

export type BehavioralAiErrorCode =
   | "ai_consent_required"
   | "ai_disabled"
   | "ai_input_too_large"
   | "ai_quota_exhausted"
   | "ai_busy"
   | "ai_unavailable";

/** Behavioral routes add exact entitlement and AI-guard outcomes beside the shared preparation result states. */
export type BehavioralResult<T> =
   | PrepResult<T>
   | { status: "entitlement"; code: "ai_not_entitled" | "subscription_required" }
   | { status: "ai_error"; code: BehavioralAiErrorCode; info?: AiErrorInfo };

type Reader<T> = (response: Response) => Promise<{ value: T } | null>;

const STORY_PAGE = 100;

const graphReader: Reader<GraphOut> = async (response) => {
   try {
      const body: unknown = withLegacyMissions(await response.json());
      return isGraphOut(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const accepted: Reader<void> = async () => ({ value: undefined });
const missionReader: Reader<Mission> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isMission(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const missionDetailReader: Reader<MissionDetail> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isMissionDetail(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const practiceSessionReader: Reader<PracticeSession> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isPracticeSession(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const voiceConsentReader: Reader<VoiceConsentStatus> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isVoiceConsentStatus(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const voiceTranscriptionReader: Reader<VoiceTranscription> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isRecord(body) && typeof body.transcript === "string" && body.transcript.length > 0 && body.transcript.length <= 10000
         ? { value: { transcript: body.transcript } }
         : null;
   } catch {
      return null;
   }
};

const practiceSessionListReader: Reader<PracticeSession[]> = async (response) => {
   try {
      const body: unknown = await response.json();
      return Array.isArray(body) && body.every(isPracticeSession) ? { value: body } : null;
   } catch {
      return null;
   }
};

const importCreatedReader: Reader<ImportCreated> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isImportCreated(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const importListReader: Reader<ImportBatch[]> = async (response) => {
   try {
      const body: unknown = await response.json();
      return Array.isArray(body) && body.every(isImportBatch) ? { value: body } : null;
   } catch {
      return null;
   }
};

const recallListReader: Reader<RecallOut[]> = async (response) => {
   try {
      const body: unknown = await response.json();
      return Array.isArray(body) && body.every(isRecallOut) ? { value: body } : null;
   } catch {
      return null;
   }
};
const recallWriteReader: Reader<RecallWriteOut> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isRecallWriteOut(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const rehearsalReader: Reader<StoryRehearsal> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isStoryRehearsal(body) ? { value: body } : null;
   } catch {
      return null;
   }
};


const promotionReadinessReader: Reader<PromotionReadiness> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isPromotionReadiness(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const promotionCriterionReader: Reader<PromotionCriterion> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isPromotionCriterion(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const promotionEvidenceReader: Reader<PromotionEvidenceLink> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isPromotionEvidenceLink(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const promotionPacketReader: Reader<PromotionPacket> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isPromotionPacket(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const profileSuggestionReader: Reader<ProfileSuggestionResponse> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isProfileSuggestionResponse(body) ? { value: body } : null;
   } catch {
      return null;
   }
};


const checkInStateReader: Reader<CheckInState> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isCheckInState(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const checkInPreferenceReader: Reader<CheckInPreference> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isCheckInPreference(body) ? { value: body } : null;
   } catch {
      return null;
   }
};
const checkInPromptReader: Reader<CheckInPromptWrite> = async (response) => {
   try {
      const body: unknown = await response.json();
      return isCheckInPromptWrite(body) ? { value: body } : null;
   } catch {
      return null;
   }
};

/** `validation_error` fields; V2 adds reasons beyond P7's (e.g. `not_confirmed`, spec §6), so any string reason is kept. */
function readIssues(value: unknown): FieldIssue[] | null {
   if (!Array.isArray(value) || !value.every((f) => isRecord(f) && typeof f.field === "string" && typeof f.reason === "string")) return null;
   return value.map((f) => ({ field: f.field, reason: f.reason as FieldIssue["reason"] }));
}
const id = encodeURIComponent;

export function createBehavioralClient(config: BehavioralClientConfig) {
   const base = config.baseUrl.replace(/\/$/, "");
   const doFetch = config.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));
   const timeoutMs = config.timeoutMs ?? BEHAVIORAL_TIMEOUT_MS;
   const p7 = createPrepClient(config);

   async function call<T>(method: string, path: string, read: Reader<T>, body?: unknown): Promise<BehavioralResult<T>> {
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

   async function rawCall<T>(method: string, path: string, bytes: Uint8Array, contentType: string, read: Reader<T>): Promise<BehavioralResult<T>> {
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
               "Content-Type": contentType,
            },
            body: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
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

   async function interpret<T>(response: Response, read: Reader<T>): Promise<BehavioralResult<T>> {
      if (response.status === 401) return { status: "unauthenticated" };
      if (response.status === 404) return { status: "notFound" };
      // The paid-plan refusal is a status-based entitlement answer, exactly as the contract amendment states it
      // for the behavioral create — distinct from the 422 field-error shape the technical attempt route uses.
      if (response.status === 402) {
         try {
            const body: unknown = await response.json();
            if (isRecord(body) && body.code === "subscription_required") return { status: "entitlement", code: "subscription_required" };
         } catch {
            // An uncoded 402 is still an upstream failure.
         }
         return { status: "unavailable", cause: "upstream" };
      }
      if (response.status === 403 || response.status === 413 || response.status === 429 || response.status === 503) {
         let body: unknown = null;
         try {
            body = await response.json();
         } catch {
            // An uncoded 403/413/429/503 is still an upstream failure, never an entitlement or AI error.
         }
         if (isRecord(body)) {
            if (response.status === 403 && body.code === "ai_not_entitled") {
               return { status: "entitlement", code: "ai_not_entitled" };
            }
            const aiCode: BehavioralAiErrorCode | null =
               response.status === 403 && (body.code === "ai_consent_required" || body.code === "ai_disabled")
                  ? body.code
                  : response.status === 413 && body.code === "ai_input_too_large"
                    ? body.code
                    : response.status === 429 && (body.code === "ai_quota_exhausted" || body.code === "ai_busy")
                      ? body.code
                      : response.status === 503 && body.code === "ai_unavailable"
                        ? body.code
                        : null;
            if (aiCode) {
               const info = readAiErrorInfo(body, response.headers.get("Retry-After"));
               return { status: "ai_error", code: aiCode, ...(info && { info }) };
            }
         }
         return { status: "unavailable", cause: "upstream" };
      }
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

   async function allStories(): Promise<BehavioralResult<Story[]>> {
      const rows: Story[] = [];
      for (let offset = 0; ; offset += STORY_PAGE) {
         const page = await p7.listStories({ limit: STORY_PAGE, offset });
         if (page.status !== "ok") return page;
         rows.push(...page.data.items);
         if (!page.data.items.length || rows.length >= page.data.total) return { status: "ok", data: rows };
      }
   }

   const story = (storyId: string) => `/stories/${id(storyId)}`;
   const mapping = (storyId: string, framework: Framework, competencyId: string) => `${story(storyId)}/mappings/${id(framework)}/${id(competencyId)}`;

   return {
      /** The three stateless AI actions; their suggestions are saved only through the write routes below. */
      ai: createBehavioralAiClient(config),
      getGraph: async (): Promise<BehavioralResult<Graph>> => {
         const [out, stories] = await Promise.all([call("GET", "/graph", graphReader), allStories()]);
         if (out.status !== "ok") return out;
         if (stories.status !== "ok") return stories;
         return { status: "ok", data: toGraph(out.data, stories.data) };
      },

      createExperience: (body: ExperienceCreate): Promise<BehavioralResult<void>> => call("POST", "/experiences", accepted, body),
      updateExperience: (experienceId: string, body: ExperienceUpdate): Promise<BehavioralResult<void>> =>
         call("PATCH", `/experiences/${id(experienceId)}`, accepted, body),
      /** Deletes its facts and their story links; stories survive (privacy-export-delete §4). */
      deleteExperience: (experienceId: string): Promise<BehavioralResult<void>> => call("DELETE", `/experiences/${id(experienceId)}`, accepted),

      addClaim: (experienceId: string, body: ClaimCreate): Promise<BehavioralResult<void>> =>
         call("POST", `/experiences/${id(experienceId)}/claims`, accepted, body),
      decideClaim: (claimId: string, body: ClaimDecision): Promise<BehavioralResult<void>> => call("POST", `/claims/${id(claimId)}/decision`, accepted, body),
      correctClaim: (claimId: string, body: ClaimCorrection): Promise<BehavioralResult<void>> => call("POST", `/claims/${id(claimId)}/correct`, accepted, body),
      /** One-step undo: swaps the fact with its last revision; 422 when there is none (spec §2). */
      undoClaim: (claimId: string, expectedVersion: number): Promise<BehavioralResult<void>> =>
         call("POST", `/claims/${id(claimId)}/undo`, accepted, { expected_version: expectedVersion }),

      createStory: p7.createStory,
      updateStory: p7.updateStory,
      deleteStory: p7.deleteStory,

      /** Replaces the story's experience and fact links; the P7 row is not changed. */
      setStoryGraph: (storyId: string, body: StoryGraphInput): Promise<BehavioralResult<void>> => call("PUT", `${story(storyId)}/graph`, accepted, body),
      /** The owner re-read a stale story: re-pins its facts at their current versions. */
      reviewStory: (storyId: string): Promise<BehavioralResult<void>> => call("POST", `${story(storyId)}/review`, accepted),

      addMapping: (storyId: string, body: MappingCreate): Promise<BehavioralResult<void>> => call("POST", `${story(storyId)}/mappings`, accepted, body),
      acceptMapping: (storyId: string, framework: Framework, competencyId: string): Promise<BehavioralResult<void>> =>
         call("POST", `${mapping(storyId, framework, competencyId)}/accept`, accepted),
      deleteMapping: (storyId: string, framework: Framework, competencyId: string): Promise<BehavioralResult<void>> =>
         call("DELETE", mapping(storyId, framework, competencyId), accepted),

      addQuestion: (storyId: string, body: QuestionCreate): Promise<BehavioralResult<void>> => call("POST", `${story(storyId)}/questions`, accepted, body),
      deleteQuestion: (storyId: string, contentId: string, questionId: string): Promise<BehavioralResult<void>> =>
         call("DELETE", `${story(storyId)}/questions/${id(contentId)}/${id(questionId)}`, accepted),

      /** Missions are the Level 2 company plan. The detail is derived at read time and never stored. */
      createMission: (body: MissionCreate): Promise<BehavioralResult<Mission>> => call("POST", "/missions", missionReader, body),
      updateMission: (missionId: string, body: MissionUpdate): Promise<BehavioralResult<Mission>> => call("PATCH", `/missions/${id(missionId)}`, missionReader, body),
      deleteMission: (missionId: string): Promise<BehavioralResult<void>> => call("DELETE", `/missions/${id(missionId)}`, accepted),
      getMissionDetail: (missionId: string, includeConfidential = false): Promise<BehavioralResult<MissionDetail>> =>
         call("GET", `/missions/${id(missionId)}?include_confidential=${includeConfidential ? "true" : "false"}`, missionDetailReader),

      /** Résumé/profile-text import. The server writes extracted facts as suggestions; the pasted input is never stored. */
      createImport: (body: ImportCreate): Promise<BehavioralResult<ImportCreated>> => call("POST", "/imports", importCreatedReader, body),
      listImports: (): Promise<BehavioralResult<ImportBatch[]>> => call("GET", "/imports", importListReader),
      deleteImport: (importId: string): Promise<BehavioralResult<void>> => call("DELETE", `/imports/${id(importId)}`, accepted),

      /** Recall flashcards: scheduling state only; prompts are derived and the review outcome is never stored. */
      createRecallCard: (storyId: string): Promise<BehavioralResult<RecallWriteOut>> => call("POST", `${story(storyId)}/recall`, recallWriteReader, {}),
      listRecallCards: (): Promise<BehavioralResult<RecallOut[]>> => call("GET", "/recall", recallListReader),
      reviewRecallCard: (storyId: string, body: RecallReview): Promise<BehavioralResult<RecallWriteOut>> =>
         call("POST", `${story(storyId)}/recall/review`, recallWriteReader, body),
      deleteRecallCard: (storyId: string): Promise<BehavioralResult<void>> => call("DELETE", `${story(storyId)}/recall`, accepted),
      getRehearsal: (storyId: string): Promise<BehavioralResult<StoryRehearsal>> => call("GET", `${story(storyId)}/rehearsal`, rehearsalReader),
      updateRehearsal: (storyId: string, body: RehearsalUpdate): Promise<BehavioralResult<StoryRehearsal>> =>
         call("PATCH", `${story(storyId)}/rehearsal`, rehearsalReader, body),
      deleteRehearsal: (storyId: string): Promise<BehavioralResult<void>> => call("DELETE", `${story(storyId)}/rehearsal`, accepted),

      /** Text mock sessions are transcript rows only; the AI debrief action itself persists nothing. */
      createPracticeSession: (body: PracticeSessionCreate): Promise<BehavioralResult<PracticeSession>> => call("POST", "/practice-sessions", practiceSessionReader, body),
      listPracticeSessions: (): Promise<BehavioralResult<PracticeSession[]>> => call("GET", "/practice-sessions", practiceSessionListReader),
      getPracticeSession: (sessionId: string): Promise<BehavioralResult<PracticeSession>> => call("GET", `/practice-sessions/${id(sessionId)}`, practiceSessionReader),
      updatePracticeSession: (sessionId: string, body: PracticeSessionUpdate): Promise<BehavioralResult<PracticeSession>> =>
         call("PATCH", `/practice-sessions/${id(sessionId)}`, practiceSessionReader, body),
      deletePracticeSession: (sessionId: string): Promise<BehavioralResult<void>> => call("DELETE", `/practice-sessions/${id(sessionId)}`, accepted),

      /** Separate Behavioral voice consent; it never substitutes for the privacy/AI-use document. */
      getVoiceConsent: (): Promise<BehavioralResult<VoiceConsentStatus>> => call("GET", "/voice-consent", voiceConsentReader),
      acceptVoiceConsent: (version: string): Promise<BehavioralResult<VoiceConsentStatus>> =>
         call("POST", "/voice-consent", voiceConsentReader, { document_id: "behavioral-voice", version }),
      withdrawVoiceConsent: (): Promise<BehavioralResult<VoiceConsentStatus>> => call("POST", "/voice-consent/withdraw", voiceConsentReader),
      /** Raw mono PCM WAV bytes in request memory; the response transcript is editable and not stored by this call. */
      transcribePracticeTurn: (sessionId: string, wav: Uint8Array): Promise<BehavioralResult<VoiceTranscription>> =>
         rawCall("POST", `/practice-sessions/${id(sessionId)}/transcribe`, wav, "audio/wav", voiceTranscriptionReader),

      /** In-app weekly check-ins: no scheduler/email/push; prompt text and written answers are not stored. */
      getCheckIn: (): Promise<BehavioralResult<CheckInState>> => call("GET", "/check-in", checkInStateReader),
      createCheckIn: (body: CheckInCreate): Promise<BehavioralResult<CheckInPreference>> => call("POST", "/check-in", checkInPreferenceReader, body),
      updateCheckIn: (body: CheckInUpdate): Promise<BehavioralResult<CheckInPreference>> => call("PATCH", "/check-in", checkInPreferenceReader, body),
      deleteCheckIn: (): Promise<BehavioralResult<void>> => call("DELETE", "/check-in", accepted),
      activateCheckInPrompt: (expectedVersion: number): Promise<BehavioralResult<CheckInPromptWrite>> =>
         call("POST", "/check-in/prompt", checkInPromptReader, { expected_version: expectedVersion }),
      skipCheckIn: (expectedVersion: number): Promise<BehavioralResult<CheckInPreference>> =>
         call("POST", "/check-in/skip", checkInPreferenceReader, { expected_version: expectedVersion }),


      /** Promotion readiness: user-entered criteria, live evidence links, derived packet and copy-only suggestions. */
      getPromotion: (): Promise<BehavioralResult<PromotionReadiness>> => call("GET", "/promotion", promotionReadinessReader),
      createPromotionCriterion: (body: PromotionCriterionCreate): Promise<BehavioralResult<PromotionCriterion>> =>
         call("POST", "/promotion/criteria", promotionCriterionReader, body),
      updatePromotionCriterion: (criterionId: string, body: PromotionCriterionUpdate): Promise<BehavioralResult<PromotionCriterion>> =>
         call("PATCH", `/promotion/criteria/${id(criterionId)}`, promotionCriterionReader, body),
      deletePromotionCriterion: (criterionId: string): Promise<BehavioralResult<void>> => call("DELETE", `/promotion/criteria/${id(criterionId)}`, accepted),
      addPromotionEvidence: (criterionId: string, claimId: string): Promise<BehavioralResult<PromotionEvidenceLink>> =>
         call("POST", `/promotion/criteria/${id(criterionId)}/evidence`, promotionEvidenceReader, { claim_id: claimId }),
      deletePromotionEvidence: (criterionId: string, claimId: string): Promise<BehavioralResult<void>> =>
         call("DELETE", `/promotion/criteria/${id(criterionId)}/evidence/${id(claimId)}`, accepted),
      getPromotionPacket: (includeConfidential = false): Promise<BehavioralResult<PromotionPacket>> =>
         call("GET", `/promotion/packet?include_confidential=${includeConfidential ? "true" : "false"}`, promotionPacketReader),
      profileSuggestion: (body: ProfileSuggestionCreate): Promise<BehavioralResult<ProfileSuggestionResponse>> =>
         call("POST", "/ai/profile-suggestion", profileSuggestionReader, body),

      /** The P7 export document; it carries a `behavioral_v2` section once L1-T5 lands (privacy-export-delete §4). */
      exportJson: p7.exportJson,
      /** P7 delete-all; it removes graph rows in the same transaction (spec §5). */
      deleteAll: p7.deleteAll,
   };
}

export type BehavioralClient = ReturnType<typeof createBehavioralClient>;
