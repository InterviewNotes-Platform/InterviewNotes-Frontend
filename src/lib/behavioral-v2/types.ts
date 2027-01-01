/**
 * Behavioral V2 Level 1 shapes (specs `behavioral-v2/spec.md` §2 and §6). `GraphOut` is the `GET /me/prep/graph` body as
 * the backend sends it (WS4 sample, backend 1fa80b3); `Graph` is the flat working model the UI derives from, built from
 * `GraphOut` joined with the P7 `prep_story` rows (`Story` from `@/lib/prep/types`) that the story editor needs.
 */
import type { Story } from "@/lib/prep/types";

export const EXPERIENCE_KINDS = ["role", "project", "incident", "initiative", "learning"] as const;
export const CLAIM_KINDS = ["responsibility", "action", "result", "metric", "scope", "lesson"] as const;
export const CLAIM_STATUSES = ["suggested", "confirmed", "rejected"] as const;
export const PROVENANCES = ["manual", "ai_capture", "resume_import", "debrief", "check_in"] as const;
export const SENSITIVITIES = ["normal", "confidential"] as const;
export const FRAMEWORKS = ["amazon_lp", "google", "general"] as const;
export const MISSION_STATUSES = ["active", "done", "archived"] as const;
export const IMPORT_SOURCES = ["resume_text", "profile_text"] as const;
export const RECALL_OUTCOMES = ["again", "hard", "good", "easy"] as const;
export const REHEARSAL_STATUSES = ["draft", "in_progress", "ready"] as const;

export type ExperienceKind = (typeof EXPERIENCE_KINDS)[number];
export type ClaimKind = (typeof CLAIM_KINDS)[number];
export type ClaimStatus = (typeof CLAIM_STATUSES)[number];
export type Provenance = (typeof PROVENANCES)[number];
export type Sensitivity = (typeof SENSITIVITIES)[number];
export type Framework = (typeof FRAMEWORKS)[number];
export type MissionStatus = (typeof MISSION_STATUSES)[number];
export type ImportSource = (typeof IMPORT_SOURCES)[number];
export type RecallOutcome = (typeof RECALL_OUTCOMES)[number];
export type RehearsalStatus = (typeof REHEARSAL_STATUSES)[number];
export type CoverageStatus = "covered" | "thin" | "gap";

export type Experience = {
   id: string;
   kind: ExperienceKind;
   title: string;
   /** The user's own text; never inferred (BV2-I4). */
   organization: string;
   /** `YYYY-MM`. */
   started_on: string;
   ended_on: string | null;
   summary: string;
   status: "active" | "archived";
   version: number;
};

/** The unit of fact. Only `manual` may be created `confirmed`; `confirmed_at` is set exactly when `status` is `confirmed`. */
export type Claim = {
   id: string;
   experience_id: string;
   kind: ClaimKind;
   text: string;
   status: ClaimStatus;
   provenance: Provenance;
   sensitivity: Sensitivity;
   /** ISO 8601; the backend may send it with or without an offset. */
   confirmed_at: string | null;
   version: number;
   /** The user's own words an `ai_capture` fact was drawn from; null for manual facts. Absent before backend `3f5fdc7`. */
   source_excerpt?: string | null;
};

export type StoryExperience = { story_id: string; experience_id: string };
/** `claim_version` is the claim version the story was last reviewed against; an older pin makes the story stale. */
export type StoryClaim = { story_id: string; claim_id: string; claim_version: number; position: number };
export type CompetencyMapping = {
   story_id: string;
   framework: Framework;
   competency_id: string;
   strength: "primary" | "supporting";
   origin: "user" | "suggested";
   accepted: boolean;
};
export type StoryQuestion = { story_id: string; content_id: string; question_id: string; question_snapshot: string };

export type GraphOutStory = {
   story_id: string;
   title: string;
   experience_ids: string[];
   /** Claim ID → the claim version the story was last reviewed against, in link order. */
   claim_pins: Record<string, number>;
   stale: boolean;
   grounded: boolean;
   mappings: Omit<CompetencyMapping, "story_id">[];
   questions: Omit<StoryQuestion, "story_id">[];
};
export type CoverageOut = { framework: Framework; competency_id: string; status: CoverageStatus; story_ids: string[] };

/** Coverage of one mission competency by grounded, accepted, non-stale stories; never a score of the person. */
export type MissionReadiness = { competency_id: string; status: CoverageStatus; story_ids: string[] };

/** A company plan as `GET /graph` embeds it and as every mission write returns it. */
export type Mission = {
   id: string;
   company: string;
   role: string;
   /** ISO `YYYY-MM-DD`, or null when no date is set. */
   interview_on: string | null;
   framework: Framework;
   competency_ids: string[];
   status: MissionStatus;
   version: number;
   readiness: MissionReadiness[];
};

export type PlanItem = { competency_id: string; action: "capture_story" | "strengthen" | "review_stale"; story_ids: string[] };
export type SheetFact = { claim_id: string; kind: string; text: string };
export type SheetStory = { story_id: string; title: string; facts: SheetFact[] };
export type SheetCompetency = { competency_id: string; status: CoverageStatus; stories: SheetStory[] };
export type PrepSheet = { include_confidential: boolean; redacted_count: number; competencies: SheetCompetency[] };
/** `GET /missions/{id}`: derived at read time, never stored. */
export type MissionDetail = { mission: Mission; plan: PlanItem[]; prep_sheet: PrepSheet };


/** One immutable transcript turn: the prompt shown to the owner and the owner's text answer. */
export type PracticeTurn = {
   content_id?: string | null;
   question_id?: string | null;
   prompt_snapshot: string;
   transcript: string;
};

/** Coaching feedback only; suggested facts are never stored inside a session debrief. */
export type PracticeDebrief = { strengths: string[]; missing: string[]; turns_covered?: number };

/** A text or voice mock session. Raw audio has no representation here; only edited transcript text can become a turn. */
export type PracticeSession = {
   id: string;
   mission_id: string | null;
   mode: "text" | "voice";
   turns: PracticeTurn[];
   debrief: PracticeDebrief | null;
   version: number;
   created_at: string;
   updated_at: string;
};

export type PracticeSessionCreate = { mission_id?: string | null; mode?: "text" | "voice"; turns?: PracticeTurn[]; preparation_mock_session_id?: string | null };
export type PracticeSessionUpdate = { expected_version: number; turn?: PracticeTurn; debrief?: PracticeDebrief };

/** `GET/POST /me/prep/voice-consent` status: metadata only, never audio or legal-copy text. */
export type VoiceConsentStatus = {
   document_id: "behavioral-voice";
   required_version: string | null;
   accepted: boolean;
   accepted_at: string | null;
   withdrawn_at: string | null;
   voice_available: boolean;
};

export type VoiceTranscription = { transcript: string };

/** `GET /me/prep/graph`, as sent. */
export type GraphOut = { experiences: (Experience & { claims: Claim[] })[]; stories: GraphOutStory[]; coverage: CoverageOut[]; missions: Mission[] };

/** The working model: `GraphOut` flattened, with each story's P7 row. */
export type Graph = {
   experiences: Experience[];
   claims: Claim[];
   stories: Story[];
   story_experiences: StoryExperience[];
   story_claims: StoryClaim[];
   mappings: CompetencyMapping[];
   story_questions: StoryQuestion[];
   missions: Mission[];
   /** What the backend computed, when the graph came from `GET /graph`. It is the authority over the UI's derivation. */
   server?: { stories: Record<string, { stale: boolean; grounded: boolean }>; coverage: CoverageOut[] };
};

export type ExperienceCreate = {
   kind: ExperienceKind;
   title: string;
   organization?: string;
   started_on: string;
   ended_on?: string | null;
   summary?: string;
};
/** `PATCH /me/prep/experiences/{id}`: optimistic concurrency by `expected_version` (WS4 answer Q3); DELETE takes none. */
export type ExperienceUpdate = Partial<ExperienceCreate> & { expected_version: number; status?: "active" | "archived" };

/**
 * `POST /me/prep/experiences/{id}/claims` (§6): manual capture (default) is saved `confirmed` unless `confirm: false`.
 * `ai_capture` posts a kept `/ai/capture` suggestion verbatim with its `source_excerpt`; it is always saved `suggested`
 * (`confirm: true` is 422) and only `/decision` confirms it. A manual fact with an excerpt is 422.
 */
export type ClaimCreate = {
   kind: ClaimKind;
   text: string;
   provenance?: "manual" | "ai_capture" | "debrief" | "check_in";
   sensitivity?: Sensitivity;
   source_excerpt?: string | null;
   attestation?: string;
   confirm?: boolean;
};

/** `POST /me/prep/claims/{id}/decision` on a `suggested` claim only; the only path that confirms a suggestion. */
export type ClaimDecision = { decision: "confirm" | "reject"; expected_version: number; text?: string };

/** `POST /me/prep/claims/{id}/correct` on a confirmed fact: writes a revision and bumps `version`. */
export type ClaimCorrection = { expected_version: number; text: string };

/** `PUT /me/prep/stories/{id}/graph`: replaces the story's experience and fact links (field names: contract question). */
export type StoryGraphInput = { experience_ids: string[]; claim_ids: string[] };

/** `POST /me/prep/stories/{id}/mappings`: a mapping the owner makes, accepted at once. */
/**
 * `origin: "user"` (default, `strength` required) saves the mapping accepted. `origin: "suggested"` saves it
 * `accepted: false`, counted only after `/accept`, and leaves an existing mapping unchanged.
 */
export type MappingCreate = Pick<CompetencyMapping, "framework" | "competency_id"> & {
   strength?: CompetencyMapping["strength"];
   origin?: "user" | "suggested";
   attestation?: string;
};

/** `POST /me/prep/stories/{id}/questions`. */
export type QuestionCreate = Omit<StoryQuestion, "story_id">;

/** `POST /me/prep/missions`: the user's own company/role text; nothing is fetched or inferred. */
export type MissionCreate = {
   company: string;
   role: string;
   interview_on?: string | null;
   framework?: Framework;
   competency_ids: string[];
};

/** `PATCH /me/prep/missions/{id}`: optimistic concurrency; only `interview_on` may be cleared with null. */
export type MissionUpdate = Partial<MissionCreate> & { expected_version: number; status?: MissionStatus };

/** `POST /me/prep/imports`: pasted résumé/profile text processed in-request; the input text itself is never stored. */
export type ImportCreate = { experience_id: string; source: ImportSource; text: string };
/** Import batch metadata only: no pasted input text and no user identifier. */
export type ImportBatch = {
   id: string;
   source: ImportSource;
   status: "processing" | "completed" | "failed";
   claim_count: number;
   version: number;
   created_at: string;
   updated_at: string;
};
/** Create response: the completed batch, the suggested claims it persisted, and the extraction gaps. */
export type ImportCreated = { batch: ImportBatch; claims: Claim[]; missing: string[] };

/** Recall scheduling state only. Flashcard prompts are derived at read time; the review outcome is never stored. */
export type RecallCard = {
   id: string;
   story_id: string;
   due_on: string;
   interval_days: number;
   ease: number;
   version: number;
   created_at: string;
   updated_at: string;
};
/** Rehearsal state for one story: owner workflow status plus aggregate count/time. */
export type StoryRehearsal = {
   id: string;
   story_id: string;
   status: RehearsalStatus;
   last_rehearsed_at: string | null;
   rehearsal_count: number;
   version: number;
   created_at: string;
   updated_at: string;
};
export type RecallPrompt =
   | { kind: "question"; content_id: string; question_id: string; text: string }
   | { kind: "story"; text: string };
/** `GET /me/prep/recall`: one scheduling row, nullable rehearsal state, story identity and derived prompts. */
export type RecallOut = {
   card: RecallCard;
   rehearsal: StoryRehearsal | null;
   story: { id: string; title: string; framework: string };
   prompts: RecallPrompt[];
};
/** Create/review response. */
export type RecallWriteOut = { card: RecallCard; rehearsal: StoryRehearsal };
export type RecallReview = { outcome: RecallOutcome; expected_version: number };
export type RehearsalUpdate = { status: RehearsalStatus; expected_version: number };

/** In-app weekly check-in preference metadata. Prompt text and the written answer are never stored. */
export type CheckInPreference = {
   id: string;
   cadence: "off" | "weekly";
   weekday: number;
   last_prompted_at: string | null;
   snoozed_until: string | null;
   version: number;
   created_at: string;
   updated_at: string;
};
export type CheckInPrompt = { experience_id: string | null; text: string };
/** `GET /me/prep/check-in`: opt-in state plus cycle state; `prompt` is present only while active. */
export type CheckInState = {
   preference: CheckInPreference | null;
   due: boolean;
   active: boolean;
   prompt: CheckInPrompt | null;
};
export type CheckInPromptWrite = { preference: CheckInPreference; prompt: CheckInPrompt };
export type CheckInCreate = { weekday: number };
export type CheckInUpdate = { cadence: "off" | "weekly"; weekday: number; expected_version: number };


/** A user-entered promotion-ladder criterion. Nothing about the ladder is fetched or inferred. */
export type PromotionCriterion = {
   id: string;
   label: string;
   level_name: string;
   position: number;
   version: number;
   created_at: string;
   updated_at: string;
};
export type PromotionCriterionCreate = { label: string; level_name: string; position?: number };
export type PromotionCriterionUpdate = { label: string; level_name: string; position: number; expected_version: number };
/** A link to an existing fact, not a copied fact. */
export type PromotionEvidenceLink = { criterion_id: string; claim_id: string; created_at: string };
export type PromotionEvidence = PromotionEvidenceLink & {
   claim: Claim;
   experience: { id: string; title: string; organization: string };
};
/** Inside-lens coverage of user-entered criteria; never a score or promotion prediction. */
export type PromotionCriterionReadiness = {
   criterion: PromotionCriterion;
   status: CoverageStatus;
   confirmed_evidence_count: number;
   non_counting_evidence_count: number;
   evidence: PromotionEvidence[];
};
export type PromotionReadiness = {
   criteria: PromotionCriterionReadiness[];
   summary: { total: number; covered: number; thin: number; gap: number };
};
/** Derived at request time and never stored. */
export type PromotionPacket = {
   format_version: 1;
   generated_at: string;
   include_confidential: boolean;
   omitted_confidential_count: number;
   omitted_unconfirmed_count: number;
   markdown: string;
};
export type ProfileSuggestion = {
   kind: "summary" | "bullet" | "about" | "experience";
   text: string;
   claim_ids: string[];
};
export type ProfileSuggestionResult = { resume: ProfileSuggestion[]; linkedin: ProfileSuggestion[]; missing: string[] };
export type ProfileSuggestionResponse = { action: "profile_suggestion"; result: ProfileSuggestionResult };
export type ProfileSuggestionCreate = {
   claims: { id: string; kind: ClaimKind; text: string }[];
   include_confidential?: boolean;
};

/** A competency the UI can map to. IDs are stable kebab-case (spec §3); labels may be reworded. */
export type Competency = { framework: Framework; id: string; label: string };

/** A catalog question a story can be prepared for: P7 identity plus the snapshot to store. */
export type QuestionOption = { framework: Framework; competency_id: string; content_id: string; question_id: string; snapshot: string };
